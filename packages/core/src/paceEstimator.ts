import type { EnduranceProjection, LapRecord, PaceEstimate, PaceTrend } from './types';

export interface PaceEstimatorOptions {
  /** Quantidade máxima N de voltas válidas mais recentes na janela móvel. Padrão: 5. */
  readonly windowSize?: number;
  /**
   * Fator multiplicativo sobre a mediana para descartar voltas anômalas (pit-stop, bandeira amarela, rodada).
   * Por exemplo, 1.15 descarta voltas mais lentas que 115% da mediana.
   * Defina como `null` para desativar o filtro de outliers. Padrão: 1.15.
   */
  readonly maxOutlierRatioToMedian?: number | null;
  /**
   * Limiar absoluto da inclinação (ms/volta) abaixo do qual o ritmo é considerado 'stable'.
   * Padrão: 50 ms/volta.
   */
  readonly stabilityThresholdMsPerLap?: number;
}

export interface EnduranceProjectionOptions {
  /** Tempo restante de corrida ou stint em milissegundos. */
  readonly remainingDurationMs: number;
  /** Meta opcional de voltas restantes para estimar o tempo total e sua incerteza. */
  readonly targetLaps?: number;
  /**
   * Limite fracional de segurança para a projeção com tendência linear (evita extrapolações
   * não físicas em stints muito longos). Padrão: 0.15 (±15% em relação à média).
   */
  readonly trendClampFraction?: number;
}

/**
 * Calcula a mediana de um conjunto não vazio de números.
 */
export function computeMedian(values: readonly number[]): number {
  if (values.length === 0) {
    throw new Error('Cannot compute median of an empty array.');
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid]!;
  }
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Extrai apenas os tempos de volta válidos (em ms) a partir de registros `LapRecord` ou números puros.
 */
function extractLapTimesMs(input: readonly (LapRecord | number)[]): number[] {
  const result: number[] = [];
  for (const item of input) {
    const lapTimeMs = typeof item === 'number' ? item : item.lapTimeMs;
    if (Number.isFinite(lapTimeMs) && lapTimeMs > 0) {
      result.push(lapTimeMs);
    }
  }
  return result;
}

/**
 * Calcula estatísticas de pace (média móvel, mediana, desvio padrão amostral e regressão linear OLS)
 * sobre as últimas N voltas válidas.
 *
 * Retorna `null` caso não existam voltas válidas após a filtragem.
 */
export function estimatePace(
  laps: readonly (LapRecord | number)[],
  options: PaceEstimatorOptions = {},
): PaceEstimate | null {
  const {
    windowSize = 5,
    maxOutlierRatioToMedian = 1.15,
    stabilityThresholdMsPerLap = 50,
  } = options;

  if (!Number.isInteger(windowSize) || windowSize <= 0) {
    throw new Error('windowSize must be a positive integer.');
  }

  const allValidTimes = extractLapTimesMs(laps);
  if (allValidTimes.length === 0) {
    return null;
  }

  let filteredTimes = allValidTimes;
  let filteredOutlierCount = 0;

  // Filtro robusto baseado na mediana global (somente aplicado com >= 3 voltas para não descartar amostras legítimas iniciais)
  if (maxOutlierRatioToMedian !== null && allValidTimes.length >= 3) {
    const globalMedian = computeMedian(allValidTimes);
    const upperThreshold = globalMedian * maxOutlierRatioToMedian;
    const kept = allValidTimes.filter((t) => t <= upperThreshold);

    if (kept.length > 0) {
      filteredOutlierCount = allValidTimes.length - kept.length;
      filteredTimes = kept;
    }
  }

  // Seleciona a janela móvel das últimas N voltas válidas
  const windowTimes = filteredTimes.slice(-windowSize);
  const n = windowTimes.length;
  if (n === 0) {
    return null;
  }

  // Média e mediana
  const sumY = windowTimes.reduce((acc, y) => acc + y, 0);
  const meanLapTimeMs = sumY / n;
  const medianLapTimeMs = computeMedian(windowTimes);

  // Desvio padrão amostral (denominador n - 1 para estimador não enviesado da variância)
  let sumSquaredDeviations = 0;
  for (const y of windowTimes) {
    const diff = y - meanLapTimeMs;
    sumSquaredDeviations += diff * diff;
  }
  const stdDevMs = n >= 2 ? Math.sqrt(sumSquaredDeviations / (n - 1)) : 0;
  const coefficientOfVariation = meanLapTimeMs > 0 ? stdDevMs / meanLapTimeMs : 0;

  // Regressão linear simples por mínimos quadrados ordinários (OLS): y(i) = a + b * i, i = 0..n-1
  let slopeMsPerLap = 0;
  let interceptMs = meanLapTimeMs;
  let rSquared: number | null = null;
  let trend: PaceTrend = 'insufficient_data';
  let nextLapPredictionMs = meanLapTimeMs;

  if (n >= 2) {
    const meanX = (n - 1) / 2;
    let sxx = 0;
    let sxy = 0;

    for (let i = 0; i < n; i++) {
      const dx = i - meanX;
      const dy = windowTimes[i]! - meanLapTimeMs;
      sxx += dx * dx;
      sxy += dx * dy;
    }

    slopeMsPerLap = sxx > 0 ? sxy / sxx : 0;
    interceptMs = meanLapTimeMs - slopeMsPerLap * meanX;

    // R² = 1 - SS_res / SS_tot (indefinido se SS_tot == 0)
    if (sumSquaredDeviations > 1e-9) {
      let ssRes = 0;
      for (let i = 0; i < n; i++) {
        const predicted = interceptMs + slopeMsPerLap * i;
        const residual = windowTimes[i]! - predicted;
        ssRes += residual * residual;
      }
      rSquared = Math.max(0, Math.min(1, 1 - ssRes / sumSquaredDeviations));
    } else {
      rSquared = null;
    }

    nextLapPredictionMs = Math.max(1, interceptMs + slopeMsPerLap * n);

    if (slopeMsPerLap < -stabilityThresholdMsPerLap) {
      trend = 'improving';
    } else if (slopeMsPerLap > stabilityThresholdMsPerLap) {
      trend = 'degrading';
    } else {
      trend = 'stable';
    }
  }

  return {
    sampleCount: n,
    filteredOutlierCount,
    meanLapTimeMs,
    medianLapTimeMs,
    stdDevMs,
    coefficientOfVariation,
    slopeMsPerLap,
    interceptMs,
    rSquared,
    trend,
    nextLapPredictionMs,
  };
}

/**
 * Projeta voltas restantes e tempo estimado para gestão de stints/endurance
 * a partir de uma estimativa de pace.
 */
export function projectEndurance(
  pace: PaceEstimate,
  options: EnduranceProjectionOptions,
): EnduranceProjection {
  const { remainingDurationMs, targetLaps, trendClampFraction = 0.15 } = options;

  if (!Number.isFinite(remainingDurationMs) || remainingDurationMs < 0) {
    throw new Error('remainingDurationMs must be a finite non-negative number.');
  }
  if (targetLaps !== undefined && (!Number.isInteger(targetLaps) || targetLaps < 0)) {
    throw new Error('targetLaps must be a non-negative integer.');
  }

  const referencePaceMs = pace.meanLapTimeMs;
  const exactLapsAtMeanPace = remainingDurationMs / referencePaceMs;
  const projectedCompleteLapsMean = Math.floor(exactLapsAtMeanPace);
  const residualTimeAfterCompleteLapsMs =
    remainingDurationMs - projectedCompleteLapsMean * referencePaceMs;

  // Projeção iterativa levando em conta a inclinação linear, limitada a uma banda física segura
  const minClampedLapMs = referencePaceMs * (1 - trendClampFraction);
  const maxClampedLapMs = referencePaceMs * (1 + trendClampFraction);

  const predictFutureLapMs = (futureIndex: number): number => {
    const raw =
      pace.sampleCount >= 2
        ? pace.interceptMs + pace.slopeMsPerLap * (pace.sampleCount + futureIndex)
        : referencePaceMs;
    return Math.min(maxClampedLapMs, Math.max(minClampedLapMs, raw));
  };

  let accumulatedMs = 0;
  let projectedCompleteLapsWithTrend = 0;
  const maxIterations = Math.ceil(remainingDurationMs / Math.max(1, minClampedLapMs)) + 1;

  for (let k = 0; k < maxIterations; k++) {
    const nextLapMs = predictFutureLapMs(k);
    if (accumulatedMs + nextLapMs <= remainingDurationMs + 1e-6) {
      accumulatedMs += nextLapMs;
      projectedCompleteLapsWithTrend += 1;
    } else {
      break;
    }
  }

  let projectedDurationForTargetLapsMs: number | null = null;
  let durationUncertaintyStdDevMs: number | null = null;

  if (targetLaps !== undefined) {
    projectedDurationForTargetLapsMs = targetLaps * referencePaceMs;
    // Propagação de variância para k voltas independentes: sigma_total = s * sqrt(k)
    durationUncertaintyStdDevMs = pace.stdDevMs * Math.sqrt(targetLaps);
  }

  return {
    remainingDurationMs,
    referencePaceMs,
    exactLapsAtMeanPace,
    projectedCompleteLapsMean,
    residualTimeAfterCompleteLapsMs,
    projectedCompleteLapsWithTrend,
    projectedDurationForTargetLapsMs,
    durationUncertaintyStdDevMs,
  };
}
