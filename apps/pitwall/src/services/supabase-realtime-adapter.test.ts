import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  RBC_TRACADO_1,
  computeStintComparisons,
  getActiveBannerMessage,
  type PitMessage,
} from '@kartlink/core';
import { SupabaseRealtimeAdapter } from './supabase-realtime-adapter';

type ChangeHandler = (payload: { new: Record<string, unknown> }) => void;

/**
 * Simulador compartilhado em memória de PostgreSQL + Supabase Realtime para testar
 * o ciclo completo ponta a ponta:
 *   Pit Wall cria sessão RBC-402 -> Mobile entra e envia volta S1/S2 ->
 *   Pit Wall atualiza KPIs/Pace -> Pit Wall envia BOX THIS LAP (7s) ->
 *   Mobile recebe no volante e envia ACK -> Pit Wall recebe LIDA / ACK.
 */
function createInMemorySupabaseServer() {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    sessions: [],
    stints: [],
    laps: [],
    pit_messages: [],
  };

  const subscriptions: Array<{
    table: string;
    event: string;
    filter?: string;
    callback: ChangeHandler;
  }> = [];

  const dispatch = (table: string, event: 'INSERT' | 'UPDATE', row: Record<string, unknown>) => {
    for (const sub of subscriptions) {
      if (sub.table !== table) continue;
      if (sub.event !== '*' && sub.event !== event) continue;
      if (sub.filter) {
        const [col, expr] = sub.filter.split('=');
        const expected = expr?.replace(/^eq\./, '');
        if (col && String(row[col]) !== expected) continue;
      }
      sub.callback({ new: { ...row } });
    }
  };

  const client = {
    from(table: string) {
      const store = tables[table]!;
      return {
        select() {
          const filters: Array<[string, unknown]> = [];
          const runFilter = () =>
            store.filter((r) => filters.every(([c, v]) => r[c] === v)).map((r) => ({ ...r }));

          const query = {
            eq(col: string, val: unknown) {
              filters.push([col, val]);
              return query;
            },
            order() {
              return query;
            },
            limit() {
              return query;
            },
            async maybeSingle() {
              const found = runFilter()[0] ?? null;
              return { data: found, error: null };
            },
            async single() {
              const found = runFilter()[0] ?? null;
              return { data: found, error: found ? null : { message: 'Not found' } };
            },
            then(resolve: (res: { data: Array<Record<string, unknown>>; error: null }) => void) {
              resolve({ data: runFilter(), error: null });
            },
          };
          return query;
        },
        insert(row: Record<string, unknown>) {
          const record = { id: row.id ?? `${table}-${store.length + 1}`, ...row };
          store.push(record);
          dispatch(table, 'INSERT', record);
          return {
            select() {
              return {
                async single() {
                  return { data: { ...record }, error: null };
                },
              };
            },
            then(resolve: (res: { data: unknown; error: null }) => void) {
              resolve({ data: record, error: null });
            },
          };
        },
        upsert(row: Record<string, unknown>, opts?: { onConflict?: string }) {
          const conflictCols = (opts?.onConflict ?? 'id').split(',');
          const idx = store.findIndex((existing) =>
            conflictCols.every((c) => existing[c] !== undefined && existing[c] === row[c]),
          );
          if (idx >= 0) {
            store[idx] = { ...store[idx], ...row };
            dispatch(table, 'UPDATE', store[idx]!);
          } else {
            const record = { id: row.id ?? `${table}-${store.length + 1}`, ...row };
            store.push(record);
            dispatch(table, 'INSERT', record);
          }
          return Promise.resolve({ data: row, error: null });
        },
        update(patch: Record<string, unknown>) {
          const filters: Array<[string, unknown]> = [];
          const updater = {
            eq(col: string, val: unknown) {
              filters.push([col, val]);
              return updater;
            },
            then(resolve: (res: { data: null; error: null }) => void) {
              for (let i = 0; i < store.length; i++) {
                if (filters.every(([c, v]) => store[i]![c] === v)) {
                  store[i] = { ...store[i]!, ...patch };
                  dispatch(table, 'UPDATE', store[i]!);
                }
              }
              resolve({ data: null, error: null });
            },
          };
          return updater;
        },
      };
    },
    channel() {
      const ch = {
        on(
          _type: string,
          cfg: { event: string; table: string; filter?: string },
          cb: ChangeHandler,
        ) {
          subscriptions.push({
            table: cfg.table,
            event: cfg.event,
            filter: cfg.filter,
            callback: cb,
          });
          return ch;
        },
        subscribe(cb?: (status: string) => void) {
          cb?.('SUBSCRIBED');
          return ch;
        },
      };
      return ch;
    },
    async removeChannel() {
      return 'ok';
    },
  };

  return { tables, client: client as unknown as SupabaseClient };
}

describe('Integração Ponta a Ponta — Pit Wall ↔ Supabase Realtime ↔ Mobile', () => {
  it('executa o ciclo completo: cria sessão RBC-402, recebe voltas S1/S2, envia BOX THIS LAP (7s) e confirma ACK', async () => {
    const server = createInMemorySupabaseServer();

    // 1. Pit Wall cria sessão com código RBC-402
    const pitWall = new SupabaseRealtimeAdapter({
      client: server.client,
      enableLiveClock: false,
    });
    pitWall.setClockMs(10_000);

    const createdCode = await pitWall.createSession({
      pairingCode: 'RBC-402',
      mode: 'ENDURANCE',
      variant: RBC_TRACADO_1,
      direction: 'CLOCKWISE',
      targetStintMinutes: 20,
      teamName: 'Equipe RBC',
    });

    expect(createdCode).toBe('RBC-402');
    expect(pitWall.getState().connectionStatus).toBe('ONLINE_SUPABASE');

    // 2. Mobile consulta a sessão pelo código RBC-402 e assina pit_messages
    const { data: mobileSession } = await server.client
      .from('sessions')
      .select('id, pairing_code')
      .eq('pairing_code', 'RBC-402')
      .single<{ id: string; pairing_code: string }>();
    expect(mobileSession).not.toBeNull();
    const sessionId = mobileSession!.id;

    const mobileReceivedMessages: PitMessage[] = [];
    server.client
      .channel(`mobile-test:${sessionId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'pit_messages',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, unknown>;
          mobileReceivedMessages.push({
            id: String(row.id),
            sessionId: String(row.session_id),
            preset: row.preset as PitMessage['preset'],
            text: String(row.message_text),
            priority: row.priority as PitMessage['priority'],
            createdAtMs: Number(row.created_at_ms),
            expiresAtMs: Number(row.expires_at_ms),
            acknowledgedAtMs: (row.acknowledged_at_ms as number | null) ?? null,
          });
        },
      )
      .subscribe();

    // 3. Mobile envia Stint #1 e 2 voltas com S1/S2 ao Supabase
    await server.client.from('stints').upsert(
      {
        session_id: sessionId,
        stint_number: 1,
        driver_id: 'drv-1',
        driver_name: 'Samuel',
        driver_code: 'SAM',
        started_at_ms: 10_000,
        ended_at_ms: null,
        target_duration_ms: 1_200_000,
        pit_stop_duration_ms: null,
        client_event_id: 'evt-stint-1',
      },
      { onConflict: 'session_id,stint_number' },
    );

    await server.client.from('laps').upsert(
      {
        session_id: sessionId,
        lap_number: 1,
        driver_id: 'drv-1',
        driver_name: 'Samuel',
        start_timestamp_ms: 10_000,
        end_timestamp_ms: 58_200,
        s1_ms: 22_800,
        s2_ms: 25_400,
        lap_time_ms: 48_200,
        delta_to_best_ms: null,
        is_valid: true,
        is_pit_lap: false,
        is_in_lap: false,
        is_out_lap: false,
        client_event_id: 'evt-lap-1',
      },
      { onConflict: 'client_event_id' },
    );

    await server.client.from('laps').upsert(
      {
        session_id: sessionId,
        lap_number: 2,
        driver_id: 'drv-1',
        driver_name: 'Samuel',
        start_timestamp_ms: 58_200,
        end_timestamp_ms: 105_400,
        s1_ms: 22_150,
        s2_ms: 25_050,
        lap_time_ms: 47_200,
        delta_to_best_ms: -1_000,
        is_valid: true,
        is_pit_lap: false,
        is_in_lap: false,
        is_out_lap: false,
        client_event_id: 'evt-lap-2',
      },
      { onConflict: 'client_event_id' },
    );

    // Pit Wall atualizou automaticamente S1/S2, Best Lap, Volta Ideal, Pace e Stint via Realtime!
    const stateAfterLaps = pitWall.getState();
    expect(stateAfterLaps.snapshot.laps).toHaveLength(2);
    expect(stateAfterLaps.snapshot.timing.bestLapMs).toBe(47_200);
    expect(stateAfterLaps.snapshot.timing.bestSector1Ms).toBe(22_150);
    expect(stateAfterLaps.snapshot.timing.bestSector2Ms).toBe(25_050);
    expect(stateAfterLaps.snapshot.timing.theoreticalBestLapMs).toBe(47_200);
    expect(stateAfterLaps.snapshot.pace!.meanLapTimeMs).toBeCloseTo(47_700, 1);
    expect(stateAfterLaps.snapshot.endurance.activeStint?.driver.name).toBe('Samuel');

    const comparisons = computeStintComparisons(stateAfterLaps.snapshot);
    expect(comparisons).toHaveLength(1);
    expect(comparisons[0]!.driverName).toBe('Samuel');
    expect(comparisons[0]!.validLapCount).toBe(2);
    expect(comparisons[0]!.bestLapMs).toBe(47_200);

    // 4. Pit Wall dispara mensagem BOX THIS LAP de 7 segundos
    pitWall.setClockMs(110_000);
    const sentMsg = await pitWall.sendPitMessage({
      preset: 'BOX_THIS_LAP',
      priority: 'URGENT',
      senderName: 'Chefe de Box',
    });

    // Mobile recebeu em tempo real e exibe no banner até t + 6999 ms
    expect(mobileReceivedMessages).toHaveLength(1);
    expect(getActiveBannerMessage(mobileReceivedMessages, 110_000 + 6_999)?.text).toBe(
      'BOX THIS LAP',
    );
    expect(getActiveBannerMessage(mobileReceivedMessages, 110_000 + 7_000)).toBeNull();

    // 5. Mobile confirma leitura (ACK) gravando acknowledged_at_ms
    await server.client
      .from('pit_messages')
      .update({ acknowledged_at_ms: 112_400 })
      .eq('id', sentMsg.id);

    // Pit Wall recebe o ACK em tempo real!
    const updatedMsg = pitWall.getState().messages.find((m) => m.id === sentMsg.id);
    expect(updatedMsg?.acknowledgedAtMs).toBe(112_400);

    pitWall.disconnect();
  });
});
