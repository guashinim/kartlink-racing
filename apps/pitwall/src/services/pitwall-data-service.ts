import type {
  DriverProfile,
  PitMessage,
  PitMessagePreset,
  PitMessagePriority,
  SessionDirection,
  SessionMode,
  SessionSnapshot,
  TrackConfiguration,
  TrackVariant,
} from '@kartlink/core';

export type ConnectionStatus = 'ONLINE_SUPABASE' | 'LOCAL_SIMULATOR' | 'OFFLINE';

export interface PitWallState {
  readonly connectionStatus: ConnectionStatus;
  readonly pairingCode: string;
  readonly mode: SessionMode;
  readonly variant: TrackVariant;
  readonly direction: SessionDirection;
  readonly trackConfig: TrackConfiguration;
  readonly snapshot: SessionSnapshot;
  readonly currentTimestampMs: number;
  readonly messages: readonly PitMessage[];
  readonly driverQueue: readonly DriverProfile[];
  readonly targetStintMinutes: number;
  readonly errorMessage: string | null;
}

export interface SendPitMessageInput {
  readonly preset: PitMessagePreset;
  readonly text?: string;
  readonly priority: PitMessagePriority;
  readonly senderName?: string;
}

export interface PitWallConnectOptions {
  readonly pairingCode: string;
  readonly mode?: SessionMode;
  readonly variant?: TrackVariant;
  readonly direction?: SessionDirection;
  readonly targetStintMinutes?: number;
}

export interface PitWallCreateSessionOptions {
  readonly pairingCode?: string;
  readonly mode: SessionMode;
  readonly variant: TrackVariant;
  readonly direction: SessionDirection;
  readonly targetStintMinutes: number;
  readonly teamName?: string;
}

/**
 * Contrato desacoplado de dados do Pit Wall — permite alternar perfeitamente entre
 * `SupabaseRealtimeAdapter` (produção com `.env`) e `LocalSimulatorAdapter` (demo local).
 */
export interface PitWallDataAdapter {
  readonly kind: 'supabase' | 'local-simulator';
  getState(): PitWallState;
  subscribe(listener: (state: PitWallState) => void): () => void;
  createSession(options: PitWallCreateSessionOptions): Promise<string>;
  connect(options: PitWallConnectOptions): Promise<void>;
  disconnect(): void;
  sendPitMessage(input: SendPitMessageInput): Promise<PitMessage>;
  triggerManualPitEntry(): Promise<void>;
  triggerManualPitExit(nextDriver?: DriverProfile): Promise<void>;
  updateTargetStintMinutes(minutes: number): void;
  setTrackAndDirection(variant: TrackVariant, direction: SessionDirection): void;
  setMode(mode: SessionMode): void;
}
