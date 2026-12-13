import type { SessionLapRecord, SessionSnapshot, StintRecord } from './types';

/**
 * Métricas estatísticas consolidadas de um stint de endurance para comparativo lado a lado.
 * Todos os cálculos excluem automaticamente voltas de pit stop (`isInLap` / `isOutLap`).
 */
export interface StintComparisonMetric {
  readonly stintNumber: number;
  readonly driverId: string;
  readonly driverName: string;
  readonly isActive: boolean;
  readonly totalLapCount: number;
  /** Total de voltas válidas (excluindo `inLap` e `outLap`). */
  readonly validLapCount: number;
  readonly bestLapMs: number | null;
  readonly bestSector1Ms: number | null;
  readonly bestSector2Ms: number | null;
  /** Pace médio aritmético das voltas válidas do stint (ms). */
  readonly meanLapTimeMs: number | null;
  /** Desvio padrão amostral das voltas válidas do stint (ms) — mede consistência. */
  readonly consistencyStdDevMs: number | null;
  /** Média das 3 primeiras voltas válidas do stint (ms), quando há >= 3 voltas válidas. */
  readonly firstThreeMeanMs: number | null;
  /** Média das 3 últimas voltas válidas do stint (ms), quando há >= 3 voltas válidas. */
  readonly lastThreeMeanMs: number | null;
  /**
   * Indicador de degradação de ritmo (`lastThreeMeanMs - firstThreeMeanMs`, em ms).
   * - Positivo (`+`): degradação (últimas 3 voltas mais lentas que as 3 primeiras).
   * - Negativo (`-`): evolução (últimas 3 voltas mais rápidas que as 3 primeiras).
   * - `null`: menos de 3 voltas válidas no stint.
   */
  readonly degradationMs: number | null;
}

function meanOf(values: readonly number[]): number {
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

function sampleStdDev(values: readonly number[], mean: number): number {
  if (values.length < 2) {
    return 0;
  }
  let sumSq = 0;
  for (const v of values) {
    const diff = v - mean;
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq / (values.length - 1));
}

/**
 * Calcula métricas comparativas de cada stint de uma sessão (`ENDURANCE` ou `PRACTICE_SPRINT`),
 * incluindo consistência (desvio padrão) e degradação de ritmo (3 últimas vs. 3 primeiras voltas válidas).
 */
export function computeStintComparisons(snapshot: SessionSnapshot): readonly StintComparisonMetric[] {
  const stintMap = new Map<
    number,
    {
      stintNumber: number;
      driverId: string;
      driverName: string;
      isActive: boolean;
    }
  >();

  const registerStint = (stint: StintRecord, isActive: boolean) => {
    stintMap.set(stint.stintNumber, {
      stintNumber: stint.stintNumber,
      driverId: stint.driver.id,
      driverName: stint.driver.name,
      isActive,
    });
  };

  for (const completed of snapshot.endurance.completedStints) {
    registerStint(completed, false);
  }
  if (snapshot.endurance.activeStint) {
    registerStint(snapshot.endurance.activeStint, true);
  }

  // Fallback resiliente caso existam voltas associadas a um stint ainda não hidratado no Realtime
  for (const lap of snapshot.laps) {
    if (!stintMap.has(lap.stintNumber)) {
      stintMap.set(lap.stintNumber, {
        stintNumber: lap.stintNumber,
        driverId: lap.driverId,
        driverName: lap.driverName,
        isActive: false,
      });
    }
  }

  const orderedStints = [...stintMap.values()].sort((a, b) => a.stintNumber - b.stintNumber);

  return orderedStints.map((stintInfo) => {
    const stintLaps: SessionLapRecord[] = snapshot.laps.filter(
      (lap) => lap.stintNumber === stintInfo.stintNumber,
    );
    const validLaps = stintLaps.filter((lap) => lap.isValidForPace);
    const validTimes = validLaps.map((lap) => lap.lapTimeMs);

    const bestLapMs = validTimes.length > 0 ? Math.min(...validTimes) : null;

    const s1Times = validLaps
      .map((l) => l.sector1Ms)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const s2Times = validLaps
      .map((l) => l.sector2Ms)
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const bestSector1Ms = s1Times.length > 0 ? Math.min(...s1Times) : null;
    const bestSector2Ms = s2Times.length > 0 ? Math.min(...s2Times) : null;

    const meanLapTimeMs = validTimes.length > 0 ? meanOf(validTimes) : null;
    const consistencyStdDevMs =
      meanLapTimeMs !== null ? sampleStdDev(validTimes, meanLapTimeMs) : null;

    let firstThreeMeanMs: number | null = null;
    let lastThreeMeanMs: number | null = null;
    let degradationMs: number | null = null;

    if (validTimes.length >= 3) {
      firstThreeMeanMs = meanOf(validTimes.slice(0, 3));
      lastThreeMeanMs = meanOf(validTimes.slice(-3));
      degradationMs = lastThreeMeanMs - firstThreeMeanMs;
    }

    return {
      stintNumber: stintInfo.stintNumber,
      driverId: stintInfo.driverId,
      driverName: stintInfo.driverName,
      isActive: stintInfo.isActive,
      totalLapCount: stintLaps.length,
      validLapCount: validLaps.length,
      bestLapMs,
      bestSector1Ms,
      bestSector2Ms,
      meanLapTimeMs,
      consistencyStdDevMs,
      firstThreeMeanMs,
      lastThreeMeanMs,
      degradationMs,
    };
  });
}
