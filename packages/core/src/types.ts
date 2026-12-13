/**
 * Coordenada geográfica no sistema WGS84 (graus decimais).
 */
export interface GeoCoordinate {
  readonly lat: number;
  readonly lon: number;
}

/**
 * Ponto projetado no plano cartesiano local ENU (East-North-Up) em metros.
 * - x: deslocamento para Leste (+) / Oeste (-)
 * - y: deslocamento para Norte (+) / Sul (-)
 */
export interface Point2D {
  readonly x: number;
  readonly y: number;
}

/**
 * Amostra bruta recebida de um receptor GPS (1 Hz a 10+ Hz).
 */
export interface GpsSample extends GeoCoordinate {
  /** Instante da amostra em milissegundos (epoch ou relógio monotônico da sessão). */
  readonly timestampMs: number;
  /** Precisão horizontal estimada pelo receptor GPS, em metros (opcional). */
  readonly accuracyMeters?: number;
  /** Velocidade instantânea reportada pelo GPS em m/s (opcional). */
  readonly speedMps?: number;
}

/**
 * Sentido de operação de um traçado no kartódromo.
 */
export type TrackDirection = 'normal' | 'reverse';

/**
 * Segmento de reta que representa um pórtico virtual de cronometragem
 * (linha de largada/chegada ou linha de divisão de setor).
 *
 * Convenção de orientação (olhando no sentido NORMAL da pista):
 * - `pointA`: extremidade à ESQUERDA do piloto.
 * - `pointB`: extremidade à DIREITA do piloto.
 *
 * Com essa convenção, o vetor normal válido para o sentido normal é obtido pela
 * rotação de +90° (anti-horária) do vetor (pointB - pointA) no plano ENU.
 * No sentido invertido (`reverse`), o vetor normal é multiplicado por -1.
 */
export interface TimingGate {
  readonly id: string;
  readonly name: string;
  readonly pointA: GeoCoordinate;
  readonly pointB: GeoCoordinate;
}

/**
 * Retângulo envolvente geográfico (bounding box) da pista para validação espacial.
 */
export interface BoundingBox {
  readonly minLat: number;
  readonly maxLat: number;
  readonly minLon: number;
  readonly maxLon: number;
}

/**
 * Definição completa de um traçado de kartódromo com cronometragem em 2 setores.
 */
export interface TrackLayout {
  readonly id: string;
  readonly name: string;
  readonly venue: string;
  readonly layoutCode: string;
  readonly direction: TrackDirection;
  /** Ponto de referência local usado como origem (0, 0) da projeção plana ENU. */
  readonly origin: GeoCoordinate;
  /** Pórtico da linha de largada/chegada. */
  readonly startFinishLine: TimingGate;
  /** Pórtico intermediário que divide a volta em Setor 1 (S1) e Setor 2 (S2). */
  readonly sectorSplitLine: TimingGate;
  /** Limites geográficos da pista. */
  readonly boundingBox: BoundingBox;
  /**
   * Extensão lateral adicional (em metros) aplicada a cada ponta do pórtico
   * para absorver deriva lateral do GPS próximo às zebras/muro.
   */
  readonly gateToleranceMeters: number;
  /** Tempo mínimo plausível de um setor (ms) para evitar disparos duplicados por ruído GPS. */
  readonly minSectorTimeMs: number;
  /** Tempo mínimo plausível de uma volta completa (ms) para debounce e integridade. */
  readonly minLapTimeMs: number;
}

/**
 * Resultado detalhado de um cruzamento válido de pórtico detectado entre duas amostras GPS.
 */
export interface GateCrossing {
  readonly gateId: string;
  /** Fração linear da interseção no segmento [P1, P2], no intervalo [0, 1]. */
  readonly alpha: number;
  /** Fração da interseção ao longo do segmento do pórtico (com tolerância), no intervalo [0, 1]. */
  readonly beta: number;
  /** Timestamp exato interpolado do cruzamento em milissegundos: t1 + alpha * (t2 - t1). */
  readonly timestampMs: number;
  /** Coordenada geográfica interpolada exatamente no ponto de cruzamento. */
  readonly coordinate: GeoCoordinate;
  /** Velocidade média estimada entre P1 e P2 em m/s. */
  readonly speedMps: number;
  /** Cosseno do ângulo entre o vetor movimento e a normal válida do pórtico (0 < cos <= 1). */
  readonly alignmentCosine: number;
}

/**
 * Estados da máquina de cronometragem por 2 setores.
 */
export type TimingPhase = 'WAITING_START' | 'IN_SECTOR_1' | 'IN_SECTOR_2';

/**
 * Registro completo de uma volta finalizada.
 */
export interface LapRecord {
  readonly lapNumber: number;
  readonly startTimestampMs: number;
  readonly endTimestampMs: number;
  readonly lapTimeMs: number;
  /** Duração do Setor 1 (ms). Pode ser null se houve falha de GPS no pórtico intermediário. */
  readonly sector1Ms: number | null;
  /** Duração do Setor 2 (ms). Pode ser null se houve falha de GPS no pórtico intermediário. */
  readonly sector2Ms: number | null;
  /**
   * Diferença em relação à melhor volta ANTERIOR (ms).
   * Negativo significa que esta volta bateu o recorde da sessão; null na primeira volta válida.
   */
  readonly deltaToPreviousBestMs: number | null;
  /** Indica se a volta teve ambos os setores fechados corretamente. */
  readonly isCompleteSectors: boolean;
  /** Indica se esta volta estabeleceu o novo recorde da sessão no momento em que foi fechada. */
  readonly isSessionBest: boolean;
}

/**
 * Eventos discretos emitidos pela máquina de estados a cada amostra GPS processada.
 */
export type TimingEvent =
  | {
      readonly type: 'LAP_STARTED';
      readonly lapNumber: number;
      readonly timestampMs: number;
      readonly crossing: GateCrossing;
    }
  | {
      readonly type: 'SECTOR_1_COMPLETED';
      readonly lapNumber: number;
      readonly sector1Ms: number;
      readonly deltaToPreviousBestS1Ms: number | null;
      readonly isBestSector1: boolean;
      readonly timestampMs: number;
      readonly crossing: GateCrossing;
    }
  | {
      readonly type: 'LAP_COMPLETED';
      readonly lap: LapRecord;
      readonly crossing: GateCrossing;
    };

/**
 * Fotografia imutável do estado atual da sessão de cronometragem.
 */
export interface TimingSnapshot {
  readonly trackId: string;
  readonly direction: TrackDirection;
  readonly phase: TimingPhase;
  readonly currentLapNumber: number;
  readonly currentLapStartMs: number | null;
  readonly currentSector1Ms: number | null;
  readonly lastSampleTimestampMs: number | null;
  readonly completedLaps: readonly LapRecord[];
  readonly bestLapMs: number | null;
  readonly bestSector1Ms: number | null;
  readonly bestSector2Ms: number | null;
  /** Volta teórica ideal: bestSector1Ms + bestSector2Ms (null enquanto faltar algum setor). */
  readonly theoreticalBestLapMs: number | null;
}

/**
 * Tendência estatística do ritmo de voltas obtida via regressão linear.
 */
export type PaceTrend = 'improving' | 'stable' | 'degrading' | 'insufficient_data';

/**
 * Métricas estatísticas calculadas sobre uma janela móvel das últimas N voltas válidas.
 */
export interface PaceEstimate {
  /** Quantidade de voltas válidas efetivamente usadas na janela de cálculo. */
  readonly sampleCount: number;
  /** Quantidade de voltas descartadas pelo filtro de outliers (ex.: pit-stop, bandeira amarela). */
  readonly filteredOutlierCount: number;
  /** Média aritmética das voltas da janela (ms). */
  readonly meanLapTimeMs: number;
  /** Mediana das voltas da janela (ms). */
  readonly medianLapTimeMs: number;
  /** Desvio padrão amostral das voltas na janela (ms). */
  readonly stdDevMs: number;
  /** Coeficiente de variação adimensional (stdDevMs / meanLapTimeMs). */
  readonly coefficientOfVariation: number;
  /** Coeficiente angular da regressão linear OLS (ms/volta). Negativo = piloto acelerando. */
  readonly slopeMsPerLap: number;
  /** Intercepto da regressão linear OLS para índice 0 da janela (ms). */
  readonly interceptMs: number;
  /**
   * Coeficiente de determinação R² da regressão linear (0 a 1).
   * Null quando n < 2 ou quando todas as voltas têm variância nula (SS_tot = 0).
   */
  readonly rSquared: number | null;
  /** Classificação qualitativa da tendência de ritmo. */
  readonly trend: PaceTrend;
  /** Tempo previsto para a próxima volta usando o modelo de pace (ms). */
  readonly nextLapPredictionMs: number;
}

/**
 * Projeção de voltas e tempo restante para gestão de stints em corridas de endurance.
 */
export interface EnduranceProjection {
  /** Tempo restante considerado na projeção (ms). */
  readonly remainingDurationMs: number;
  /** Ritmo médio de referência utilizado (ms/volta). */
  readonly referencePaceMs: number;
  /** Número contínuo estimado de voltas no ritmo médio (remainingDurationMs / meanLapTimeMs). */
  readonly exactLapsAtMeanPace: number;
  /** Número inteiro de voltas completas estimadas mantendo o ritmo médio. */
  readonly projectedCompleteLapsMean: number;
  /** Tempo residual após a última volta completa no ritmo médio (ms). */
  readonly residualTimeAfterCompleteLapsMs: number;
  /** Número inteiro de voltas completas considerando a tendência linear (com limites de segurança). */
  readonly projectedCompleteLapsWithTrend: number;
  /** Tempo estimado para completar `targetLaps` (quando informado), em ms. */
  readonly projectedDurationForTargetLapsMs: number | null;
  /** Incerteza estimada (1 desvio padrão = s * sqrt(k)) para `targetLaps`, em ms. */
  readonly durationUncertaintyStdDevMs: number | null;
}
