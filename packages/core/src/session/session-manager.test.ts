import { describe, expect, it } from 'vitest';
import { RBC_TRACADO_1_CLOCKWISE } from '../fixtures/rbc-racing';
import { unprojectFromLocalMeters } from '../geometry';
import type { GeoPoint, GpsSample, TrackConfiguration } from '../types';
import { SessionManager } from './session-manager';

/**
 * Gera um par de amostras GPS cruzando exatamente o centro de um pórtico em `crossingMs`.
 */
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
    { ...before, timestampMs: crossingMs - 500 },
    { ...after, timestampMs: crossingMs + 500 },
  ];
}

/**
 * Helper para simular uma volta completa (cruzamento de S1 e depois chegada) a partir do
 * timestamp de início da volta.
 */
function feedLap(
  manager: SessionManager,
  config: TrackConfiguration,
  lapStartMs: number,
  s1Ms: number,
  s2Ms: number,
): number {
  const splitMs = lapStartMs + s1Ms;
  const finishMs = splitMs + s2Ms;

  const [s1Before, s1After] = crossingPair(
    config.sector1Split.center,
    config.sector1Split.validDirection,
    splitMs,
  );
  manager.processSample(s1Before);
  manager.processSample(s1After);

  const [sfBefore, sfAfter] = crossingPair(
    config.finishLine.center,
    config.finishLine.validDirection,
    finishMs,
  );
  manager.processSample(sfBefore);
  manager.processSample(sfAfter);

  return finishMs;
}

describe('SessionManager — modos PRACTICE_SPRINT e ENDURANCE', () => {
  const track = RBC_TRACADO_1_CLOCKWISE;
  const driverA = { id: 'drv-1', name: 'Samuel', code: 'SAM' };
  const driverB = { id: 'drv-2', name: 'Lucas', code: 'LUC' };

  it('opera em modo PRACTICE_SPRINT registrando voltas rápidas, S1/S2 e volta teórica ideal', () => {
    const manager = new SessionManager({
      sessionId: 'sprint-001',
      mode: 'PRACTICE_SPRINT',
      track,
      initialDriver: driverA,
    });

    manager.start(0);
    const [startA, startB] = crossingPair(
      track.finishLine.center,
      track.finishLine.validDirection,
      10_000,
    );
    manager.processSample(startA);
    manager.processSample(startB);

    let t = 10_000;
    t = feedLap(manager, track, t, 22_000, 26_000); // 48.000 s
    t = feedLap(manager, track, t, 21_500, 26_200); // 47.700 s (melhor S1)
    t = feedLap(manager, track, t, 21_900, 25_600); // 47.500 s (melhor S2 e melhor volta)

    const snapshot = manager.getSnapshot(t + 1_000);

    expect(snapshot.mode).toBe('PRACTICE_SPRINT');
    expect(snapshot.status).toBe('RUNNING');
    expect(snapshot.laps).toHaveLength(3);
    expect(snapshot.cleanLaps).toHaveLength(3);
    expect(snapshot.timing.bestSector1Ms).toBeCloseTo(21_500, 1);
    expect(snapshot.timing.bestSector2Ms).toBeCloseTo(25_600, 1);
    expect(snapshot.timing.theoreticalBestLapMs).toBeCloseTo(47_100, 1);
    expect(snapshot.pace!.meanLapTimeMs).toBeCloseTo((48_000 + 47_700 + 47_500) / 3, 1);
  });

  it('gerencia transição de stint em ENDURANCE, marca inLap/outLap e exclui voltas de box do pace limpo', () => {
    const manager = new SessionManager({
      sessionId: 'endurance-rbc-2h',
      pairingCode: 'RBC-4829',
      teamName: 'KartLink Team',
      mode: 'ENDURANCE',
      track,
      initialDriver: driverA,
      endurance: {
        totalRaceDurationMs: 60 * 60 * 1_000, // 60 min
        targetStintDurationMs: 200_000, // alvo curto sintético de 200 s para testar contagem regressiva
        pitWindowLeadTimeMs: 60_000, // janela abre quando faltar <= 60 s
      },
      paceOptions: {
        windowSize: 10,
        maxOutlierRatioToMedian: null, // desliga filtro estatístico para provar que a exclusão veio das flags inLap/outLap!
      },
    });

    manager.start(10_000);

    // Largada em t = 15_000 ms
    const [startA, startB] = crossingPair(
      track.finishLine.center,
      track.finishLine.validDirection,
      15_000,
    );
    manager.processSample(startA);
    manager.processSample(startB);

    let t = 15_000;
    // Stint 1 — Piloto A: 2 voltas limpas (48.000 s e 48.200 s)
    t = feedLap(manager, track, t, 23_000, 25_000); // Volta 1: 48.000 s (t = 63_000)
    t = feedLap(manager, track, t, 23_100, 25_100); // Volta 2: 48.200 s (t = 111_200)

    // Verifica contagem regressiva antes da janela abrir (elapsed = 101.2 s -> falta 98.8 s > 60 s)
    const beforeWindow = manager.getSnapshot(t);
    expect(beforeWindow.endurance.activeStint!.stintNumber).toBe(1);
    expect(beforeWindow.endurance.activeStint!.lapCount).toBe(2);
    expect(beforeWindow.endurance.currentStintElapsedMs).toBe(101_200);
    expect(beforeWindow.endurance.currentStintRemainingToTargetMs).toBe(98_800);
    expect(beforeWindow.endurance.isPitWindowOpen).toBe(false);

    // Em t = 160_000 ms (elapsed = 150 s -> falta 50 s <= 60 s), janela de box abre!
    const windowOpen = manager.getSnapshot(160_000);
    expect(windowOpen.endurance.isPitWindowOpen).toBe(true);

    // Piloto A entra no box durante a Volta 3 (em t = 162_000 ms) e cruza a linha de chegada no pit lane (volta lenta de 65 s)
    const enterResult = manager.enterPit(162_000);
    expect(enterResult.snapshot.status).toBe('IN_PIT');

    // Fecha a Volta 3 (in-lap de 65.000 ms: S1 = 23.500 + S2 = 41.500 -> t = 176_200)
    t = feedLap(manager, track, t, 23_500, 41_500);

    // Piloto B assume o kart e sai do box em t = 192_000 ms (duração de pit = 30.000 ms)
    const exitResult = manager.exitPit({
      nextDriver: driverB,
      timestampMs: 192_000,
    });

    expect(exitResult.snapshot.status).toBe('RUNNING');
    expect(exitResult.snapshot.endurance.completedStints).toHaveLength(1);
    expect(exitResult.snapshot.endurance.activeStint!.stintNumber).toBe(2);
    expect(exitResult.snapshot.endurance.activeStint!.driver.id).toBe(driverB.id);
    // Cronômetro do novo stint foi resetado para 0 sem perder as 3 voltas acumuladas da equipe!
    expect(exitResult.snapshot.endurance.currentStintElapsedMs).toBe(0);
    expect(exitResult.snapshot.laps).toHaveLength(3);
    expect(exitResult.snapshot.endurance.pitStops).toHaveLength(1);
    expect(exitResult.snapshot.endurance.pitStops[0]!.durationMs).toBe(30_000);

    // Stint 2 — Piloto B:
    // Volta 4: out-lap lenta saindo do box (56.000 ms)
    t = feedLap(manager, track, t, 30_000, 26_000);
    // Voltas 5 e 6: voltas limpas rápidas (47.800 s e 47.600 s)
    t = feedLap(manager, track, t, 22_800, 25_000);
    t = feedLap(manager, track, t, 22_700, 24_900);

    const finalSnapshot = manager.getSnapshot(t);

    // Histórico completo preserva todas as 6 voltas da equipe
    expect(finalSnapshot.laps).toHaveLength(6);

    const lap3InLap = finalSnapshot.laps[2]!;
    const lap4OutLap = finalSnapshot.laps[3]!;
    const lap5Clean = finalSnapshot.laps[4]!;

    expect(lap3InLap.isInLap).toBe(true);
    expect(lap3InLap.isOutLap).toBe(false);
    expect(lap3InLap.isPitLap).toBe(true);
    expect(lap3InLap.isValidForPace).toBe(false);
    expect(lap3InLap.stintNumber).toBe(1);
    expect(lap3InLap.driverName).toBe('Samuel');

    expect(lap4OutLap.isInLap).toBe(false);
    expect(lap4OutLap.isOutLap).toBe(true);
    expect(lap4OutLap.isPitLap).toBe(true);
    expect(lap4OutLap.isValidForPace).toBe(false);
    expect(lap4OutLap.stintNumber).toBe(2);
    expect(lap4OutLap.driverName).toBe('Lucas');

    expect(lap5Clean.isPitLap).toBe(false);
    expect(lap5Clean.isValidForPace).toBe(true);
    expect(lap5Clean.stintNumber).toBe(2);

    // Apenas as 4 voltas limpas entram no cálculo de pace: [48.000, 48.200, 47.800, 47.600] -> média exata 47.900 ms
    expect(finalSnapshot.cleanLaps).toHaveLength(4);
    expect(finalSnapshot.pace).not.toBeNull();
    expect(finalSnapshot.pace!.sampleCount).toBe(4);
    expect(finalSnapshot.pace!.meanLapTimeMs).toBeCloseTo(47_900, 1);

    // Histórico de pit stop rastreia exatamente inLapNumber = 3 e outLapNumber = 4
    expect(finalSnapshot.endurance.pitStops[0]!.inLapNumber).toBe(3);
    expect(finalSnapshot.endurance.pitStops[0]!.outLapNumber).toBe(4);
    expect(finalSnapshot.endurance.enduranceProjection).not.toBeNull();
  });

  it('atribui corretamente inLap ao stint anterior mesmo quando enterPit e exitPit ocorrem antes da linha de chegada', () => {
    const manager = new SessionManager({
      sessionId: 'endurance-pit-before-sf',
      mode: 'ENDURANCE',
      track,
      initialDriver: driverA,
    });

    manager.start(0);
    const [startA, startB] = crossingPair(
      track.finishLine.center,
      track.finishLine.validDirection,
      10_000,
    );
    manager.processSample(startA);
    manager.processSample(startB);

    let t = 10_000;
    t = feedLap(manager, track, t, 23_000, 25_000); // Volta 1 limpa (48 s)

    // Box inteiro antes de cruzar a linha de chegada da Volta 2
    manager.enterPit(t + 25_000);
    manager.exitPit({ nextDriver: driverB, timestampMs: t + 50_000 });

    t = feedLap(manager, track, t, 24_000, 50_000); // Volta 2: in-lap (74 s -> atribuída ao Stint 1)
    t = feedLap(manager, track, t, 28_000, 26_000); // Volta 3: out-lap (54 s -> atribuída ao Stint 2)
    t = feedLap(manager, track, t, 22_900, 25_100); // Volta 4: limpa (48 s -> Stint 2)

    const snap = manager.finish(t + 1_000).snapshot;

    expect(snap.status).toBe('FINISHED');
    expect(snap.laps[1]!.isInLap).toBe(true);
    expect(snap.laps[1]!.stintNumber).toBe(1);
    expect(snap.laps[2]!.isOutLap).toBe(true);
    expect(snap.laps[2]!.stintNumber).toBe(2);
    expect(snap.cleanLaps.map((l) => l.lapNumber)).toEqual([1, 4]);
    expect(snap.pace!.meanLapTimeMs).toBeCloseTo(48_000, 1);
  });
});
