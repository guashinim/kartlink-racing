import { estimatePace, projectEndurance } from '../paceEstimator';
import { TimingEngine, type TimingEngineOptions } from '../timingEngine';
import type { GpsSample, LapRecord } from '../types';
import type {
  DriverProfile,
  EnduranceStateSnapshot,
  PitStopRecord,
  SessionConfig,
  SessionEvent,
  SessionLapRecord,
  SessionSnapshot,
  SessionStatus,
  StintRecord,
} from './types';

const DEFAULT_PIT_WINDOW_LEAD_TIME_MS = 120_000;

export interface SessionStepResult {
  readonly accepted: boolean;
  readonly events: readonly SessionEvent[];
  readonly snapshot: SessionSnapshot;
}

export interface ExitPitOptions {
  /** Novo piloto assumindo o kart (ou o mesmo piloto, se foi apenas abastecimento/ajuste). */
  readonly nextDriver: DriverProfile;
  /** Timestamp exato da saída do box em milissegundos. */
  readonly timestampMs: number;
  /** Alvo opcional específico para o novo stint (sobrescreve o padrão da sessão). */
  readonly targetStintDurationMs?: number;
}

/**
 * Máquina de estados pura de gestão de sessão (`PRACTICE_SPRINT` e `ENDURANCE`).
 *
 * Integra o `TimingEngine` (cronometragem GPS por 2 setores) com o controle de stints,
 * trocas de piloto no box, marcação automática de `inLap`/`outLap` e cálculo de *pace*
 * limpo (livre de contaminação por voltas de pit stop).
 */
export class SessionManager {
  private readonly config: SessionConfig;
  private readonly timingEngine: TimingEngine;

  private status: SessionStatus = 'IDLE';
  private startedAtMs: number | null = null;
  private endedAtMs: number | null = null;
  private lastKnownTimestampMs: number | null = null;

  private activeStint: StintRecord | null = null;
  private completedStints: StintRecord[] = [];
  private pitStops: PitStopRecord[] = [];
  private laps: SessionLapRecord[] = [];

  // Flags de rastreamento de pit stop para rotular automaticamente inLap e outLap
  private pendingInLap = false;
  private pendingOutLap = false;
  private activePitStopIndex: number | null = null;
  private lastCompletedPitStopIndex: number | null = null;

  constructor(config: SessionConfig, timingOptions?: TimingEngineOptions) {
    this.config = config;
    this.timingEngine = new TimingEngine(config.track, timingOptions);
  }

  /**
   * Inicia oficialmente a sessão e abre o Stint #1 com o piloto inicial.
   */
  public start(timestampMs: number): SessionStepResult {
    if (!Number.isFinite(timestampMs)) {
      throw new Error('timestampMs must be a finite number.');
    }
    if (this.status !== 'IDLE') {
      throw new Error(`Cannot start session from status "${this.status}".`);
    }

    this.status = 'RUNNING';
    this.startedAtMs = timestampMs;
    this.lastKnownTimestampMs = timestampMs;

    const firstStint: StintRecord = {
      stintNumber: 1,
      driver: { ...this.config.initialDriver },
      startedAtMs: timestampMs,
      endedAtMs: null,
      lapCount: 0,
      cleanLapCount: 0,
      bestLapMs: null,
      targetDurationMs: this.config.endurance?.targetStintDurationMs ?? null,
    };

    this.activeStint = firstStint;

    return {
      accepted: true,
      events: [{ type: 'SESSION_STARTED', timestampMs, stint: { ...firstStint } }],
      snapshot: this.getSnapshot(timestampMs),
    };
  }

  /**
   * Registra a entrada do kart no box (início de pit stop).
   * A volta em andamento será automaticamente marcada como `isInLap = true` (`isPitLap = true`)
   * para não contaminar o cálculo de pace limpo.
   */
  public enterPit(timestampMs: number): SessionStepResult {
    if (!Number.isFinite(timestampMs)) {
      throw new Error('timestampMs must be a finite number.');
    }
    if (this.status !== 'RUNNING' || this.activeStint === null) {
      throw new Error(`Cannot enter pit from status "${this.status}".`);
    }

    this.status = 'IN_PIT';
    this.lastKnownTimestampMs = Math.max(this.lastKnownTimestampMs ?? timestampMs, timestampMs);
    this.pendingInLap = true;

    const pitStop: PitStopRecord = {
      pitStopNumber: this.pitStops.length + 1,
      enteredAtMs: timestampMs,
      exitedAtMs: null,
      durationMs: null,
      previousDriver: { ...this.activeStint.driver },
      nextDriver: null,
      stintNumberBefore: this.activeStint.stintNumber,
      stintNumberAfter: null,
      inLapNumber: null,
      outLapNumber: null,
    };

    this.pitStops.push(pitStop);
    this.activePitStopIndex = this.pitStops.length - 1;

    return {
      accepted: true,
      events: [{ type: 'PIT_ENTERED', timestampMs, pitStop: { ...pitStop } }],
      snapshot: this.getSnapshot(timestampMs),
    };
  }

  /**
   * Registra a saída do box e abertura de um novo stint (troca de piloto ou reabastecimento).
   * Reseta o cronômetro do stint atual sem perder o histórico acumulado de voltas da equipe
   * e marca a próxima volta de saída como `isOutLap = true` (`isPitLap = true`).
   */
  public exitPit(options: ExitPitOptions): SessionStepResult {
    const { nextDriver, timestampMs, targetStintDurationMs } = options;

    if (!Number.isFinite(timestampMs)) {
      throw new Error('timestampMs must be a finite number.');
    }
    if (this.status !== 'IN_PIT' || this.activeStint === null || this.activePitStopIndex === null) {
      throw new Error(`Cannot exit pit from status "${this.status}".`);
    }

    const currentPitStop = this.pitStops[this.activePitStopIndex]!;
    if (timestampMs < currentPitStop.enteredAtMs) {
      throw new Error('Pit exit timestampMs cannot be earlier than pit entry timestampMs.');
    }

    // Fecha o stint anterior no instante da entrada no box (mantendo todo o histórico acumulado)
    const closedStint: StintRecord = {
      ...this.activeStint,
      endedAtMs: currentPitStop.enteredAtMs,
    };
    this.completedStints.push(closedStint);

    // Abre o novo stint com o novo piloto a partir da saída do box
    const nextStintNumber = closedStint.stintNumber + 1;
    const newStint: StintRecord = {
      stintNumber: nextStintNumber,
      driver: { ...nextDriver },
      startedAtMs: timestampMs,
      endedAtMs: null,
      lapCount: 0,
      cleanLapCount: 0,
      bestLapMs: null,
      targetDurationMs:
        targetStintDurationMs ?? this.config.endurance?.targetStintDurationMs ?? null,
    };
    this.activeStint = newStint;

    const updatedPitStop: PitStopRecord = {
      ...currentPitStop,
      exitedAtMs: timestampMs,
      durationMs: timestampMs - currentPitStop.enteredAtMs,
      nextDriver: { ...nextDriver },
      stintNumberAfter: nextStintNumber,
    };
    this.pitStops[this.activePitStopIndex] = updatedPitStop;

    this.lastCompletedPitStopIndex = this.activePitStopIndex;
    this.activePitStopIndex = null;
    this.status = 'RUNNING';
    this.pendingOutLap = true;
    this.lastKnownTimestampMs = Math.max(this.lastKnownTimestampMs ?? timestampMs, timestampMs);

    return {
      accepted: true,
      events: [
        {
          type: 'PIT_EXITED',
          timestampMs,
          pitStop: { ...updatedPitStop },
          newStint: { ...newStint },
        },
      ],
      snapshot: this.getSnapshot(timestampMs),
    };
  }

  /**
   * Encerra a sessão, fechando o stint ativo se ainda estiver aberto.
   */
  public finish(timestampMs: number): SessionStepResult {
    if (!Number.isFinite(timestampMs)) {
      throw new Error('timestampMs must be a finite number.');
    }
    if (this.status === 'FINISHED') {
      throw new Error('Session is already finished.');
    }

    if (this.activeStint !== null) {
      this.completedStints.push({
        ...this.activeStint,
        endedAtMs: timestampMs,
      });
      this.activeStint = null;
    }

    this.status = 'FINISHED';
    this.endedAtMs = timestampMs;
    this.lastKnownTimestampMs = Math.max(this.lastKnownTimestampMs ?? timestampMs, timestampMs);

    return {
      accepted: true,
      events: [{ type: 'SESSION_FINISHED', timestampMs }],
      snapshot: this.getSnapshot(timestampMs),
    };
  }

  /**
   * Processa uma amostra GPS contínua através do motor de cronometragem integrado.
   * Caso a sessão ainda esteja em `IDLE`, inicia-a automaticamente no timestamp da amostra.
   */
  public processSample(sample: GpsSample): SessionStepResult {
    if (this.status === 'FINISHED') {
      return {
        accepted: false,
        events: [],
        snapshot: this.getSnapshot(sample.timestampMs),
      };
    }

    const events: SessionEvent[] = [];

    if (this.status === 'IDLE') {
      const startStep = this.start(sample.timestampMs);
      events.push(...startStep.events);
    }

    const timingResult = this.timingEngine.processSample(sample);
    if (!timingResult.accepted) {
      return {
        accepted: false,
        events,
        snapshot: this.getSnapshot(),
      };
    }

    this.lastKnownTimestampMs = Math.max(
      this.lastKnownTimestampMs ?? sample.timestampMs,
      sample.timestampMs,
    );

    for (const timingEvent of timingResult.events) {
      events.push({ type: 'TIMING_EVENT', timingEvent });

      if (timingEvent.type === 'LAP_COMPLETED') {
        const sessionLap = this.registerCompletedLap(timingEvent.lap);
        events.push({ type: 'SESSION_LAP_RECORDED', lap: sessionLap });
      }
    }

    return {
      accepted: true,
      events,
      snapshot: this.getSnapshot(sample.timestampMs),
    };
  }

  /**
   * Processa um lote ordenado de amostras GPS.
   */
  public processSamples(samples: readonly GpsSample[]): {
    readonly events: readonly SessionEvent[];
    readonly snapshot: SessionSnapshot;
  } {
    const allEvents: SessionEvent[] = [];
    for (const sample of samples) {
      const step = this.processSample(sample);
      allEvents.push(...step.events);
    }
    return {
      events: allEvents,
      snapshot: this.getSnapshot(),
    };
  }

  /**
   * Retorna uma fotografia imutável da sessão no instante `currentTimestampMs`
   * (ou no último timestamp conhecido, garantindo 100% de determinismo).
   */
  public getSnapshot(currentTimestampMs?: number): SessionSnapshot {
    const refTimeMs =
      currentTimestampMs ?? this.endedAtMs ?? this.lastKnownTimestampMs ?? this.startedAtMs ?? 0;

    const timingSnapshot = this.timingEngine.getSnapshot();
    const cleanLaps = this.laps.filter((lap) => lap.isValidForPace);
    const pace = estimatePace(cleanLaps, this.config.paceOptions);

    const elapsedSessionMs =
      this.startedAtMs !== null
        ? Math.max(0, (this.endedAtMs ?? refTimeMs) - this.startedAtMs)
        : 0;

    const endurance = this.buildEnduranceSnapshot(refTimeMs, elapsedSessionMs, pace);

    return {
      sessionId: this.config.sessionId,
      ...(this.config.pairingCode !== undefined ? { pairingCode: this.config.pairingCode } : {}),
      ...(this.config.teamName !== undefined ? { teamName: this.config.teamName } : {}),
      mode: this.config.mode,
      status: this.status,
      trackId: timingSnapshot.trackId,
      direction: timingSnapshot.direction,
      ...(timingSnapshot.sessionDirection !== undefined
        ? { sessionDirection: timingSnapshot.sessionDirection }
        : {}),
      startedAtMs: this.startedAtMs,
      endedAtMs: this.endedAtMs,
      elapsedSessionMs,
      timing: timingSnapshot,
      laps: [...this.laps],
      cleanLaps,
      pace,
      endurance,
    };
  }

  private registerCompletedLap(lap: LapRecord): SessionLapRecord {
    // Determina flags de inLap / outLap de forma consistente para ambos os posicionamentos de box
    let isInLap = false;
    let isOutLap = false;

    if (this.pendingInLap) {
      isInLap = true;
      this.pendingInLap = false;
    } else if (this.pendingOutLap) {
      isOutLap = true;
      this.pendingOutLap = false;
    }

    const isPitLap = isInLap || isOutLap;
    const isValidForPace = !isPitLap;

    // Determina qual stint recebe a volta ANTES de anexar inLapNumber ao pit stop
    const targetStint = this.resolveStintForLap(isInLap);

    if (isInLap) {
      this.attachInLapToPitStop(lap.lapNumber);
    } else if (isOutLap) {
      this.attachOutLapToPitStop(lap.lapNumber);
    }

    const sessionLap: SessionLapRecord = {
      ...lap,
      stintNumber: targetStint.stintNumber,
      driverId: targetStint.driver.id,
      driverName: targetStint.driver.name,
      isInLap,
      isOutLap,
      isPitLap,
      isValidForPace,
    };

    this.laps.push(sessionLap);
    this.updateStintStats(targetStint.stintNumber, lap.lapTimeMs, isValidForPace);

    return sessionLap;
  }

  private resolveStintForLap(isInLap: boolean): StintRecord {
    // Se a inLap foi fechada logo após exitPit (box antes da linha de chegada),
    // atribui-a ao stint recém-encerrado; caso contrário, ao stint ativo.
    if (isInLap && this.status === 'RUNNING' && this.completedStints.length > 0) {
      const lastClosed = this.completedStints[this.completedStints.length - 1]!;
      if (this.lastCompletedPitStopIndex !== null) {
        const pit = this.pitStops[this.lastCompletedPitStopIndex]!;
        if (pit.stintNumberBefore === lastClosed.stintNumber && pit.inLapNumber === null) {
          return lastClosed;
        }
      }
    }

    if (this.activeStint !== null) {
      return this.activeStint;
    }

    if (this.completedStints.length > 0) {
      return this.completedStints[this.completedStints.length - 1]!;
    }

    return {
      stintNumber: 1,
      driver: this.config.initialDriver,
      startedAtMs: this.startedAtMs ?? 0,
      endedAtMs: null,
      lapCount: 0,
      cleanLapCount: 0,
      bestLapMs: null,
      targetDurationMs: null,
    };
  }

  private updateStintStats(stintNumber: number, lapTimeMs: number, isValidForPace: boolean): void {
    const applyUpdate = (stint: StintRecord): StintRecord => ({
      ...stint,
      lapCount: stint.lapCount + 1,
      cleanLapCount: stint.cleanLapCount + (isValidForPace ? 1 : 0),
      bestLapMs:
        isValidForPace && (stint.bestLapMs === null || lapTimeMs < stint.bestLapMs)
          ? lapTimeMs
          : stint.bestLapMs,
    });

    if (this.activeStint !== null && this.activeStint.stintNumber === stintNumber) {
      this.activeStint = applyUpdate(this.activeStint);
      return;
    }

    const idx = this.completedStints.findIndex((s) => s.stintNumber === stintNumber);
    if (idx >= 0) {
      this.completedStints[idx] = applyUpdate(this.completedStints[idx]!);
    }
  }

  private attachInLapToPitStop(lapNumber: number): void {
    const idx = this.activePitStopIndex ?? this.lastCompletedPitStopIndex;
    if (idx !== null && this.pitStops[idx] !== undefined && this.pitStops[idx]!.inLapNumber === null) {
      this.pitStops[idx] = {
        ...this.pitStops[idx]!,
        inLapNumber: lapNumber,
      };
    }
  }

  private attachOutLapToPitStop(lapNumber: number): void {
    const idx = this.lastCompletedPitStopIndex;
    if (idx !== null && this.pitStops[idx] !== undefined && this.pitStops[idx]!.outLapNumber === null) {
      this.pitStops[idx] = {
        ...this.pitStops[idx]!,
        outLapNumber: lapNumber,
      };
    }
  }

  private buildEnduranceSnapshot(
    refTimeMs: number,
    elapsedSessionMs: number,
    pace: ReturnType<typeof estimatePace>,
  ): EnduranceStateSnapshot {
    const leadTimeMs = this.config.endurance?.pitWindowLeadTimeMs ?? DEFAULT_PIT_WINDOW_LEAD_TIME_MS;

    const currentStintElapsedMs =
      this.activeStint !== null ? Math.max(0, refTimeMs - this.activeStint.startedAtMs) : 0;

    const targetDurationMs = this.activeStint?.targetDurationMs ?? null;
    const currentStintRemainingToTargetMs =
      targetDurationMs !== null ? targetDurationMs - currentStintElapsedMs : null;

    const isPitWindowOpen =
      currentStintRemainingToTargetMs !== null && currentStintRemainingToTargetMs <= leadTimeMs;

    const totalRaceDurationMs = this.config.endurance?.totalRaceDurationMs;
    const remainingRaceDurationMs =
      totalRaceDurationMs !== null && totalRaceDurationMs !== undefined
        ? Math.max(0, totalRaceDurationMs - elapsedSessionMs)
        : null;

    const projectionHorizonMs =
      remainingRaceDurationMs ??
      (currentStintRemainingToTargetMs !== null
        ? Math.max(0, currentStintRemainingToTargetMs)
        : null);

    const enduranceProjection =
      pace !== null && projectionHorizonMs !== null
        ? projectEndurance(pace, { remainingDurationMs: projectionHorizonMs })
        : null;

    return {
      activeStint: this.activeStint ? { ...this.activeStint } : null,
      completedStints: this.completedStints.map((s) => ({ ...s })),
      pitStops: this.pitStops.map((p) => ({ ...p })),
      currentStintElapsedMs,
      currentStintRemainingToTargetMs,
      isPitWindowOpen,
      remainingRaceDurationMs,
      enduranceProjection,
    };
  }
}
