/**
 * Coordenada geográfica no sistema WGS84 (graus decimais).
 */
export interface GeoCoordinate {
  readonly lat: number;
  readonly lon: number;
}

/** Alias semântico para coordenada geográfica WGS84. */
export type GeoPoint = GeoCoordinate;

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
 * Sentido relativo de operação de um traçado (compatível com a Fase 1).
 */
export type TrackDirection = 'normal' | 'reverse';

/**
 * Sentido de rotação da sessão no kartódromo (horário ou anti-horário).
 */
export type SessionDirection = 'CLOCKWISE' | 'COUNTER_CLOCKWISE';

/**
 * Papel semântico de um pórtico na cronometragem em 2 setores.
 */
export type GateRole = 'FINISH_LINE' | 'SECTOR_1_SPLIT';

/**
 * Segmento de reta que representa um pórtico virtual de cronometragem
 * (linha de largada/chegada ou linha de divisão de setor).
 *
 * Convenção de orientação (olhando no sentido válido de passagem):
 * - `pointA` (ou `p1`): extremidade à ESQUERDA do piloto.
 * - `pointB` (ou `p2`): extremidade à DIREITA do piloto.
 *
 * Se `validDirection` for informado, ele define explicitamente o vetor normal unitário
 * de cruzamento no plano ENU; caso contrário, o motor deriva a normal por rotação de +90°
 * do vetor (pointB - pointA).
 */
export interface TimingGate {
  readonly id: string;
  readonly name: string;
  readonly role?: GateRole;
  readonly pointA: GeoCoordinate;
  readonly pointB: GeoCoordinate;
  readonly p1?: GeoPoint;
  readonly p2?: GeoPoint;
  readonly validDirection?: Point2D;
}

/**
 * Pórtico calibrado a partir de um ponto central e um rumo (heading em graus),
 * contendo o segmento transversal `p1`–`p2` e o vetor normal unitário `validDirection`.
 */
export interface CalibratedGate extends TimingGate {
  readonly center: GeoPoint;
  /** Rumo de cruzamento válido em graus (0° = Norte, 90° = Leste, 180° = Sul, 270° = Oeste). */
  readonly headingDeg: number;
  /** Metade da largura total do pórtico em metros (largura total = 2 * halfWidthMeters). */
  readonly halfWidthMeters: number;
  /** Extremidade esquerda do pórtico (alias idêntico a `pointA`). */
  readonly p1: GeoPoint;
  /** Extremidade direita do pórtico (alias idêntico a `pointB`). */
  readonly p2: GeoPoint;
  /** Vetor unitário normal no plano ENU apontando no sentido válido de passagem. */
  readonly validDirection: Point2D;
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
 * Definição geométrica base de uma variante de traçado (ex.: "RBC - Traçado Principal"),
 * independente do sentido ativo da sessão (horário ou anti-horário).
 */
export interface TrackVariant {
  readonly id: string;
  readonly name: string;
  readonly venue: string;
  readonly layoutCode: string;
  /** Sentido em que os pórticos base foram calibrados (geralmente 'CLOCKWISE'). */
  readonly baseDirection: SessionDirection;
  /** Ponto de referência local usado como origem (0, 0) da projeção plana ENU. */
  readonly origin: GeoPoint;
  /** Pórtico base da linha de largada/chegada (`FINISH_LINE`). */
  readonly finishLine: CalibratedGate;
  /** Pórtico base da divisão intermediária de setores (`SECTOR_1_SPLIT`). */
  readonly sector1Split: CalibratedGate;
  /** Limites geográficos da variante. */
  readonly boundingBox: BoundingBox;
  /** Tolerância lateral adicional nas pontas do pórtico (metros). */
  readonly gateToleranceMeters: number;
  /** Tempo mínimo plausível de um setor (ms) para debounce. */
  readonly minSectorTimeMs: number;
  /** Tempo mínimo plausível de uma volta completa (ms) para debounce. */
  readonly minLapTimeMs: number;
}

/**
 * Definição completa de um kartódromo com múltiplas variantes de traçado.
 */
export interface TrackDefinition {
  readonly id: string;
  readonly name: string;
  readonly city: string;
  readonly country: string;
  readonly defaultOrigin: GeoPoint;
  readonly variants: readonly TrackVariant[];
}

/**
 * Configuração ativa de uma sessão, resolvida a partir de uma `TrackVariant` e um sentido
 * (`CLOCKWISE` ou `COUNTER_CLOCKWISE`), com vetores `validDirection` já ajustados.
 */
export interface TrackConfiguration {
  readonly id: string;
  readonly name: string;
  readonly venue: string;
  readonly layoutCode: string;
  readonly variantId: string;
  readonly variantName: string;
  readonly baseDirection: SessionDirection;
  readonly direction: SessionDirection;
  /** Verdadeiro quando o sentido ativo é oposto ao `baseDirection` da variante. */
  readonly isInverted: boolean;
  readonly origin: GeoPoint;
  readonly finishLine: CalibratedGate;
  readonly sector1Split: CalibratedGate;
  readonly gates: {
    readonly FINISH_LINE: CalibratedGate;
    readonly SECTOR_1_SPLIT: CalibratedGate;
  };
  readonly boundingBox: BoundingBox;
  readonly gateToleranceMeters: number;
  readonly minSectorTimeMs: number;
  readonly minLapTimeMs: number;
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
  /** Sentido explícito da sessão ('CLOCKWISE' | 'COUNTER_CLOCKWISE') quando iniciado via TrackConfiguration. */
  readonly sessionDirection?: SessionDirection;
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
