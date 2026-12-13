import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import {
  formatPairingCode,
  type DriverProfile,
  type OutboxEvent,
  type PitMessage,
  type PitMessagePreset,
  type PitMessagePriority,
  type SessionDirection,
  type SessionLapRecord,
  type SessionMode,
  type StintRecord,
  type SyncQueueManager,
  type SyncQueueStats,
  type SyncTransport,
} from '@kartlink/core';

export interface MobileSupabaseEnv {
  readonly url: string;
  readonly anonKey: string;
}

export function getMobileSupabaseEnv(): MobileSupabaseEnv | null {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) {
    return null;
  }
  return { url, anonKey };
}

export function hasMobileSupabaseConfig(): boolean {
  return getMobileSupabaseEnv() !== null;
}

export interface JoinOrCreateSessionParams {
  readonly pairingCode: string;
  readonly mode: SessionMode;
  readonly direction: SessionDirection;
  readonly trackVariantId?: string;
  readonly teamName?: string;
  readonly targetRaceDurationMs?: number;
  readonly targetStintDurationMs?: number;
}

export interface JoinedSessionInfo {
  readonly sessionId: string;
  readonly pairingCode: string;
  readonly created: boolean;
}

export interface BackgroundSyncWorkerHandle {
  stop(): void;
  triggerNow(nowMs?: number): Promise<void>;
}

export interface BackgroundSyncWorkerOptions {
  readonly intervalMs?: number;
  readonly batchSize?: number;
  readonly isOnline?: () => boolean;
  readonly onStatsUpdated?: (stats: SyncQueueStats) => void;
}

interface PitMessageDbRow {
  id: string;
  session_id: string;
  preset: PitMessagePreset;
  message_text: string;
  priority: PitMessagePriority;
  sender_name: string | null;
  created_at_ms: number;
  expires_at_ms: number;
  acknowledged_at_ms: number | null;
}

export interface SupabaseTelemetryBridgeOptions {
  readonly url?: string;
  readonly anonKey?: string;
  /** Permite injetar cliente customizado/mockado em testes de integração determinísticos. */
  readonly client?: SupabaseClient;
}

/**
 * Ponte de sincronização em tempo real do App Mobile (`apps/mobile`) com o Supabase:
 * - Implementa `SyncTransport` do `@kartlink/core` para drenar a `OutboxQueue` (SQLite)
 *   de forma idempotente (`client_event_id`) em segundo plano sem bloquear a cronometragem;
 * - Faz pareamento (join ou create) da sessão por código curto (`XXX-999`);
 * - Assina `pit_messages` via Supabase Realtime para disparar o banner de 7 segundos + hápticos
 *   e gravar o `acknowledged_at_ms` quando o piloto confirmar leitura.
 */
export class SupabaseTelemetryBridge implements SyncTransport {
  private readonly client: SupabaseClient;
  private remoteSessionId: string | null = null;
  private radioChannel: RealtimeChannel | null = null;
  private workerTimer: ReturnType<typeof setInterval> | null = null;
  private isDraining = false;

  constructor(options: SupabaseTelemetryBridgeOptions = {}) {
    if (options.client) {
      this.client = options.client;
      return;
    }

    const env = getMobileSupabaseEnv();
    const url = options.url ?? env?.url;
    const anonKey = options.anonKey ?? env?.anonKey;

    if (!url || !anonKey) {
      throw new Error(
        'Supabase não configurado (EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY ausentes).',
      );
    }

    this.client = createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  public getRemoteSessionId(): string | null {
    return this.remoteSessionId;
  }

  /**
   * Entra em uma sessão existente criada pelo Pit Wall via `pairingCode` (ex.: `RBC-402`),
   * ou cria a sessão automaticamente caso o piloto tenha iniciado primeiro na pista.
   */
  public async joinOrCreateSession(params: JoinOrCreateSessionParams): Promise<JoinedSessionInfo> {
    const formattedCode = formatPairingCode(params.pairingCode);

    const { data: existing, error: selectError } = await this.client
      .from('sessions')
      .select('id, pairing_code')
      .eq('pairing_code', formattedCode)
      .maybeSingle<{ id: string; pairing_code: string }>();

    if (selectError) {
      throw new Error(`Falha ao consultar sessão "${formattedCode}": ${selectError.message}`);
    }

    if (existing) {
      this.remoteSessionId = existing.id;
      return {
        sessionId: existing.id,
        pairingCode: existing.pairing_code,
        created: false,
      };
    }

    const { data: inserted, error: insertError } = await this.client
      .from('sessions')
      .insert({
        pairing_code: formattedCode,
        ...(params.trackVariantId ? { track_variant_id: params.trackVariantId } : {}),
        direction: params.direction,
        mode: params.mode,
        status: 'RUNNING',
        team_name: params.teamName ?? null,
        target_race_duration_ms: params.targetRaceDurationMs ?? null,
        target_stint_duration_ms: params.targetStintDurationMs ?? null,
        started_at: new Date().toISOString(),
      })
      .select('id, pairing_code')
      .single<{ id: string; pairing_code: string }>();

    if (insertError || !inserted) {
      throw new Error(
        `Falha ao criar sessão "${formattedCode}": ${insertError?.message ?? 'resposta vazia'}`,
      );
    }

    this.remoteSessionId = inserted.id;
    return {
      sessionId: inserted.id,
      pairingCode: inserted.pairing_code,
      created: true,
    };
  }

  /**
   * Envia um evento individual da `OutboxQueue` ao Supabase usando `client_event_id` para idempotência.
   * Qualquer erro de rede lança exceção para que o `SyncQueueManager` agende retry com backoff.
   */
  public async pushEvent(event: OutboxEvent): Promise<void> {
    const sessionId = this.remoteSessionId ?? event.sessionId;

    switch (event.type) {
      case 'LAP_RECORDED': {
        const lap = event.payload as SessionLapRecord;
        const { error } = await this.client.from('laps').upsert(
          {
            session_id: sessionId,
            lap_number: lap.lapNumber,
            driver_id: lap.driverId,
            driver_name: lap.driverName,
            start_timestamp_ms: Math.round(lap.startTimestampMs),
            end_timestamp_ms: Math.round(lap.endTimestampMs),
            s1_ms: lap.sector1Ms,
            s2_ms: lap.sector2Ms,
            lap_time_ms: lap.lapTimeMs,
            delta_to_best_ms: lap.deltaToPreviousBestMs,
            is_valid: lap.isValidForPace,
            is_pit_lap: lap.isPitLap,
            is_in_lap: lap.isInLap,
            is_out_lap: lap.isOutLap,
            client_event_id: event.eventId,
          },
          { onConflict: 'client_event_id' },
        );
        if (error) throw new Error(error.message);
        return;
      }

      case 'STINT_STARTED':
      case 'STINT_ENDED': {
        const payload = event.payload as Partial<StintRecord> & {
          nextDriver?: DriverProfile;
          timestampMs?: number;
          pitStopDurationMs?: number | null;
        };
        const driver = payload.driver ?? payload.nextDriver;
        const stintNumber = payload.stintNumber ?? 1;
        const startedAtMs = payload.startedAtMs ?? payload.timestampMs ?? event.createdAtMs;

        const { error } = await this.client.from('stints').upsert(
          {
            session_id: sessionId,
            stint_number: stintNumber,
            driver_id: driver?.id ?? 'drv-1',
            driver_name: driver?.name ?? 'Piloto',
            driver_code: driver?.code ?? null,
            started_at_ms: Math.round(startedAtMs),
            ended_at_ms: payload.endedAtMs != null ? Math.round(payload.endedAtMs) : null,
            target_duration_ms: payload.targetDurationMs ?? null,
            pit_stop_duration_ms: payload.pitStopDurationMs ?? null,
            client_event_id: event.eventId,
          },
          { onConflict: 'session_id,stint_number' },
        );
        if (error) throw new Error(error.message);
        return;
      }

      case 'PIT_MESSAGE_ACKED': {
        const payload = event.payload as { messageId: string; acknowledgedAtMs: number };
        const { error } = await this.client
          .from('pit_messages')
          .update({ acknowledged_at_ms: Math.round(payload.acknowledgedAtMs) })
          .eq('id', payload.messageId);
        if (error) throw new Error(error.message);
        return;
      }

      case 'SESSION_STARTED': {
        const { error } = await this.client
          .from('sessions')
          .update({ status: 'RUNNING', started_at: new Date(event.createdAtMs).toISOString() })
          .eq('id', sessionId);
        if (error) throw new Error(error.message);
        return;
      }

      case 'SESSION_FINISHED': {
        const { error } = await this.client
          .from('sessions')
          .update({ status: 'FINISHED', ended_at: new Date(event.createdAtMs).toISOString() })
          .eq('id', sessionId);
        if (error) throw new Error(error.message);
        return;
      }

      case 'SECTOR_SPLIT_RECORDED':
      case 'PIT_MESSAGE_SENT':
      default:
        // Splits intermediários são consolidados no fechamento da volta; sem erro
        return;
    }
  }

  /**
   * Assina o canal Supabase Realtime de `pit_messages` filtrado pelo `session_id` ativo
   * para entregar mensagens de 7 segundos do Pit Wall ao volante do piloto em tempo real.
   */
  public subscribePitMessages(
    sessionId: string,
    onMessage: (message: PitMessage) => void,
  ): () => void {
    if (this.radioChannel) {
      void this.client.removeChannel(this.radioChannel);
      this.radioChannel = null;
    }

    this.radioChannel = this.client
      .channel(`mobile-radio:${sessionId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'pit_messages',
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          const row = payload.new as PitMessageDbRow | undefined;
          if (!row?.id) return;
          onMessage({
            id: row.id,
            sessionId: row.session_id,
            preset: row.preset,
            text: row.message_text,
            priority: row.priority,
            ...(row.sender_name ? { senderName: row.sender_name } : {}),
            createdAtMs: row.created_at_ms,
            expiresAtMs: row.expires_at_ms,
            acknowledgedAtMs: row.acknowledged_at_ms,
          });
        },
      )
      .subscribe();

    return () => {
      if (this.radioChannel) {
        void this.client.removeChannel(this.radioChannel);
        this.radioChannel = null;
      }
    };
  }

  /**
   * Inicia um worker periódico em segundo plano que drena eventos pendentes da `OutboxQueue`
   * sem nunca bloquear o loop principal de telemetria GPS.
   */
  public startBackgroundSyncWorker(
    queue: SyncQueueManager,
    options: BackgroundSyncWorkerOptions = {},
  ): BackgroundSyncWorkerHandle {
    const intervalMs = options.intervalMs ?? 3_000;
    const batchSize = options.batchSize ?? 15;
    const isOnline = options.isOnline ?? (() => true);

    const runDrain = async (nowMs?: number) => {
      if (this.isDraining) return;
      this.isDraining = true;
      try {
        await queue.drain(nowMs ?? Date.now(), {
          isOnline: isOnline(),
          batchSize,
        });
        if (options.onStatsUpdated) {
          const stats = await queue.getStats();
          options.onStatsUpdated(stats);
        }
      } finally {
        this.isDraining = false;
      }
    };

    this.stopWorker();
    this.workerTimer = setInterval(() => {
      void runDrain();
    }, intervalMs);

    return {
      stop: () => this.stopWorker(),
      triggerNow: (nowMs?: number) => runDrain(nowMs),
    };
  }

  public dispose(): void {
    this.stopWorker();
    if (this.radioChannel) {
      void this.client.removeChannel(this.radioChannel);
      this.radioChannel = null;
    }
  }

  private stopWorker(): void {
    if (this.workerTimer !== null) {
      clearInterval(this.workerTimer);
      this.workerTimer = null;
    }
  }
}
