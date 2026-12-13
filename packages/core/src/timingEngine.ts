import { detectGateCrossing, isWithinTrackBounds } from './geometry';
import {
  filterGpsSample,
  type GpsFilterRejectionReason,
  type GpsSignalFilterOptions,
} from './gps/signal-filter';
import { isTrackConfiguration, toTrackLayout } from './track-config';
import type {
  GateCrossing,
  GpsSample,
  LapRecord,
  SessionDirection,
  TimingEvent,
  TimingPhase,
  TimingSnapshot,
  TrackConfiguration,
  TrackDirection,
  TrackLayout,
} from './types';

export interface TimingEngineOptions {
  /**
   * Quando verdadeiro, ignora amostras GPS fora do bounding box da pista.
   * Padrão: false (permite testes e trechos de área de escape próximos sem perda de amostra).
   */
  readonly enforceBoundingBox?: boolean;
  /**
   * Precisão máxima aceita do GPS em metros. Amostras piores que este valor são descartadas.
   * Padrão: 15 m (via `filterGpsSample`).
   */
  readonly maxAccuracyMeters?: number;
  /**
   * Configuração do filtro físico de integridade GPS (velocidade máxima, aceleração e acurácia).
   * Passe `false` para desativar a filtragem física de velocidade/aceleração.
   */
  readonly signalFilter?: GpsSignalFilterOptions | false;
}

export interface TimingStepResult {
  /** Indica se a amostra foi aceita pelo motor (falso se inválida, imprecisa ou salto espúrio). */
  readonly accepted: boolean;
  /** Motivo da rejeição quando `accepted === false`. */
  readonly rejectionReason?: GpsFilterRejectionReason | 'OUT_OF_BOUNDS';
  /** Eventos gerados nesta transição (início de volta, fechamento de S1 ou volta completa). */
  readonly events: readonly TimingEvent[];
  /** Estado consolidado da sessão após processar esta amostra. */
  readonly snapshot: TimingSnapshot;
}

/**
 * Máquina de estados determinística para cronometragem de voltas completas e 2 setores (S1 e S2).
 *
 * Fluxo nominal:
 *   WAITING_START --(cruza largada/chegada)--> IN_SECTOR_1
 *   IN_SECTOR_1   --(cruza pórtico S1/S2)----> IN_SECTOR_2
 *   IN_SECTOR_2   --(cruza largada/chegada)--> IN_SECTOR_1 (registra volta e inicia a próxima)
 *
 * Recuperação resiliente:
 *   Se o receptor GPS perder o cruzamento do pórtico intermediário e o piloto cruzar
 *   novamente a linha de chegada após `minLapTimeMs`, a volta ainda é registrada com
 *   `isCompleteSectors = false` (S1/S2 nulos) e o cronômetro continua normalmente.
 */
export class TimingEngine {
  private readonly layout: TrackLayout;
  private readonly reportedDirection: TrackDirection;
  private readonly sessionDirection: SessionDirection | undefined;
  private readonly options: TimingEngineOptions;

  private phase: TimingPhase = 'WAITING_START';
  private previousSample: GpsSample | null = null;
  private lastAcceptedSpeedMps: number | null = null;
  private currentLapNumber = 0;
  private currentLapStartMs: number | null = null;
  private currentSector1Ms: number | null = null;
  private currentSector1EndMs: number | null = null;

  private completedLaps: LapRecord[] = [];
  private bestLapMs: number | null = null;
  private bestSector1Ms: number | null = null;
  private bestSector2Ms: number | null = null;

  constructor(track: TrackLayout | TrackConfiguration, options: TimingEngineOptions = {}) {
    if (isTrackConfiguration(track)) {
      this.layout = toTrackLayout(track);
      this.reportedDirection = track.isInverted ? 'reverse' : 'normal';
      this.sessionDirection = track.direction;
    } else {
      this.layout = track;
      this.reportedDirection = track.direction;
      this.sessionDirection = undefined;
    }
    this.options = options;
  }

  /**
   * Reinicia completamente a sessão de cronometragem mantendo o mesmo traçado.
   */
  public reset(): void {
    this.phase = 'WAITING_START';
    this.previousSample = null;
    this.lastAcceptedSpeedMps = null;
    this.currentLapNumber = 0;
    this.currentLapStartMs = null;
    this.currentSector1Ms = null;
    this.currentSector1EndMs = null;
    this.completedLaps = [];
    this.bestLapMs = null;
    this.bestSector1Ms = null;
    this.bestSector2Ms = null;
  }

  /**
   * Processa uma nova amostra GPS do fluxo contínuo de telemetria.
   */
  public processSample(sample: GpsSample): TimingStepResult {
    const eligibility = this.evaluateSampleEligibility(sample);
    if (!eligibility.accepted) {
      return {
        accepted: false,
        ...(eligibility.reason ? { rejectionReason: eligibility.reason } : {}),
        events: [],
        snapshot: this.getSnapshot(),
      };
    }

    const events: TimingEvent[] = [];

    if (this.previousSample !== null) {
      this.evaluateSegment(this.previousSample, sample, events);
    }

    this.previousSample = sample;
    if (eligibility.impliedSpeedMps !== null) {
      this.lastAcceptedSpeedMps = eligibility.impliedSpeedMps;
    }

    return {
      accepted: true,
      events,
      snapshot: this.getSnapshot(),
    };
  }

  /**
   * Processa um lote ordenado de amostras GPS e retorna todos os eventos emitidos.
   */
  public processSamples(samples: readonly GpsSample[]): {
    readonly events: readonly TimingEvent[];
    readonly snapshot: TimingSnapshot;
  } {
    const allEvents: TimingEvent[] = [];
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
   * Retorna uma fotografia imutável do estado atual da cronometragem.
   */
  public getSnapshot(): TimingSnapshot {
    const theoreticalBestLapMs =
      this.bestSector1Ms !== null && this.bestSector2Ms !== null
        ? this.bestSector1Ms + this.bestSector2Ms
        : null;

    return {
      trackId: this.layout.id,
      direction: this.reportedDirection,
      ...(this.sessionDirection !== undefined ? { sessionDirection: this.sessionDirection } : {}),
      phase: this.phase,
      currentLapNumber: this.currentLapNumber,
      currentLapStartMs: this.currentLapStartMs,
      currentSector1Ms: this.currentSector1Ms,
      lastSampleTimestampMs: this.previousSample?.timestampMs ?? null,
      completedLaps: [...this.completedLaps],
      bestLapMs: this.bestLapMs,
      bestSector1Ms: this.bestSector1Ms,
      bestSector2Ms: this.bestSector2Ms,
      theoreticalBestLapMs,
    };
  }

  private evaluateSampleEligibility(sample: GpsSample): {
    readonly accepted: boolean;
    readonly reason?: GpsFilterRejectionReason | 'OUT_OF_BOUNDS';
    readonly impliedSpeedMps: number | null;
  } {
    const filterConfig: GpsSignalFilterOptions =
      this.options.signalFilter === false
        ? {
            maxAccuracyMeters: this.options.maxAccuracyMeters ?? Number.POSITIVE_INFINITY,
            maxSpeedKmh: Number.POSITIVE_INFINITY,
            maxLongitudinalAccelMps2: null,
          }
        : {
            ...(this.options.signalFilter ?? {}),
            ...(this.options.maxAccuracyMeters !== undefined
              ? { maxAccuracyMeters: this.options.maxAccuracyMeters }
              : {}),
            previousSpeedMps: this.lastAcceptedSpeedMps,
          };

    const filterResult = filterGpsSample(this.previousSample, sample, filterConfig);
    if (!filterResult.accepted) {
      return {
        accepted: false,
        reason: filterResult.reason,
        impliedSpeedMps: null,
      };
    }

    if (this.options.enforceBoundingBox && !isWithinTrackBounds(sample, this.layout)) {
      return {
        accepted: false,
        reason: 'OUT_OF_BOUNDS',
        impliedSpeedMps: null,
      };
    }

    return {
      accepted: true,
      impliedSpeedMps: filterResult.impliedSpeedMps,
    };
  }

  private evaluateSegment(
    prevSample: GpsSample,
    currSample: GpsSample,
    events: TimingEvent[],
  ): void {
    const crossingOptions = {
      direction: this.layout.direction,
      toleranceMeters: this.layout.gateToleranceMeters,
    };

    const startCrossing = detectGateCrossing(
      prevSample,
      currSample,
      this.layout.startFinishLine,
      this.layout.origin,
      crossingOptions,
    );

    const sectorCrossing = detectGateCrossing(
      prevSample,
      currSample,
      this.layout.sectorSplitLine,
      this.layout.origin,
      crossingOptions,
    );

    // Ordena eventuais cruzamentos no mesmo intervalo GPS em ordem cronológica exata
    const candidates: Array<{ kind: 'start' | 'sector'; crossing: GateCrossing }> = [];
    if (startCrossing !== null) {
      candidates.push({ kind: 'start', crossing: startCrossing });
    }
    if (sectorCrossing !== null) {
      candidates.push({ kind: 'sector', crossing: sectorCrossing });
    }
    candidates.sort((a, b) => a.crossing.timestampMs - b.crossing.timestampMs);

    for (const candidate of candidates) {
      if (candidate.kind === 'start') {
        this.handleStartFinishCrossing(candidate.crossing, events);
      } else {
        this.handleSectorSplitCrossing(candidate.crossing, events);
      }
    }
  }

  private handleStartFinishCrossing(crossing: GateCrossing, events: TimingEvent[]): void {
    if (this.phase === 'WAITING_START') {
      this.phase = 'IN_SECTOR_1';
      this.currentLapNumber = 1;
      this.currentLapStartMs = crossing.timestampMs;
      this.currentSector1Ms = null;
      this.currentSector1EndMs = null;

      events.push({
        type: 'LAP_STARTED',
        lapNumber: this.currentLapNumber,
        timestampMs: crossing.timestampMs,
        crossing,
      });
      return;
    }

    if (this.currentLapStartMs === null) {
      return;
    }

    const lapTimeMs = crossing.timestampMs - this.currentLapStartMs;
    if (lapTimeMs < this.layout.minLapTimeMs) {
      // Debounce: ignora disparo duplicado muito próximo à linha de chegada
      return;
    }

    if (
      this.phase === 'IN_SECTOR_2' &&
      this.currentSector1Ms !== null &&
      this.currentSector1EndMs !== null
    ) {
      const sector2Ms = crossing.timestampMs - this.currentSector1EndMs;
      if (sector2Ms < this.layout.minSectorTimeMs) {
        return;
      }

      this.recordCompletedLap(
        crossing,
        lapTimeMs,
        this.currentSector1Ms,
        sector2Ms,
        true,
        events,
      );
      return;
    }

    // Fallback resiliente: cruzou a linha de chegada novamente sem ter detectado o pórtico S1/S2
    this.recordCompletedLap(crossing, lapTimeMs, null, null, false, events);
  }

  private handleSectorSplitCrossing(crossing: GateCrossing, events: TimingEvent[]): void {
    if (this.phase !== 'IN_SECTOR_1' || this.currentLapStartMs === null) {
      return;
    }

    const sector1Ms = crossing.timestampMs - this.currentLapStartMs;
    if (sector1Ms < this.layout.minSectorTimeMs) {
      return;
    }

    const previousBestS1 = this.bestSector1Ms;
    const deltaToPreviousBestS1Ms = previousBestS1 !== null ? sector1Ms - previousBestS1 : null;
    const isBestSector1 = previousBestS1 === null || sector1Ms < previousBestS1;

    if (isBestSector1) {
      this.bestSector1Ms = sector1Ms;
    }

    this.currentSector1Ms = sector1Ms;
    this.currentSector1EndMs = crossing.timestampMs;
    this.phase = 'IN_SECTOR_2';

    events.push({
      type: 'SECTOR_1_COMPLETED',
      lapNumber: this.currentLapNumber,
      sector1Ms,
      deltaToPreviousBestS1Ms,
      isBestSector1,
      timestampMs: crossing.timestampMs,
      crossing,
    });
  }

  private recordCompletedLap(
    crossing: GateCrossing,
    lapTimeMs: number,
    sector1Ms: number | null,
    sector2Ms: number | null,
    isCompleteSectors: boolean,
    events: TimingEvent[],
  ): void {
    if (this.currentLapStartMs === null) {
      return;
    }

    const previousBestLap = this.bestLapMs;
    const deltaToPreviousBestMs = previousBestLap !== null ? lapTimeMs - previousBestLap : null;
    const isSessionBest = previousBestLap === null || lapTimeMs < previousBestLap;

    if (isSessionBest) {
      this.bestLapMs = lapTimeMs;
    }

    if (sector2Ms !== null && (this.bestSector2Ms === null || sector2Ms < this.bestSector2Ms)) {
      this.bestSector2Ms = sector2Ms;
    }

    const lap: LapRecord = {
      lapNumber: this.currentLapNumber,
      startTimestampMs: this.currentLapStartMs,
      endTimestampMs: crossing.timestampMs,
      lapTimeMs,
      sector1Ms,
      sector2Ms,
      deltaToPreviousBestMs,
      isCompleteSectors,
      isSessionBest,
    };

    this.completedLaps.push(lap);

    events.push({
      type: 'LAP_COMPLETED',
      lap,
      crossing,
    });

    // Inicia imediatamente a próxima volta a partir do timestamp exato do cruzamento
    this.currentLapNumber += 1;
    this.currentLapStartMs = crossing.timestampMs;
    this.currentSector1Ms = null;
    this.currentSector1EndMs = null;
    this.phase = 'IN_SECTOR_1';
  }
}
