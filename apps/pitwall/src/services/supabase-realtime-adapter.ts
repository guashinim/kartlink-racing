import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import {
  RBC_TRACADO_1,
  SessionManager,
  createPitMessage,
  resolveTrackSessionConfig,
  type DriverProfile,
  type PitMessage,
  type PitMessagePreset,
  type PitMessagePriority,
  type SessionDirection,
  type SessionMode,
  type TrackConfiguration,
  type TrackVariant,
} from '@kartlink/core';
import type {
  ConnectionStatus,
  PitWallConnectOptions,
  PitWallDataAdapter,
  PitWallState,
  SendPitMessageInput,
} from './pitwall-data-service';

interface SupabaseSessionRow {
  id: string;
  pairing_code: string;
  direction: SessionDirection;
  mode: SessionMode;
  target_stint_duration_ms: number | null;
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

/**
 * Adaptador de produção conectado ao Supabase (PostgreSQL + Realtime).
 * Lê `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` do `.env`, busca a sessão pelo
 * `pairing_code` e assina atualizações em tempo real de voltas, stints e mensagens.
 */
export class SupabaseRealtimeAdapter implements PitWallDataAdapter {
  public readonly kind = 'supabase' as const;

  private readonly client: SupabaseClient;
  private readonly listeners = new Set<(state: PitWallState) => void>();

  private channel: RealtimeChannel | null = null;
  private liveClockTimer: ReturnType<typeof setInterval> | null = null;

  private connectionStatus: ConnectionStatus = 'OFFLINE';
  private pairingCode = '';
  private sessionId = 'supabase-pending';
  private mode: SessionMode = 'ENDURANCE';
  private variant: TrackVariant = RBC_TRACADO_1;
  private direction: SessionDirection = 'CLOCKWISE';
  private trackConfig: TrackConfiguration = resolveTrackSessionConfig(RBC_TRACADO_1, 'CLOCKWISE');
  private targetStintMinutes = 20;
  private manager: SessionManager;
  private messages: PitMessage[] = [];
  private currentTimestampMs = Date.now();
  private errorMessage: string | null = null;

  constructor(url: string, anonKey: string) {
    this.client = createClient(url, anonKey);
    this.manager = new SessionManager({
      sessionId: this.sessionId,
      mode: this.mode,
      track: this.trackConfig,
      initialDriver: { id: 'drv-1', name: 'Piloto 1' },
    });
  }

  public getState(): PitWallState {
    return {
      connectionStatus: this.connectionStatus,
      pairingCode: this.pairingCode,
      mode: this.mode,
      variant: this.variant,
      direction: this.direction,
      trackConfig: this.trackConfig,
      snapshot: this.manager.getSnapshot(this.currentTimestampMs),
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

  public async connect(options: PitWallConnectOptions): Promise<void> {
    this.disconnect();
    this.pairingCode = options.pairingCode.trim().toUpperCase();
    if (options.variant) this.variant = options.variant;
    if (options.direction) this.direction = options.direction;
    if (options.mode) this.mode = options.mode;

    const { data: sessionRow, error } = await this.client
      .from('sessions')
      .select('id, pairing_code, direction, mode, target_stint_duration_ms')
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

    this.sessionId = sessionRow.id;
    this.direction = sessionRow.direction;
    this.mode = sessionRow.mode;
    this.targetStintMinutes = sessionRow.target_stint_duration_ms
      ? Math.round(sessionRow.target_stint_duration_ms / 60_000)
      : this.targetStintMinutes;
    this.trackConfig = resolveTrackSessionConfig(this.variant, this.direction);

    this.manager = new SessionManager({
      sessionId: this.sessionId,
      pairingCode: this.pairingCode,
      mode: this.mode,
      track: this.trackConfig,
      initialDriver: { id: 'drv-1', name: 'Piloto Ativo' },
      endurance: {
        targetStintDurationMs: this.targetStintMinutes * 60_000,
      },
    });
    this.manager.start(Date.now());

    // Carrega mensagens recentes da sessão
    const { data: existingMsgs } = await this.client
      .from('pit_messages')
      .select('*')
      .eq('session_id', this.sessionId)
      .order('created_at_ms', { ascending: false })
      .limit(20);

    if (existingMsgs) {
      this.messages = (existingMsgs as SupabasePitMessageRow[]).map((row) => ({
        id: row.id,
        sessionId: row.session_id,
        preset: row.preset,
        text: row.message_text,
        priority: row.priority,
        ...(row.sender_name ? { senderName: row.sender_name } : {}),
        createdAtMs: row.created_at_ms,
        expiresAtMs: row.expires_at_ms,
        acknowledgedAtMs: row.acknowledged_at_ms,
      }));
    }

    // Assina canal Supabase Realtime para voltas, stints e mensagens da sessão
    this.channel = this.client
      .channel(`pitwall:${this.sessionId}`)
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
          const mapped: PitMessage = {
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
          this.messages = [mapped, ...this.messages.filter((m) => m.id !== mapped.id)].slice(0, 20);
          this.emit();
        },
      )
      .subscribe((status) => {
        this.connectionStatus = status === 'SUBSCRIBED' ? 'ONLINE_SUPABASE' : 'OFFLINE';
        this.errorMessage = null;
        this.emit();
      });

    this.liveClockTimer = setInterval(() => {
      this.currentTimestampMs = Date.now();
      this.emit();
    }, 250);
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
    const nowMs = Date.now();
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
      client_event_id: message.id,
    });

    if (error) {
      this.errorMessage = `Falha ao enviar mensagem: ${error.message}`;
      this.emit();
      throw error;
    }

    this.messages = [message, ...this.messages.filter((m) => m.id !== message.id)].slice(0, 20);
    this.emit();
    return message;
  }

  public async triggerManualPitEntry(): Promise<void> {
    this.manager.enterPit(Date.now());
    this.emit();
  }

  public async triggerManualPitExit(nextDriver?: DriverProfile): Promise<void> {
    this.manager.exitPit({
      nextDriver: nextDriver ?? { id: 'drv-next', name: 'Próximo Piloto' },
      timestampMs: Date.now(),
      targetStintDurationMs: this.targetStintMinutes * 60_000,
    });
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

  private emit(): void {
    const state = this.getState();
    for (const listener of this.listeners) {
      listener(state);
    }
  }
}
