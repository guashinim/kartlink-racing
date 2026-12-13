import type {
  DriverProfile,
  SessionDirection,
  SessionMode,
  TrackVariant,
} from '@kartlink/core';

/**
 * Parâmetros escolhidos na `SetupScreen` para iniciar uma sessão ao vivo ou simulada.
 */
export interface SessionLaunchConfig {
  readonly sessionId: string;
  readonly mode: SessionMode;
  readonly variant: TrackVariant;
  readonly direction: SessionDirection;
  readonly primaryDriver: DriverProfile;
  readonly secondaryDriver: DriverProfile;
  readonly pairingCode?: string;
  readonly isStandaloneOffline: boolean;
  readonly targetStintMinutes: number;
  readonly totalRaceMinutes: number;
  readonly useSimulator: boolean;
}

/**
 * Telemetria instantânea do estado do receptor GPS para exibição discreta no Quadrante 3.
 */
export interface GpsSignalStatus {
  readonly frequencyHz: number;
  readonly accuracyMeters: number | null;
  readonly isSimulated: boolean;
  readonly errorMessage: string | null;
}
