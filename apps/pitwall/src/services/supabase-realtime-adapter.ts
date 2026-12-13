import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import {
  RBC_TRACADO_1,
  createPitMessage,
  estimatePace,
  formatPairingCode,
  generatePairingCode,
  projectEndurance,
  resolveTrackSessionConfig,
  type DriverProfile,
  type PitMessage,
  type PitMessagePreset,
  type PitMessagePriority,
  type PitStopRecord,
  type SessionDirection,
  type SessionLapRecord,
  type SessionMode,
  type SessionSnapshot,
  type SessionStatus,
  type StintRecord,
  type TrackConfiguration,
  type TrackVariant,
} from '@kartlink/core';
import type {
  ConnectionStatus,
  PitWallConnectOptions,
  PitWallCreateSessionOptions,
  PitWallDataAdapter,
  PitWallState,
  SendPitMessageInput,
} from './pitwall-data-service';

interface SupabaseSessionRow {
  id: string;
  pairing_code: string;
  direction: SessionDirection;
  mode: SessionMode;
  status?: SessionStatus;
  team_name?: string | null;
  target_race_duration_ms?: number | null;
  target_stint_duration_ms: number | null;
  started_at?: string | null;
}

interface SupabaseLapRow {
  id: string;
  session_id: string;
  lap_number: number;
  driver_id: string;
  driver_name: string;
  start_timestamp_ms: number;
  end_timestamp_ms: number;
  s1_ms: number | null;
  s2_ms: number | null;
  lap_time_ms: number;
  delta_to_best_ms: number | null;
  is_valid: boolean;
  is_pit_lap: boolean;
  is_in_lap: boolean;
  is_out_lap: boolean;
}

interface SupabaseStintRow {
  id: string;
  session_id: string;
  stint_number: number;
  driver_id: string;
  driver_name: string;
  driver_code: string | null;
  started_at_ms: number;
  ended_at_ms: number | null;
  target_duration_ms: number | null;
  pit_stop_duration_ms: number | null;
}

interface SupabasePitMessageRow {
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

export function hasSupabaseEnvConfig(): boolean {
  const url = import.meta.env?.VITE_SUPABASE_URL;
  const anonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY;
  return Boolean(url && anonKey);
}

export interface SupabaseRealtimeAdapterOptions {
  readonly url?: string;
  readonly anonKey?: string;
  /** Permite injetar cliente customizado/mockado em testes de integração determinísticos. */
  readonly client?: SupabaseClient;
  readonly enableLiveClock?: boolean;
}

const PIT_WINDOW_LEAD_TIME_MS = 120_000;

/**
 * Adaptador de produção conectado ao Supabase (PostgreSQL + Realtime).
 * - Cria novas sessões gerando código curto `XXX-999` (ou ingressa em sessão existente);
 * - Assina em tempo real `laps`, `stints` e `pit_messages` via Supabase Realtime;
 * - Recalcula S1/S2, melhor volta, volta ideal, pace OLS e projeção de endurance
 *   usando diretamente as funções puras do `@kartlink/core`.
 */
export class SupabaseRealtimeAdapter implements PitWallDataAdapter {
  public readonly kind = 'supabase' as const;

  private readonly client: SupabaseClient;
  private readonly enableLiveClock: boolean;
  private readonly listeners = new Set<(state: PitWallState) => void>();

  private channel: RealtimeChannel | null = null;
  private liveClockTimer: ReturnType<typeof setInterval> | null = null;

  private connectionStatus: ConnectionStatus = 'OFFLINE';
  private pairingCode = '';
  private sessionId = 'supabase-pending';
  private sessionStatus: SessionStatus = 'IDLE';
  private sessionStartedAtMs: number | null = null;
  private teamName: string | undefined;
  private mode: SessionMode = 'ENDURANCE';
  private variant: TrackVariant = RBC_TRACADO_1;
  private direction: SessionDirection = 'CLOCKWISE';
  private trackConfig: TrackConfiguration = resolveTrackSessionConfig(RBC_TRACADO_1, 'CLOCKWISE');
  private targetStintMinutes = 20;
  private targetRaceDurationMs: number | null = 60 * 60_000;

  private lapRows = new Map<number, SupabaseLapRow>();
  private stintRows = new Map<number, SupabaseStintRow>();
  private messages: PitMessage[] = [];
  private currentTimestampMs = Date.now();
  private errorMessage: string | null = null;

  constructor(urlOrOptions: string | SupabaseRealtimeAdapterOptions, anonKey?: string) {
    if (typeof urlOrOptions === 'string') {
      this.client = createClient(urlOrOptions, anonKey ?? '');
      this.enableLiveClock = true;
    } else {
      this.enableLiveClock = urlOrOptions.enableLiveClock ?? true;
      if (urlOrOptions.client) {
        this.client = urlOrOptions.client;
      } else {
        this.client = createClient(urlOrOptions.url ?? '', urlOrOptions.anonKey ?? '');
      }
    }
  }

  public getState(): PitWallState {
    return {
      connectionStatus: this.connectionStatus,
      pairingCode: this.pairingCode,
      mode: this.mode,
      variant: this.variant,
      direction: this.direction,
      trackConfig: this.trackConfig,
      snapshot: this.buildLiveSnapshot(),
      currentTimestampMs: this.currentTimestampMs,
      messages: [...this.messages],
      driverQueue: [],
      targetStintMinutes: this.targetStintMinutes,
      errorMessage: this.errorMessage,
    };
  }

  public subscribe(listener: (state: PitWallState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Cria uma nova sessão no Supabase gerando um código curto `XXX-999` sem caracteres
   * ambíguos (ou usando `options.pairingCode` se fornecido) e já assina os canais Realtime.
   */
  public async createSession(options: PitWallCreateSessionOptions): Promise<string> {
    this.disconnect();

    const code = options.pairingCode
      ? formatPairingCode(options.pairingCode)
      : generatePairingCode({ prefix: 'RBC' });

    this.pairingCode = code;
    this.mode = options.mode;
    this.variant = options.variant;
    this.direction = options.direction;
    this.targetStintMinutes = options.targetStintMinutes;
    this.trackConfig = resolveTrackSessionConfig(this.variant, this.direction);
    this.teamName = options.teamName;

    const nowIso = new Date(this.currentTimestampMs).toISOString();
    const { data: inserted, error } = await this.client
      .from('sessions')
      .insert({
        pairing_code: code,
        direction: this.direction,
        mode: this.mode,
        status: 'RUNNING',
        team_name: options.teamName ?? 'KartLink Team',
        target_race_duration_ms: this.targetRaceDurationMs,
        target_stint_duration_ms: this.targetStintMinutes * 60_000,
        started_at: nowIso,
      })
      .select('id, pairing_code, direction, mode, status, team_name, target_race_duration_ms, target_stint_duration_ms, started_at')
      .single<SupabaseSessionRow>();

    if (error || !inserted) {
      this.connectionStatus = 'OFFLINE';
      this.errorMessage = `Falha ao criar sessão "${code}": ${error?.message ?? 'resposta vazia'}`;
      this.emit();
      throw new Error(this.errorMessage);
    }

    this.applySessionRow(inserted);
    this.lapRows.clear();
    this.stintRows.clear();
    this.messages = [];
    this.subscribeRealtimeChannels();
    this.startLiveClock();
    this.emit();

    return code;
  }

  public async connect(options: PitWallConnectOptions): Promise<void> {
    this.disconnect();
    this.pairingCode = formatPairingCode(options.pairingCode);
    if (options.variant) this.variant = options.variant;
    if (options.direction) this.direction = options.direction;
    if (options.mode) this.mode = options.mode;

    const { data: sessionRow, error } = await this.client
      .from('sessions')
      .select('id, pairing_code, direction, mode, status, team_name, target_race_duration_ms, target_stint_duration_ms, started_at')
      .eq('pairing_code', this.pairingCode)
      .maybeSingle<SupabaseSessionRow>();

    if (error || !sessionRow) {
      this.connectionStatus = 'OFFLINE';
      this.errorMessage = error
        ? `Erro Supabase: ${error.message}`
        : `Sessão "${this.pairingCode}" não encontrada no Supabase.`;
      this.emit();
      return;
    }

    this.applySessionRow(sessionRow);
    await this.hydrateInitialTelemetry();
    this.subscribeRealtimeChannels();
    this.startLiveClock();
    this.emit();
  }

  public disconnect(): void {
    if (this.channel) {
      void this.client.removeChannel(this.channel);
      this.channel = null;
    }
    if (this.liveClockTimer) {
      clearInterval(this.liveClockTimer);
      this.liveClockTimer = null;
    }
    this.connectionStatus = 'OFFLINE';
  }

  public async sendPitMessage(input: SendPitMessageInput): Promise<PitMessage> {
    const nowMs = this.enableLiveClock ? Date.now() : this.currentTimestampMs;
    this.currentTimestampMs = nowMs;

    const message = createPitMessage({
      id: crypto.randomUUID(),
      sessionId: this.sessionId,
      preset: input.preset,
      ...(input.text !== undefined ? { text: input.text } : {}),
      priority: input.priority,
      senderName: input.senderName ?? 'Pit Wall',
      createdAtMs: nowMs,
    });

    const { error } = await this.client.from('pit_messages').insert({
      id: message.id,
      session_id: message.sessionId,
      preset: message.preset,
      message_text: message.text,
      priority: message.priority,
      sender_name: message.senderName ?? null,
      created_at_ms: message.createdAtMs,
      expires_at_ms: message.expiresAtMs,
      acknowledged_at_ms: null,
      client_event_id: message.id,
    });

    if (error) {
      this.errorMessage = `Falha ao enviar mensagem: ${error.message}`;
      this.emit();
      throw new Error(this.errorMessage);
    }

    this.upsertMessageInMemory(message);
    this.emit();
    return message;
  }

  public async triggerManualPitEntry(): Promise<void> {
    const nowMs = this.enableLiveClock ? Date.now() : this.currentTimestampMs;
    this.sessionStatus = 'IN_PIT';
    const currentStint = this.getActiveStintRow();
    if (currentStint) {
      await this.client
        .from('stints')
        .update({ ended_at_ms: Math.round(nowMs) })
        .eq('session_id', this.sessionId)
        .eq('stint_number', currentStint.stint_number);
    }
    this.emit();
  }

  public async triggerManualPitExit(nextDriver?: DriverProfile): Promise<void> {
    const nowMs = this.enableLiveClock ? Date.now() : this.currentTimestampMs;
    this.sessionStatus = 'RUNNING';
    const nextNumber = this.stintRows.size + 1;
    const driver = nextDriver ?? { id: `drv-${nextNumber}`, name: `Piloto ${nextNumber}` };
    const eventId = crypto.randomUUID();

    await this.client.from('stints').upsert(
      {
        session_id: this.sessionId,
        stint_number: nextNumber,
        driver_id: driver.id,
        driver_name: driver.name,
        driver_code: driver.code ?? null,
        started_at_ms: Math.round(nowMs),
        ended_at_ms: null,
        target_duration_ms: this.targetStintMinutes * 60_000,
        pit_stop_duration_ms: null,
        client_event_id: eventId,
      },
      { onConflict: 'session_id,stint_number' },
    );
    this.emit();
  }

  public updateTargetStintMinutes(minutes: number): void {
    this.targetStintMinutes = Math.max(1, Math.round(minutes));
    this.emit();
  }

  public setTrackAndDirection(variant: TrackVariant, direction: SessionDirection): void {
    this.variant = variant;
    this.direction = direction;
    this.trackConfig = resolveTrackSessionConfig(variant, direction);
    this.emit();
  }

  public setMode(mode: SessionMode): void {
    this.mode = mode;
    this.emit();
  }

  /**
   * Avança o relógio interno em testes determinísticos sem esperar timers reais.
   */
  public setClockMs(timestampMs: number): void {
    this.currentTimestampMs = timestampMs;
    this.emit();
  }

  private applySessionRow(row: SupabaseSessionRow): void {
    this.sessionId = row.id;
    this.pairingCode = row.pairing_code;
    this.direction = row.direction;
    this.mode = row.mode;
    this.sessionStatus = row.status ?? 'RUNNING';
    this.teamName = row.team_name ?? undefined;
    this.targetRaceDurationMs = row.target_race_duration_ms ?? this.targetRaceDurationMs;
    this.targetStintMinutes = row.target_stint_duration_ms
      ? Math.round(row.target_stint_duration_ms / 60_000)
      : this.targetStintMinutes;
    this.sessionStartedAtMs = row.started_at ? Date.parse(row.started_at) : this.currentTimestampMs;
    this.trackConfig = resolveTrackSessionConfig(this.variant, this.direction);
  }

  private async hydrateInitialTelemetry(): Promise<void> {
    this.lapRows.clear();
    this.stintRows.clear();

    const [lapsRes, stintsRes, msgsRes] = await Promise.all([
      this.client
        .from('laps')
        .select('*')
        .eq('session_id', this.sessionId)
        .order('lap_number', { ascending: true }),
      this.client
        .from('stints')
        .select('*')
        .eq('session_id', this.sessionId)
        .order('stint_number', { ascending: true }),
      this.client
        .from('pit_messages')
        .select('*')
        .eq('session_id', this.sessionId)
        .order('created_at_ms', { ascending: false })
        .limit(20),
    ]);

    if (lapsRes.data) {
      for (const row of lapsRes.data as SupabaseLapRow[]) {
        this.lapRows.set(row.lap_number, row);
      }
    }

    if (stintsRes.data) {
      for (const row of stintsRes.data as SupabaseStintRow[]) {
        this.stintRows.set(row.stint_number, row);
      }
    }

    if (msgsRes.data) {
      this.messages = (msgsRes.data as SupabasePitMessageRow[]).map((row) =>
        this.mapMessageRow(row),
      );
    }
  }

  private subscribeRealtimeChannels(): void {
    this.channel = this.client
      .channel(`pitwall:${this.sessionId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'laps',
          filter: `session_id=eq.${this.sessionId}`,
        },
        (payload) => {
          const row = payload.new as SupabaseLapRow | undefined;
          if (!row?.lap_number) return;
          this.lapRows.set(row.lap_number, row);
          if (row.end_timestamp_ms > this.currentTimestampMs) {
            this.currentTimestampMs = row.end_timestamp_ms;
          }
          this.emit();
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'stints',
          filter: `session_id=eq.${this.sessionId}`,
        },
        (payload) => {
          const row = payload.new as SupabaseStintRow | undefined;
          if (!row?.stint_number) return;
          this.stintRows.set(row.stint_number, row);
          this.emit();
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'pit_messages',
          filter: `session_id=eq.${this.sessionId}`,
        },
        (payload) => {
          const row = payload.new as SupabasePitMessageRow | undefined;
          if (!row?.id) return;
          this.upsertMessageInMemory(this.mapMessageRow(row));
          this.emit();
        },
      )
      .subscribe((status) => {
        this.connectionStatus = status === 'SUBSCRIBED' ? 'ONLINE_SUPABASE' : 'OFFLINE';
        this.errorMessage = null;
        this.emit();
      });
  }

  private startLiveClock(): void {
    if (!this.enableLiveClock) {
      return;
    }
    this.liveClockTimer = setInterval(() => {
      this.currentTimestampMs = Date.now();
      this.emit();
    }, 250);
  }

  private mapMessageRow(row: SupabasePitMessageRow): PitMessage {
    return {
      id: row.id,
      sessionId: row.session_id,
      preset: row.preset,
      text: row.message_text,
      priority: row.priority,
      ...(row.sender_name ? { senderName: row.sender_name } : {}),
      createdAtMs: row.created_at_ms,
      expiresAtMs: row.expires_at_ms,
      acknowledgedAtMs: row.acknowledged_at_ms,
    };
  }

  private upsertMessageInMemory(message: PitMessage): void {
    const others = this.messages.filter((m) => m.id !== message.id);
    this.messages = [message, ...others]
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 20);
  }

  private getActiveStintRow(): SupabaseStintRow | null {
    const sorted = [...this.stintRows.values()].sort((a, b) => a.stint_number - b.stint_number);
    return sorted.find((s) => s.ended_at_ms === null) ?? sorted[sorted.length - 1] ?? null;
  }

  private buildLiveSnapshot(): SessionSnapshot {
    const sortedLapRows = [...this.lapRows.values()].sort((a, b) => a.lap_number - b.lap_number);
    const sortedStints = [...this.stintRows.values()].sort(
      (a, b) => a.stint_number - b.stint_number,
    );

    const resolveStintNumberForLap = (row: SupabaseLapRow): number => {
      if (sortedStints.length === 0) return 1;
      // Primeiro tenta casar pela janela temporal [started_at_ms, ended_at_ms]
      const byTime = sortedStints.find(
        (s) =>
          row.start_timestamp_ms >= s.started_at_ms &&
          (s.ended_at_ms === null || row.start_timestamp_ms <= s.ended_at_ms),
      );
      if (byTime) return byTime.stint_number;
      // Fallback por driver_id
      const byDriver = sortedStints.find((s) => s.driver_id === row.driver_id);
      return byDriver ? byDriver.stint_number : sortedStints[sortedStints.length - 1]!.stint_number;
    };

    let bestLapMs: number | null = null;
    let bestSector1Ms: number | null = null;
    let bestSector2Ms: number | null = null;

    const laps: SessionLapRecord[] = sortedLapRows.map((row) => {
      const previousBest = bestLapMs;
      const isSessionBest = previousBest === null || row.lap_time_ms < previousBest;
      if (isSessionBest) bestLapMs = row.lap_time_ms;
      if (row.s1_ms !== null && (bestSector1Ms === null || row.s1_ms < bestSector1Ms)) {
        bestSector1Ms = row.s1_ms;
      }
      if (row.s2_ms !== null && (bestSector2Ms === null || row.s2_ms < bestSector2Ms)) {
        bestSector2Ms = row.s2_ms;
      }

      return {
        lapNumber: row.lap_number,
        startTimestampMs: row.start_timestamp_ms,
        endTimestampMs: row.end_timestamp_ms,
        lapTimeMs: row.lap_time_ms,
        sector1Ms: row.s1_ms,
        sector2Ms: row.s2_ms,
        deltaToPreviousBestMs:
          row.delta_to_best_ms ?? (previousBest !== null ? row.lap_time_ms - previousBest : null),
        isCompleteSectors: row.s1_ms !== null && row.s2_ms !== null,
        isSessionBest,
        stintNumber: resolveStintNumberForLap(row),
        driverId: row.driver_id,
        driverName: row.driver_name,
        isInLap: row.is_in_lap,
        isOutLap: row.is_out_lap,
        isPitLap: row.is_pit_lap,
        isValidForPace: row.is_valid && !row.is_pit_lap,
      };
    });

    const cleanLaps = laps.filter((l) => l.isValidForPace);
    const pace = estimatePace(cleanLaps, { windowSize: 6 });
    const theoreticalBestLapMs =
      bestSector1Ms !== null && bestSector2Ms !== null ? bestSector1Ms + bestSector2Ms : null;

    const mappedStints: StintRecord[] = sortedStints.map((s) => {
      const stintLaps = laps.filter((l) => l.stintNumber === s.stint_number);
      const stintCleanLaps = stintLaps.filter((l) => l.isValidForPace);
      const stintBestLapMs =
        stintCleanLaps.length > 0
          ? Math.min(...stintCleanLaps.map((l) => l.lapTimeMs))
          : null;

      return {
        stintNumber: s.stint_number,
        driver: {
          id: s.driver_id,
          name: s.driver_name,
          ...(s.driver_code ? { code: s.driver_code } : {}),
        },
        startedAtMs: s.started_at_ms,
        endedAtMs: s.ended_at_ms,
        lapCount: stintLaps.length,
        cleanLapCount: stintCleanLaps.length,
        bestLapMs: stintBestLapMs,
        targetDurationMs: s.target_duration_ms ?? this.targetStintMinutes * 60_000,
      };
    });

    const activeStint =
      mappedStints.find((s) => s.endedAtMs === null) ??
      mappedStints[mappedStints.length - 1] ??
      null;
    const completedStints = mappedStints.filter((s) => s.endedAtMs !== null);

    const pitStops: PitStopRecord[] = [];
    for (let i = 0; i < sortedStints.length - 1; i++) {
      const prev = sortedStints[i]!;
      const next = sortedStints[i + 1]!;
      const enteredAtMs = prev.ended_at_ms ?? next.started_at_ms;
      pitStops.push({
        pitStopNumber: i + 1,
        enteredAtMs,
        exitedAtMs: next.started_at_ms,
        durationMs: next.pit_stop_duration_ms ?? Math.max(0, next.started_at_ms - enteredAtMs),
        previousDriver: { id: prev.driver_id, name: prev.driver_name },
        nextDriver: { id: next.driver_id, name: next.driver_name },
        stintNumberBefore: prev.stint_number,
        stintNumberAfter: next.stint_number,
        inLapNumber: null,
        outLapNumber: null,
      });
    }

    const elapsedSessionMs =
      this.sessionStartedAtMs !== null
        ? Math.max(0, this.currentTimestampMs - this.sessionStartedAtMs)
        : 0;
    const currentStintElapsedMs = activeStint
      ? Math.max(0, this.currentTimestampMs - activeStint.startedAtMs)
      : 0;
    const targetDurationMs = activeStint?.targetDurationMs ?? this.targetStintMinutes * 60_000;
    const currentStintRemainingToTargetMs = targetDurationMs - currentStintElapsedMs;
    const remainingRaceDurationMs =
      this.targetRaceDurationMs !== null
        ? Math.max(0, this.targetRaceDurationMs - elapsedSessionMs)
        : null;

    const enduranceProjection =
      pace !== null && remainingRaceDurationMs !== null
        ? projectEndurance(pace, { remainingDurationMs: remainingRaceDurationMs })
        : null;

    const lastLap = laps[laps.length - 1];

    return {
      sessionId: this.sessionId,
      ...(this.pairingCode ? { pairingCode: this.pairingCode } : {}),
      ...(this.teamName ? { teamName: this.teamName } : {}),
      mode: this.mode,
      status: this.sessionStatus,
      trackId: this.trackConfig.id,
      direction: this.trackConfig.isInverted ? 'reverse' : 'normal',
      sessionDirection: this.direction,
      startedAtMs: this.sessionStartedAtMs,
      endedAtMs: null,
      elapsedSessionMs,
      timing: {
        trackId: this.trackConfig.id,
        direction: this.trackConfig.isInverted ? 'reverse' : 'normal',
        sessionDirection: this.direction,
        phase: laps.length > 0 ? 'IN_SECTOR_1' : 'WAITING_START',
        currentLapNumber: laps.length + 1,
        currentLapStartMs: lastLap?.endTimestampMs ?? this.sessionStartedAtMs,
        currentSector1Ms: null,
        lastSampleTimestampMs: lastLap?.endTimestampMs ?? this.currentTimestampMs,
        completedLaps: laps,
        bestLapMs,
        bestSector1Ms,
        bestSector2Ms,
        theoreticalBestLapMs,
      },
      laps,
      cleanLaps,
      pace,
      endurance: {
        activeStint,
        completedStints,
        pitStops,
        currentStintElapsedMs,
        currentStintRemainingToTargetMs,
        isPitWindowOpen: currentStintRemainingToTargetMs <= PIT_WINDOW_LEAD_TIME_MS,
        remainingRaceDurationMs,
        enduranceProjection,
      },
    };
  }

  private emit(): void {
    const state = this.getState();
    for (const listener of this.listeners) {
      listener(state);
    }
  }
}
