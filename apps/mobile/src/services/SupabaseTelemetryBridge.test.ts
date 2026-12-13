import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  InMemoryTelemetryStorageAdapter,
  SyncQueueManager,
  getActiveBannerMessage,
  type PitMessage,
  type SessionLapRecord,
} from '@kartlink/core';
import { SupabaseTelemetryBridge } from './SupabaseTelemetryBridge';

type ChangeHandler = (payload: { new: Record<string, unknown> }) => void;

/**
 * Simulador leve em memória do Supabase (PostgreSQL + Realtime) para validar
 * o fluxo real do `SupabaseTelemetryBridge` + `SyncQueueManager` sem depender da internet.
 */
function createMockSupabaseHub() {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    sessions: [],
    stints: [],
    laps: [],
    pit_messages: [],
  };

  const listeners: Array<{
    table: string;
    event: string;
    filter?: string;
    callback: ChangeHandler;
  }> = [];

  const notify = (table: string, event: string, row: Record<string, unknown>) => {
    for (const listener of listeners) {
      if (listener.table !== table) continue;
      if (listener.event !== '*' && listener.event !== event) continue;
      if (listener.filter) {
        const [col, expr] = listener.filter.split('=');
        const expected = expr?.replace(/^eq\./, '');
        if (col && String(row[col]) !== expected) continue;
      }
      listener.callback({ new: { ...row } });
    }
  };

  const client = {
    from(table: string) {
      const store = tables[table]!;
      return {
        select() {
          const filters: Array<[string, unknown]> = [];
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
              const found = store.find((r) => filters.every(([c, v]) => r[c] === v)) ?? null;
              return { data: found ? { ...found } : null, error: null };
            },
            async single() {
              const found = store.find((r) => filters.every(([c, v]) => r[c] === v)) ?? null;
              return { data: found ? { ...found } : null, error: found ? null : { message: 'Not found' } };
            },
          };
          return query;
        },
        insert(row: Record<string, unknown>) {
          const record = { id: row.id ?? `${table}-${store.length + 1}`, ...row };
          store.push(record);
          notify(table, 'INSERT', record);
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
            notify(table, 'UPDATE', store[idx]!);
          } else {
            const record = { id: row.id ?? `${table}-${store.length + 1}`, ...row };
            store.push(record);
            notify(table, 'INSERT', record);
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
                  notify(table, 'UPDATE', store[i]!);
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
          listeners.push({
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

  return {
    tables,
    client: client as unknown as SupabaseClient,
    emitInsert: (table: string, row: Record<string, unknown>) => {
      tables[table]!.push(row);
      notify(table, 'INSERT', row);
    },
  };
}

describe('SupabaseTelemetryBridge — pareamento, fila offline e rádio 7s em tempo real', () => {
  it('entra na sessão RBC-402, drena voltas offline com idempotência e recebe/confirma BOX THIS LAP', async () => {
    const hub = createMockSupabaseHub();

    // 1. Pit Wall já criou a sessão RBC-402 no banco
    hub.tables.sessions!.push({
      id: 'sess-uuid-402',
      pairing_code: 'RBC-402',
      direction: 'CLOCKWISE',
      mode: 'ENDURANCE',
    });

    const bridge = new SupabaseTelemetryBridge({ client: hub.client });
    const storage = new InMemoryTelemetryStorageAdapter();
    const queue = new SyncQueueManager({ storage, transport: bridge });

    // 2. Mobile ingressa na sessão RBC-402
    const joined = await bridge.joinOrCreateSession({
      pairingCode: 'rbc 402',
      mode: 'ENDURANCE',
      direction: 'CLOCKWISE',
    });
    expect(joined.sessionId).toBe('sess-uuid-402');
    expect(joined.pairingCode).toBe('RBC-402');
    expect(joined.created).toBe(false);

    // 3. Piloto assina o canal Realtime de pit_messages
    const receivedMessages: PitMessage[] = [];
    const unsub = bridge.subscribePitMessages(joined.sessionId, (msg) => {
      receivedMessages.push(msg);
    });

    // 4. Celular fica sem sinal 4G e grava volta com S1/S2 localmente na OutboxQueue
    const lapPayload: SessionLapRecord = {
      lapNumber: 1,
      startTimestampMs: 10_000,
      endTimestampMs: 57_200,
      lapTimeMs: 47_200,
      sector1Ms: 22_150,
      sector2Ms: 25_050,
      deltaToPreviousBestMs: null,
      isCompleteSectors: true,
      isSessionBest: true,
      stintNumber: 1,
      driverId: 'drv-1',
      driverName: 'Samuel',
      isInLap: false,
      isOutLap: false,
      isPitLap: false,
      isValidForPace: true,
    };

    await queue.enqueue({
      eventId: 'evt-lap-1-uuid',
      sessionId: joined.sessionId,
      type: 'LAP_RECORDED',
      payload: lapPayload,
      createdAtMs: 57_200,
    });

    // Enquanto offline, não sobe nada ao Supabase
    const offlineDrain = await queue.drain(58_000, { isOnline: false });
    expect(offlineDrain.remainingPendingCount).toBe(1);
    expect(hub.tables.laps).toHaveLength(0);

    // Ao reconectar, worker em segundo plano drena a fila com idempotência
    const worker = bridge.startBackgroundSyncWorker(queue, { intervalMs: 60_000 });
    await worker.triggerNow(59_000);
    worker.stop();

    expect(hub.tables.laps).toHaveLength(1);
    expect(hub.tables.laps![0]!.s1_ms).toBe(22_150);
    expect(hub.tables.laps![0]!.s2_ms).toBe(25_050);
    expect(hub.tables.laps![0]!.lap_time_ms).toBe(47_200);
    expect(hub.tables.laps![0]!.client_event_id).toBe('evt-lap-1-uuid');

    // 5. Pit Wall dispara BOX THIS LAP (janela de 7 segundos)
    const msgTime = 60_000;
    hub.emitInsert('pit_messages', {
      id: 'pit-msg-box-1',
      session_id: 'sess-uuid-402',
      preset: 'BOX_THIS_LAP',
      message_text: 'BOX THIS LAP',
      priority: 'URGENT',
      sender_name: 'Pit Wall RBC',
      created_at_ms: msgTime,
      expires_at_ms: msgTime + 7_000,
      acknowledged_at_ms: null,
    });

    expect(receivedMessages).toHaveLength(1);
    expect(getActiveBannerMessage(receivedMessages, msgTime + 6_999)?.text).toBe('BOX THIS LAP');
    expect(getActiveBannerMessage(receivedMessages, msgTime + 7_000)).toBeNull();

    // 6. Piloto confirma leitura (ACK) e sincroniza de volta ao Supabase
    await queue.enqueue({
      eventId: 'evt-ack-1-uuid',
      sessionId: joined.sessionId,
      type: 'PIT_MESSAGE_ACKED',
      payload: { messageId: 'pit-msg-box-1', acknowledgedAtMs: msgTime + 2_500 },
      createdAtMs: msgTime + 2_500,
    });
    await queue.drain(msgTime + 2_600, { isOnline: true });

    expect(hub.tables.pit_messages![0]!.acknowledged_at_ms).toBe(msgTime + 2_500);

    unsub();
    bridge.dispose();
  });
});
