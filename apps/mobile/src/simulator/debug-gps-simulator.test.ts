import { describe, expect, it } from 'vitest';
import {
  RBC_TRACADO_1_CLOCKWISE,
  RBC_TRACADO_1_COUNTER_CLOCKWISE,
  SessionManager,
} from '@kartlink/core';
import { buildRbcSimulationTimeline } from './debug-gps-simulator';

describe('DebugGpsSimulator — replay sintético de 3 voltas no RBC Racing', () => {
  it('completa 3 voltas válidas com S1/S2 e mensagens de 7s no sentido HORÁRIO (CLOCKWISE)', () => {
    const config = RBC_TRACADO_1_CLOCKWISE;
    const timeline = buildRbcSimulationTimeline({
      config,
      sessionId: 'sim-cw',
      startTimeMs: 1_000,
    });

    const manager = new SessionManager({
      sessionId: 'sim-cw',
      mode: 'PRACTICE_SPRINT',
      track: config,
      initialDriver: { id: 'd1', name: 'Piloto Teste' },
    });

    const emittedMessages = [];
    for (const tick of timeline) {
      manager.processSample(tick.sample);
      if (tick.incomingMessage) {
        emittedMessages.push(tick.incomingMessage);
      }
    }

    const snapshot = manager.getSnapshot();
    expect(snapshot.sessionDirection).toBe('CLOCKWISE');
    expect(snapshot.laps).toHaveLength(3);
    expect(snapshot.laps[0]!.lapTimeMs).toBeCloseTo(48_500, -1);
    expect(snapshot.laps[1]!.lapTimeMs).toBeCloseTo(48_200, -1);
    expect(snapshot.laps[2]!.lapTimeMs).toBeCloseTo(47_650, -1);
    expect(snapshot.timing.bestSector1Ms).toBeCloseTo(22_250, -1);
    expect(snapshot.timing.bestSector2Ms).toBeCloseTo(25_150, -1);
    expect(snapshot.timing.theoreticalBestLapMs).toBeCloseTo(47_400, -1);

    expect(emittedMessages).toHaveLength(2);
    expect(emittedMessages[0]!.preset).toBe('PUSH_NOW');
    expect(emittedMessages[1]!.preset).toBe('BOX_THIS_LAP');
    expect(emittedMessages[1]!.priority).toBe('URGENT');
  });

  it('completa 3 voltas válidas no sentido ANTI-HORÁRIO (COUNTER_CLOCKWISE) usando a mesma variante', () => {
    const config = RBC_TRACADO_1_COUNTER_CLOCKWISE;
    const timeline = buildRbcSimulationTimeline({
      config,
      sessionId: 'sim-ccw',
      startTimeMs: 1_000,
    });

    const manager = new SessionManager({
      sessionId: 'sim-ccw',
      mode: 'ENDURANCE',
      track: config,
      initialDriver: { id: 'd1', name: 'Piloto CCW' },
    });

    for (const tick of timeline) {
      manager.processSample(tick.sample);
    }

    const snapshot = manager.getSnapshot();
    expect(snapshot.sessionDirection).toBe('COUNTER_CLOCKWISE');
    expect(snapshot.laps).toHaveLength(3);
    expect(snapshot.timing.bestLapMs).toBeCloseTo(47_650, -1);
    expect(snapshot.timing.theoreticalBestLapMs).toBeCloseTo(47_400, -1);
  });
});
