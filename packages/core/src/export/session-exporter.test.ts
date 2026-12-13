import { describe, expect, it } from 'vitest';
import { RBC_TRACADO_1_COUNTER_CLOCKWISE } from '../fixtures/rbc-racing';
import { unprojectFromLocalMeters } from '../geometry';
import { createPitMessage } from '../radio';
import { SessionManager } from '../session';
import type { GeoPoint, GpsSample, TrackConfiguration } from '../types';
import {
  SESSION_CSV_HEADERS,
  exportSessionToCsv,
  exportSessionToJson,
} from './session-exporter';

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
    { ...before, timestampMs: crossingMs - 500, accuracyMeters: 1.5 },
    { ...after, timestampMs: crossingMs + 500, accuracyMeters: 1.5 },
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

function buildSampleEnduranceSession() {
  const track = RBC_TRACADO_1_COUNTER_CLOCKWISE;
  const manager = new SessionManager({
    sessionId: 'sess-export-1',
    pairingCode: 'RBC-428',
    teamName: 'KartLink Racing',
    mode: 'ENDURANCE',
    track,
    initialDriver: { id: 'drv-1', name: 'Samuel' },
    endurance: {
      targetStintDurationMs: 20 * 60_000,
      totalRaceDurationMs: 60 * 60_000,
    },
  });

  const baseEpoch = Date.UTC(2026, 11, 13, 14, 0, 0);
  manager.start(baseEpoch);

  let t = baseEpoch + 10_000;
  const [sA, sB] = crossingPair(track.finishLine.center, track.finishLine.validDirection, t);
  manager.processSample(sA);
  manager.processSample(sB);

  // Volta 1 limpa (48.000 s)
  t = feedLap(manager, track, t, 22_500, 25_500);
  // Volta 2 in-lap (62.000 s) + troca de piloto
  manager.enterPit(t + 40_000);
  t = feedLap(manager, track, t, 23_000, 39_000);
  manager.exitPit({
    nextDriver: { id: 'drv-2', name: 'Lucas' },
    timestampMs: t + 10_000,
  });
  // Volta 3 out-lap (55.000 s)
  t = feedLap(manager, track, t, 30_000, 25_000);
  // Volta 4 limpa rápida (47.200 s)
  t = feedLap(manager, track, t, 22_150, 25_050);

  const msg = createPitMessage({
    id: 'msg-export-1',
    sessionId: 'sess-export-1',
    preset: 'BOX_THIS_LAP',
    priority: 'URGENT',
    senderName: 'Pit Wall',
    createdAtMs: baseEpoch + 60_000,
  });

  return {
    track,
    snapshot: manager.getSnapshot(t),
    messages: [msg],
    exportedAtMs: t + 5_000,
  };
}

describe('session-exporter — exportação CSV (Excel) e JSON estruturado', () => {
  it('exporta CSV com cabeçalho exato, separador configurável e tipos NORMAL/IN_LAP/OUT_LAP', () => {
    const { snapshot } = buildSampleEnduranceSession();

    const csv = exportSessionToCsv(snapshot, { delimiter: ';', includeBom: true });
    expect(csv.startsWith('\uFEFF')).toBe(true);

    const lines = csv.slice(1).split('\n');
    expect(lines).toHaveLength(5); // 1 header + 4 laps
    expect(lines[0]).toBe(SESSION_CSV_HEADERS.join(';'));

    // Volta 1 (NORMAL, VALIDA, delta = 48.000 - 47.200 = 0.800s)
    const row1 = lines[1]!.split(';');
    expect(row1[0]).toBe('1');
    expect(row1[1]).toBe('Samuel (S1)');
    expect(row1[2]).toBe('22.500');
    expect(row1[3]).toBe('25.500');
    expect(row1[4]).toBe('48.000');
    expect(row1[5]).toBe('0.800');
    expect(row1[6]).toBe('VALIDA');
    expect(row1[7]).toBe('NORMAL');
    expect(row1[8]).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    // Volta 2 (IN_LAP, INVALIDA para pace)
    const row2 = lines[2]!.split(';');
    expect(row2[6]).toBe('INVALIDA');
    expect(row2[7]).toBe('IN_LAP');

    // Volta 3 (OUT_LAP, INVALIDA para pace)
    const row3 = lines[3]!.split(';');
    expect(row3[1]).toBe('Lucas (S2)');
    expect(row3[6]).toBe('INVALIDA');
    expect(row3[7]).toBe('OUT_LAP');

    // Volta 4 (NORMAL, melhor volta -> delta 0.000)
    const row4 = lines[4]!.split(';');
    expect(row4[4]).toBe('47.200');
    expect(row4[5]).toBe('0.000');
    expect(row4[6]).toBe('VALIDA');
    expect(row4[7]).toBe('NORMAL');

    // Testa separador vírgula (Google Sheets / internacional)
    const commaCsv = exportSessionToCsv(snapshot, { delimiter: ',' });
    expect(commaCsv.split('\n')[0]).toBe(SESSION_CSV_HEADERS.join(','));
  });

  it('exporta JSON estruturado com metadados de pista, sentido, pace, stints e mensagens de 7s', () => {
    const { track, snapshot, messages, exportedAtMs } = buildSampleEnduranceSession();

    const jsonString = exportSessionToJson({
      snapshot,
      track,
      messages,
      exportedAtMs,
    });

    const parsed = JSON.parse(jsonString) as Record<string, any>;

    expect(parsed.schemaVersion).toBe('1.0.0');
    expect(parsed.track.id).toBe(track.id);
    expect(parsed.track.direction).toBe('COUNTER_CLOCKWISE');
    expect(parsed.session.pairingCode).toBe('RBC-428');
    expect(parsed.session.mode).toBe('ENDURANCE');
    expect(parsed.summary.totalLaps).toBe(4);
    expect(parsed.summary.cleanLaps).toBe(2);
    expect(parsed.summary.bestLapMs).toBeCloseTo(47_200, 1);
    // Melhor S1 (22.150 s na V4) + Melhor S2 (25.000 s na V3) = 47.150 s
    expect(parsed.summary.theoreticalBestLapMs).toBeCloseTo(47_150, 1);
    expect(parsed.summary.pace.meanLapTimeMs).toBeCloseTo(47_600, 1);
    expect(parsed.endurance.stints).toHaveLength(2);
    expect(parsed.endurance.pitStops).toHaveLength(1);
    expect(parsed.laps).toHaveLength(4);
    expect(parsed.laps[1].lapType).toBe('IN_LAP');
    expect(parsed.laps[2].lapType).toBe('OUT_LAP');
    expect(parsed.pitMessages).toHaveLength(1);
    expect(parsed.pitMessages[0].preset).toBe('BOX_THIS_LAP');
  });
});
