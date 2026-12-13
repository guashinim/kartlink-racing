import { describe, expect, it } from 'vitest';
import { RBC_TRACADO_1 } from '../fixtures/rbc-racing';
import { dot2D, unprojectFromLocalMeters } from '../geometry';
import { SessionManager } from '../session/session-manager';
import { TimingEngine } from '../timingEngine';
import { resolveTrackSessionConfig } from '../track-config';
import type { GeoPoint, GpsSample, TrackConfiguration } from '../types';

function crossingPair(
  center: GeoPoint,
  validDirection: { x: number; y: number },
  crossingMs: number,
  speedMps = 20,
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
    { ...before, timestampMs: crossingMs - 500, accuracyMeters: 1.5, speedMps },
    { ...after, timestampMs: crossingMs + 500, accuracyMeters: 1.5, speedMps },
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

describe('track-edge-cases — cenários extremos reais de pista no @kartlink/core', () => {
  it('1. Pit Lane Bypass: entrar no box antes ou depois da linha sem cruzar FINISH_LINE registra inLap sem falsa volta nem corromper S1/S2', () => {
    const config = resolveTrackSessionConfig(RBC_TRACADO_1, 'CLOCKWISE');
    const driverA = { id: 'drv-1', name: 'Samuel' };
    const driverB = { id: 'drv-2', name: 'Lucas' };

    // --- Cenário A: Entrada no box ANTES da linha de chegada, contornando FINISH_LINE pelo pit lane lateral (+28 m) ---
    const managerBefore = new SessionManager({
      sessionId: 'pit-bypass-before',
      mode: 'ENDURANCE',
      track: config,
      initialDriver: driverA,
    });

    managerBefore.start(0);
    let t = 10_000;
    const [startA, startB] = crossingPair(
      config.finishLine.center,
      config.finishLine.validDirection,
      t,
    );
    managerBefore.processSample(startA);
    managerBefore.processSample(startB);

    // Volta 1 limpa: S1 = 22.500 s, S2 = 25.500 s (48.000 s)
    t = feedLap(managerBefore, config, t, 22_500, 25_500);

    // Volta 2: cruza S1 normalmente (22.400 s -> novo melhor S1!), depois entra no pit lane lateral 28 m fora da linha
    const [s1A, s1B] = crossingPair(
      config.sector1Split.center,
      config.sector1Split.validDirection,
      t + 22_400,
    );
    managerBefore.processSample(s1A);
    managerBefore.processSample(s1B);

    managerBefore.enterPit(t + 42_000);
    // Passa pelo pit lane paralelo à reta principal (+28 m a Leste -> fora da largura de 16 m + 3 m tolerância do pórtico)
    const pitLaneBefore = unprojectFromLocalMeters({ x: 28, y: -10 }, config.finishLine.center);
    const pitLaneAfter = unprojectFromLocalMeters({ x: 28, y: 10 }, config.finishLine.center);
    managerBefore.processSample({ ...pitLaneBefore, timestampMs: t + 45_000, accuracyMeters: 1.5, speedMps: 6 });
    managerBefore.processSample({ ...pitLaneAfter, timestampMs: t + 48_000, accuracyMeters: 1.5, speedMps: 6 });

    const inPitSnap = managerBefore.getSnapshot(t + 50_000);
    // NÃO deve ter gerado falsa volta completa durante o bypass pelo pit lane
    expect(inPitSnap.laps).toHaveLength(1);
    expect(inPitSnap.status).toBe('IN_PIT');
    expect(inPitSnap.timing.bestSector1Ms).toBeCloseTo(22_400, 1);
    expect(inPitSnap.timing.bestSector2Ms).toBeCloseTo(25_500, 1);

    // Sai do box com Piloto B e completa a volta na pista cruzando FINISH_LINE
    managerBefore.exitPit({ nextDriver: driverB, timestampMs: t + 65_000 });
    const [rejoinA, rejoinB] = crossingPair(
      config.finishLine.center,
      config.finishLine.validDirection,
      t + 92_000,
    );
    managerBefore.processSample(rejoinA);
    managerBefore.processSample(rejoinB);

    const afterBypassBefore = managerBefore.getSnapshot(t + 93_000);
    expect(afterBypassBefore.laps).toHaveLength(2);
    expect(afterBypassBefore.laps[1]!.isInLap).toBe(true);
    expect(afterBypassBefore.laps[1]!.isPitLap).toBe(true);
    expect(afterBypassBefore.laps[1]!.isValidForPace).toBe(false);
    // S1 e S2 recordes da sessão continuam íntegros (não corrompidos pela parada no box)
    expect(afterBypassBefore.timing.bestSector1Ms).toBeCloseTo(22_400, 1);
    expect(afterBypassBefore.timing.bestSector2Ms).toBeCloseTo(25_500, 1);

    // --- Cenário B: Entrada no box LOGO APÓS a linha de chegada sem cruzar FINISH_LINE novamente ---
    const managerAfter = new SessionManager({
      sessionId: 'pit-bypass-after',
      mode: 'ENDURANCE',
      track: config,
      initialDriver: driverA,
    });
    managerAfter.start(0);
    let t2 = 10_000;
    const [sA2, sB2] = crossingPair(config.finishLine.center, config.finishLine.validDirection, t2);
    managerAfter.processSample(sA2);
    managerAfter.processSample(sB2);
    t2 = feedLap(managerAfter, config, t2, 22_500, 25_500); // Volta 1 limpa

    // 4 s após passar a linha de chegada, entra no box (sem cruzar FINISH_LINE)
    managerAfter.enterPit(t2 + 4_000);
    expect(managerAfter.getSnapshot(t2 + 15_000).laps).toHaveLength(1);

    // Sai do box, contorna a pista cruzando S1 e FINISH_LINE -> registrada como inLap sem corromper best S1/S2
    managerAfter.exitPit({ nextDriver: driverB, timestampMs: t2 + 34_000 });
    t2 = feedLap(managerAfter, config, t2, 56_000, 26_000);

    const afterBypassAfter = managerAfter.getSnapshot(t2 + 1_000);
    expect(afterBypassAfter.laps).toHaveLength(2);
    expect(afterBypassAfter.laps[1]!.isInLap).toBe(true);
    expect(afterBypassAfter.laps[1]!.isValidForPace).toBe(false);
    expect(afterBypassAfter.timing.bestSector1Ms).toBeCloseTo(22_500, 1);
    expect(afterBypassAfter.timing.bestSector2Ms).toBeCloseTo(25_500, 1);
  });

  it('2. Inversão Dinâmica de Sentido: alternar a mesma TrackVariant de CLOCKWISE para COUNTER_CLOCKWISE inverte validDirection e S1->S2 sem resquícios', () => {
    // Sessão 1: CLOCKWISE
    const cwConfig = resolveTrackSessionConfig(RBC_TRACADO_1, 'CLOCKWISE');
    const session1 = new SessionManager({
      sessionId: 'sess-cw',
      mode: 'PRACTICE_SPRINT',
      track: cwConfig,
      initialDriver: { id: 'drv-1', name: 'Samuel' },
    });
    session1.start(0);
    let t1 = 10_000;
    const [cwStartA, cwStartB] = crossingPair(
      cwConfig.finishLine.center,
      cwConfig.finishLine.validDirection,
      t1,
    );
    session1.processSample(cwStartA);
    session1.processSample(cwStartB);
    t1 = feedLap(session1, cwConfig, t1, 21_000, 27_000); // S1 = 21 s, S2 = 27 s
    expect(session1.getSnapshot(t1).laps).toHaveLength(1);
    expect(session1.getSnapshot(t1).timing.bestSector1Ms).toBeCloseTo(21_000, 1);

    // Sessão 2: EXATA MESMA TrackVariant invertida para COUNTER_CLOCKWISE
    const ccwConfig = resolveTrackSessionConfig(RBC_TRACADO_1, 'COUNTER_CLOCKWISE');
    expect(
      dot2D(cwConfig.finishLine.validDirection, ccwConfig.finishLine.validDirection),
    ).toBeCloseTo(-1, 6);
    expect(
      dot2D(cwConfig.sector1Split.validDirection, ccwConfig.sector1Split.validDirection),
    ).toBeCloseTo(-1, 6);

    const session2 = new SessionManager({
      sessionId: 'sess-ccw',
      mode: 'PRACTICE_SPRINT',
      track: ccwConfig,
      initialDriver: { id: 'drv-1', name: 'Samuel' },
    });
    session2.start(0);

    // Estado inicial 100% limpo sem nenhum resquício da Sessão 1
    const cleanInitial = session2.getSnapshot(0);
    expect(cleanInitial.laps).toHaveLength(0);
    expect(cleanInitial.timing.bestLapMs).toBeNull();
    expect(cleanInitial.timing.bestSector1Ms).toBeNull();
    expect(cleanInitial.timing.bestSector2Ms).toBeNull();
    expect(cleanInitial.sessionDirection).toBe('COUNTER_CLOCKWISE');

    // Tentativa de cruzar no sentido antigo (CLOCKWISE) é rejeitada
    const [wrongA, wrongB] = crossingPair(
      cwConfig.finishLine.center,
      cwConfig.finishLine.validDirection,
      5_000,
    );
    session2.processSample(wrongA);
    session2.processSample(wrongB);
    expect(session2.getSnapshot(6_000).timing.phase).toBe('WAITING_START');

    // Cruzamento válido em COUNTER_CLOCKWISE registra S1 (27 s) -> S2 (21 s) na ordem invertida
    let t2 = 10_000;
    const [ccwStartA, ccwStartB] = crossingPair(
      ccwConfig.finishLine.center,
      ccwConfig.finishLine.validDirection,
      t2,
    );
    session2.processSample(ccwStartA);
    session2.processSample(ccwStartB);
    t2 = feedLap(session2, ccwConfig, t2, 27_000, 21_000);

    const snap2 = session2.getSnapshot(t2);
    expect(snap2.laps).toHaveLength(1);
    expect(snap2.laps[0]!.sector1Ms).toBeCloseTo(27_000, 1);
    expect(snap2.laps[0]!.sector2Ms).toBeCloseTo(21_000, 1);
    expect(snap2.timing.bestSector1Ms).toBeCloseTo(27_000, 1);
    expect(snap2.timing.bestSector2Ms).toBeCloseTo(21_000, 1);
  });

  it('3. Jitter de GPS Parado: 20 amostras consecutivas parado no grid/box (< 2 km/h e ruído ±3 m ao redor da linha) não disparam cruzamentos falsos', () => {
    const config = resolveTrackSessionConfig(RBC_TRACADO_1, 'CLOCKWISE');
    const engine = new TimingEngine(config);

    // Sequência determinística simulando ruído ±3 m cruzando repetidamente y = 0 enquanto parado (< 2 km/h)
    const jitterOffsetsMeters: ReadonlyArray<{ x: number; y: number; speedKmh: number }> = [
      { x: -0.8, y: -2.4, speedKmh: 0.2 },
      { x: 0.5, y: 2.1, speedKmh: 0.8 },
      { x: -1.2, y: -2.9, speedKmh: 0.4 },
      { x: 1.4, y: 2.7, speedKmh: 1.5 },
      { x: -0.3, y: -1.8, speedKmh: 0.0 },
      { x: 0.9, y: 2.3, speedKmh: 1.1 },
      { x: -1.5, y: -2.6, speedKmh: 0.6 },
      { x: 1.1, y: 1.9, speedKmh: 1.8 },
      { x: -0.4, y: -2.2, speedKmh: 0.3 },
      { x: 0.7, y: 2.8, speedKmh: 0.9 },
      { x: -1.1, y: -1.5, speedKmh: 0.1 },
      { x: 1.3, y: 2.5, speedKmh: 1.7 },
      { x: -0.6, y: -2.7, speedKmh: 0.5 },
      { x: 0.4, y: 1.6, speedKmh: 1.2 },
      { x: -1.0, y: -2.1, speedKmh: 0.4 },
      { x: 0.8, y: 2.9, speedKmh: 1.9 },
      { x: -0.9, y: -2.5, speedKmh: 0.2 },
      { x: 1.2, y: 2.2, speedKmh: 1.4 },
      { x: -0.5, y: -1.9, speedKmh: 0.3 },
      { x: 0.6, y: 2.4, speedKmh: 1.0 },
    ];

    expect(jitterOffsetsMeters).toHaveLength(20);

    const allEvents = [];
    for (let i = 0; i < jitterOffsetsMeters.length; i++) {
      const item = jitterOffsetsMeters[i]!;
      const coord = unprojectFromLocalMeters(
        { x: item.x, y: item.y },
        config.finishLine.center,
      );
      const step = engine.processSample({
        lat: coord.lat,
        lon: coord.lon,
        timestampMs: 1_000 + i * 1_000,
        accuracyMeters: 2.8,
        speedMps: item.speedKmh / 3.6, // sempre < 2 km/h
      });
      allEvents.push(...step.events);
    }

    const snap = engine.getSnapshot();
    expect(allEvents).toHaveLength(0);
    expect(snap.phase).toBe('WAITING_START');
    expect(snap.currentLapNumber).toBe(0);
    expect(snap.completedLaps).toHaveLength(0);
  });
});
