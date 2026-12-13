import type {
  EnduranceProjection,
  LapRecord,
  PaceEstimate,
  PaceEstimatorOptions,
  SessionDirection,
  TimingEvent,
  TimingSnapshot,
  TrackConfiguration,
  TrackDirection,
  TrackLayout,
} from '../index';

/**
 * Modos principais de operação de uma sessão no KartLink Racing.
 */
export type SessionMode = 'PRACTICE_SPRINT' | 'ENDURANCE';

/**
 * Ciclo de vida operacional de uma sessão ativa.
 */
export type SessionStatus = 'IDLE' | 'RUNNING' | 'IN_PIT' | 'FINISHED';

/**
 * Identificação de um piloto em uma sessão ou stint de endurance.
 */
export interface DriverProfile {
  readonly id: string;
  readonly name: string;
  readonly code?: string;
}

/**
 * Configuração específica para corridas de endurance.
 */
export interface EnduranceConfig {
  /** Duração total prevista da corrida (ms), ex.: 60 min = 3_600_000 ms. */
  readonly totalRaceDurationMs?: number;
  /** Duração alvo de cada stint / janela de troca de piloto (ms), ex.: 20 min = 1_200_000 ms. */
  readonly targetStintDurationMs?: number;
  /** Antecedência (ms) antes do fim do alvo para sinalizar abertura da janela de box. Padrão: 120_000 ms (2 min). */
  readonly pitWindowLeadTimeMs?: number;
}

/**
 * Parâmetros iniciais para criação de um `SessionManager`.
 */
export interface SessionConfig {
  readonly sessionId: string;
  readonly mode: SessionMode;
  readonly track: TrackLayout | TrackConfiguration;
  readonly initialDriver: DriverProfile;
  readonly pairingCode?: string;
  readonly teamName?: string;
  readonly endurance?: EnduranceConfig;
  readonly paceOptions?: PaceEstimatorOptions;
}

/**
 * Registro de um stint (turno de pilotagem) em corrida de endurance ou sessão.
 */
export interface StintRecord {
  readonly stintNumber: number;
  readonly driver: DriverProfile;
  readonly startedAtMs: number;
  readonly endedAtMs: number | null;
  readonly lapCount: number;
  readonly cleanLapCount: number;
  readonly bestLapMs: number | null;
  readonly targetDurationMs: number | null;
}

/**
 * Registro histórico de uma parada no box (com ou sem troca de piloto).
 */
export interface PitStopRecord {
  readonly pitStopNumber: number;
  readonly enteredAtMs: number;
  readonly exitedAtMs: number | null;
  readonly durationMs: number | null;
  readonly previousDriver: DriverProfile;
  readonly nextDriver: DriverProfile | null;
  readonly stintNumberBefore: number;
  readonly stintNumberAfter: number | null;
  readonly inLapNumber: number | null;
  readonly outLapNumber: number | null;
}

/**
 * Registro de volta enriquecido com contexto de sessão, stint e flags de pit stop.
 */
export interface SessionLapRecord extends LapRecord {
  readonly stintNumber: number;
  readonly driverId: string;
  readonly driverName: string;
  /** Verdadeiro se esta volta corresponde à entrada no box. */
  readonly isInLap: boolean;
  /** Verdadeiro se esta volta corresponde à saída do box (aquecimento / aceleração após pit). */
  readonly isOutLap: boolean;
  /** Verdadeiro se a volta envolve entrada ou saída do box (`isInLap || isOutLap`). */
  readonly isPitLap: boolean;
  /** Verdadeiro se a volta é limpa e elegível para o cálculo de pace médio/regressão. */
  readonly isValidForPace: boolean;
}

/**
 * Estado consolidado de endurance (stint ativo, contagem regressiva e histórico de box).
 */
export interface EnduranceStateSnapshot {
  readonly activeStint: StintRecord | null;
  readonly completedStints: readonly StintRecord[];
  readonly pitStops: readonly PitStopRecord[];
  /** Tempo acumulado no stint atual até `referenceTimestampMs` (ms). */
  readonly currentStintElapsedMs: number;
  /**
   * Contagem regressiva até o alvo do stint (ms).
   * Negativo indica que o piloto ultrapassou o tempo alvo da janela de troca.
   */
  readonly currentStintRemainingToTargetMs: number | null;
  /** Verdadeiro quando o stint está dentro da janela de troca ou já excedeu o alvo. */
  readonly isPitWindowOpen: boolean;
  /** Tempo restante da corrida total (ms), se `totalRaceDurationMs` foi configurado. */
  readonly remainingRaceDurationMs: number | null;
  /** Projeção estatística de voltas restantes com base no pace limpo. */
  readonly enduranceProjection: EnduranceProjection | null;
}

/**
 * Eventos de domínio emitidos pelo `SessionManager`.
 */
export type SessionEvent =
  | { readonly type: 'SESSION_STARTED'; readonly timestampMs: number; readonly stint: StintRecord }
  | { readonly type: 'SESSION_FINISHED'; readonly timestampMs: number }
  | { readonly type: 'PIT_ENTERED'; readonly timestampMs: number; readonly pitStop: PitStopRecord }
  | {
      readonly type: 'PIT_EXITED';
      readonly timestampMs: number;
      readonly pitStop: PitStopRecord;
      readonly newStint: StintRecord;
    }
  | { readonly type: 'TIMING_EVENT'; readonly timingEvent: TimingEvent }
  | { readonly type: 'SESSION_LAP_RECORDED'; readonly lap: SessionLapRecord };

/**
 * Fotografia imutável e determinística do estado completo da sessão.
 */
export interface SessionSnapshot {
  readonly sessionId: string;
  readonly pairingCode?: string;
  readonly teamName?: string;
  readonly mode: SessionMode;
  readonly status: SessionStatus;
  readonly trackId: string;
  readonly direction: TrackDirection;
  readonly sessionDirection?: SessionDirection;
  readonly startedAtMs: number | null;
  readonly endedAtMs: number | null;
  readonly elapsedSessionMs: number;
  readonly timing: TimingSnapshot;
  /** Histórico completo de todas as voltas da equipe (incluindo in-laps e out-laps). */
  readonly laps: readonly SessionLapRecord[];
  /** Apenas voltas limpas elegíveis para cálculo de pace (exclui in-laps e out-laps). */
  readonly cleanLaps: readonly SessionLapRecord[];
  /** Estimativa estatística de pace calculada estritamente sobre `cleanLaps`. */
  readonly pace: PaceEstimate | null;
  /** Estado de stints, paradas no box e projeção de endurance. */
  readonly endurance: EnduranceStateSnapshot;
}
