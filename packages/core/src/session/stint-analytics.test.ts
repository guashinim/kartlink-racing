import { describe, expect, it } from 'vitest';
import { RBC_TRACADO_1_CLOCKWISE } from '../fixtures/rbc-racing';
import { unprojectFromLocalMeters } from '../geometry';
import type { GeoPoint, GpsSample, TrackConfiguration } from '../types';
import { SessionManager } from './session-manager';
import { computeStintComparisons } from './stint-analytics';

function crossingPair(
  center: GeoPoint,
  validDirection: { x: number; y: number },
  crossingMs: number,
): [GpsSample, GpsSample] {
  const before = unprojectFromLocalMeters(
    { x: -10 * validDirection.x, y: -10 * validDirection.y },
    center,
  );
  const after = unprojectFromLocalMeters(
    { x: 10 * validDirection.x, y: 10 * validDirection.y },
    center,
  );
  return [
    { ...before, timestampMs: crossingMs - 500, accuracyMeters: 1.5, speedMps: 20 },
    { ...after, timestampMs: crossingMs + 500, accuracyMeters: 1.5, speedMps: 20 },
  ];
}

function feedLap(
  manager: SessionManager,
  config: TrackConfiguration,
  lapStartMs: number,
  s1Ms: number,
  s2Ms: number,
): number {
  const splitMs = lapStartMs + s1Ms;
  const finishMs = splitMs + s2Ms;

  const [s1A, s1B] = crossingPair(config.sector1Split.center, config.sector1Split.validDirection, splitMs);
  manager.processSample(s1A);
  manager.processSample(s1B);

  const [sfA, sfB] = crossingPair(config.finishLine.center, config.finishLine.validDirection, finishMs);
  manager.processSample(sfA);
  manager.processSample(sfB);

  return finishMs;
}

describe('stint-analytics — comparativo de stints, consistência e degradação', () => {
  it('calcula métricas por stint excluindo inLap/outLap e medindo degradação (3 últimas vs 3 primeiras)', () => {
    const track = RBC_TRACADO_1_CLOCKWISE;
    const manager = new SessionManager({
      sessionId: 'endurance-compare',
      mode: 'ENDURANCE',
      track,
      initialDriver: { id: 'drv-1', name: 'Samuel' },
    });

    manager.start(0);
    let t = 10_000;
    const [sA, sB] = crossingPair(track.finishLine.center, track.finishLine.validDirection, t);
    manager.processSample(sA);
    manager.processSample(sB);

    // Stint 1 (Samuel): 4 voltas válidas degradando (+300 ms entre média das 3 últimas e 3 primeiras)
    // Voltas: 48.0, 48.3, 48.6, 48.9 -> primeiras 3 média = 48.300; últimas 3 média = 48.600; degradação = +300 ms
    t = feedLap(manager, track, t, 22_500, 25_500); // 48.000
    t = feedLap(manager, track, t, 22_600, 25_700); // 48.300
    t = feedLap(manager, track, t, 22_800, 25_800); // 48.600
    t = feedLap(manager, track, t, 23_000, 25_900); // 48.900

    // Pit stop: inLap (65 s) + troca + outLap (55 s) -> NENHUMA deve entrar nas métricas!
    manager.enterPit(t + 40_000);
    t = feedLap(manager, track, t, 23_000, 42_000); // inLap 65.000
    manager.exitPit({ nextDriver: { id: 'drv-2', name: 'Lucas' }, timestampMs: t + 15_000 });
    t = feedLap(manager, track, t, 29_000, 26_000); // outLap 55.000

    // Stint 2 (Lucas): 4 voltas válidas melhorando (-200 ms entre média das 3 últimas e 3 primeiras)
    // Voltas: 48.2, 48.0, 47.8, 47.6 -> primeiras 3 média = 48.000; últimas 3 média = 47.800; degradação = -200 ms
    t = feedLap(manager, track, t, 22_700, 25_500); // 48.200
    t = feedLap(manager, track, t, 22_500, 25_500); // 48.000
    t = feedLap(manager, track, t, 22_400, 25_400); // 47.800
    t = feedLap(manager, track, t, 22_200, 25_400); // 47.600

    const comparisons = computeStintComparisons(manager.getSnapshot(t));
    expect(comparisons).toHaveLength(2);

    const [stint1, stint2] = comparisons;

    // Stint 1 — Samuel (degradando)
    expect(stint1!.driverName).toBe('Samuel');
    expect(stint1!.isActive).toBe(false);
    expect(stint1!.totalLapCount).toBe(5); // 4 válidas + 1 inLap
    expect(stint1!.validLapCount).toBe(4);
    expect(stint1!.bestLapMs).toBeCloseTo(48_000, 1);
    expect(stint1!.bestSector1Ms).toBeCloseTo(22_500, 1);
    expect(stint1!.bestSector2Ms).toBeCloseTo(25_500, 1);
    expect(stint1!.meanLapTimeMs).toBeCloseTo(48_450, 1);
    expect(stint1!.consistencyStdDevMs).toBeGreaterThan(0);
    expect(stint1!.degradationMs).toBeCloseTo(300, 1);

    // Stint 2 — Lucas (evoluindo)
    expect(stint2!.driverName).toBe('Lucas');
    expect(stint2!.isActive).toBe(true);
    expect(stint2!.totalLapCount).toBe(5); // 1 outLap + 4 válidas
    expect(stint2!.validLapCount).toBe(4);
    expect(stint2!.bestLapMs).toBeCloseTo(47_600, 1);
    expect(stint2!.bestSector1Ms).toBeCloseTo(22_200, 1);
    expect(stint2!.bestSector2Ms).toBeCloseTo(25_400, 1);
    expect(stint2!.meanLapTimeMs).toBeCloseTo(47_900, 1);
    expect(stint2!.degradationMs).toBeCloseTo(-200, 1);
  });
});
