import { describe, expect, it } from 'vitest';
import { estimatePace, projectEndurance } from './paceEstimator';
import type { LapRecord } from './types';

function makeLapRecord(lapNumber: number, lapTimeMs: number): LapRecord {
  return {
    lapNumber,
    startTimestampMs: (lapNumber - 1) * lapTimeMs,
    endTimestampMs: lapNumber * lapTimeMs,
    lapTimeMs,
    sector1Ms: lapTimeMs * 0.45,
    sector2Ms: lapTimeMs * 0.55,
    deltaToPreviousBestMs: null,
    isCompleteSectors: true,
    isSessionBest: false,
  };
}

describe('paceEstimator — estatística de ritmo e projeção de endurance', () => {
  it('calcula regressão linear exata para tendência de melhora de pace', () => {
    // Evolução linear perfeita de -500 ms por volta
    const laps = [50_000, 49_500, 49_000, 48_500, 48_000];
    const pace = estimatePace(laps, { windowSize: 5 });

    expect(pace).not.toBeNull();
    expect(pace!.sampleCount).toBe(5);
    expect(pace!.filteredOutlierCount).toBe(0);
    expect(pace!.meanLapTimeMs).toBeCloseTo(49_000, 6);
    expect(pace!.medianLapTimeMs).toBeCloseTo(49_000, 6);
    // Desvio padrão amostral de [-1000, -500, 0, +500, +1000]: sqrt(2_500_000 / 4) = 790.5694...
    expect(pace!.stdDevMs).toBeCloseTo(Math.sqrt(2_500_000 / 4), 4);
    expect(pace!.slopeMsPerLap).toBeCloseTo(-500, 6);
    expect(pace!.interceptMs).toBeCloseTo(50_000, 6);
    expect(pace!.rSquared).toBeCloseTo(1, 6);
    expect(pace!.trend).toBe('improving');
    expect(pace!.nextLapPredictionMs).toBeCloseTo(47_500, 6);
  });

  it('detecta degradação de ritmo (desgaste de pneus ou fadiga)', () => {
    const laps = [48_000, 48_300, 48_600, 48_900, 49_200].map((t, idx) =>
      makeLapRecord(idx + 1, t),
    );
    const pace = estimatePace(laps, { windowSize: 5 });

    expect(pace).not.toBeNull();
    expect(pace!.slopeMsPerLap).toBeCloseTo(300, 6);
    expect(pace!.rSquared).toBeCloseTo(1, 6);
    expect(pace!.trend).toBe('degrading');
    expect(pace!.nextLapPredictionMs).toBeCloseTo(49_500, 6);
  });

  it('trata voltas idênticas (variância nula) sem gerar NaN em R²', () => {
    const pace = estimatePace([48_500, 48_500, 48_500, 48_500]);

    expect(pace).not.toBeNull();
    expect(pace!.meanLapTimeMs).toBe(48_500);
    expect(pace!.stdDevMs).toBe(0);
    expect(pace!.slopeMsPerLap).toBe(0);
    expect(pace!.rSquared).toBeNull();
    expect(pace!.trend).toBe('stable');
    expect(pace!.nextLapPredictionMs).toBe(48_500);
  });

  it('filtra outliers (ex.: volta de pit-stop) e respeita a janela móvel das últimas N voltas', () => {
    // 6 voltas normais + 1 volta de pit-stop de 82.000 ms no meio
    const laps = [50_000, 49_500, 82_000, 48_600, 48_400, 48_200, 48_000];
    const pace = estimatePace(laps, {
      windowSize: 4,
      maxOutlierRatioToMedian: 1.15,
    });

    expect(pace).not.toBeNull();
    expect(pace!.filteredOutlierCount).toBe(1);
    expect(pace!.sampleCount).toBe(4);
    // Últimas 4 voltas válidas: [48_600, 48_400, 48_200, 48_000] -> média = 48_300, inclinação = -200 ms/volta
    expect(pace!.meanLapTimeMs).toBeCloseTo(48_300, 6);
    expect(pace!.slopeMsPerLap).toBeCloseTo(-200, 6);
    expect(pace!.trend).toBe('improving');
  });

  it('lida com lista vazia e amostra única de forma segura', () => {
    expect(estimatePace([])).toBeNull();

    const single = estimatePace([47_800]);
    expect(single).not.toBeNull();
    expect(single!.sampleCount).toBe(1);
    expect(single!.meanLapTimeMs).toBe(47_800);
    expect(single!.stdDevMs).toBe(0);
    expect(single!.rSquared).toBeNull();
    expect(single!.trend).toBe('insufficient_data');
    expect(single!.nextLapPredictionMs).toBe(47_800);
  });

  it('projeta voltas restantes e propagação de incerteza para corridas de endurance', () => {
    // Stint estável com média de 48.000 ms (48 s/volta) e desvio padrão conhecido
    const stablePace = estimatePace([47_800, 48_200, 47_900, 48_100, 48_000], {
      windowSize: 5,
    })!;

    // 20 minutos restantes = 1_200_000 ms -> exatamente 25 voltas a 48 s/volta
    const projection = projectEndurance(stablePace, {
      remainingDurationMs: 1_200_000,
      targetLaps: 25,
    });

    expect(projection.exactLapsAtMeanPace).toBeCloseTo(25, 6);
    expect(projection.projectedCompleteLapsMean).toBe(25);
    expect(projection.residualTimeAfterCompleteLapsMs).toBeCloseTo(0, 4);
    expect(projection.projectedDurationForTargetLapsMs).toBeCloseTo(1_200_000, 4);
    // Incerteza propagada para k = 25 voltas: sigma_total = stdDevMs * sqrt(25) = 5 * stdDevMs
    expect(projection.durationUncertaintyStdDevMs).toBeCloseTo(stablePace.stdDevMs * 5, 4);
  });

  it('reflete degradação vs melhora de ritmo na projeção com tendência (com banda de segurança)', () => {
    const degradingPace = estimatePace([48_000, 48_400, 48_800, 49_200, 49_600])!;
    const improvingPace = estimatePace([49_600, 49_200, 48_800, 48_400, 48_000])!;

    const remainingDurationMs = 10 * 60 * 1_000; // 10 minutos

    const degradingProj = projectEndurance(degradingPace, { remainingDurationMs });
    const improvingProj = projectEndurance(improvingPace, { remainingDurationMs });

    // Ambos têm a mesma média (48.800 ms), mas o piloto degradando completa menos voltas que o acelerando
    expect(degradingProj.projectedCompleteLapsMean).toBe(improvingProj.projectedCompleteLapsMean);
    expect(degradingProj.projectedCompleteLapsWithTrend).toBeLessThan(
      improvingProj.projectedCompleteLapsWithTrend,
    );
  });
});
