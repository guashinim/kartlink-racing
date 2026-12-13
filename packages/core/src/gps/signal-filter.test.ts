import { describe, expect, it } from 'vitest';
import { RBC_TRACADO_1_CLOCKWISE } from '../fixtures/rbc-racing';
import { unprojectFromLocalMeters } from '../geometry';
import { TimingEngine } from '../timingEngine';
import type { GeoPoint, GpsSample } from '../types';
import {
  DEFAULT_MAX_GPS_ACCURACY_METERS,
  DEFAULT_MAX_KART_SPEED_KMH,
  filterGpsSample,
} from './signal-filter';

describe('signal-filter — integridade GPS e rejeição de outliers', () => {
  const origin: GeoPoint = { lat: -19.7495, lon: -43.9385 };

  it('aceita passagem real em reta rápida (ex.: 108 km/h = 30 m/s) com boa acurácia', () => {
    const prev: GpsSample = {
      ...unprojectFromLocalMeters({ x: 0, y: -15 }, origin),
      timestampMs: 1_000,
      accuracyMeters: 2.0,
      speedMps: 29,
    };
    const curr: GpsSample = {
      ...unprojectFromLocalMeters({ x: 0, y: 15 }, origin), // 30 m em 1 s = 108 km/h
      timestampMs: 2_000,
      accuracyMeters: 1.8,
      speedMps: 30,
    };

    const result = filterGpsSample(prev, curr);

    expect(DEFAULT_MAX_GPS_ACCURACY_METERS).toBe(15);
    expect(DEFAULT_MAX_KART_SPEED_KMH).toBe(160);
    expect(result.accepted).toBe(true);
    expect(result.reason).toBe('OK');
    expect(result.impliedSpeedKmh).toBeCloseTo(108, 1);
  });

  it('descarta amostra com acurácia horizontal pior que o limite configurado (> 15 m)', () => {
    const curr: GpsSample = {
      ...origin,
      timestampMs: 1_000,
      accuracyMeters: 24.5,
    };

    const result = filterGpsSample(null, curr);

    expect(result.accepted).toBe(false);
    expect(result.reason).toBe('LOW_ACCURACY');
  });

  it('rejeita salto espúrio fisicamente impossível (> 160 km/h) sob cobertura metálica', () => {
    const prev: GpsSample = {
      ...unprojectFromLocalMeters({ x: 0, y: -5 }, origin),
      timestampMs: 10_000,
      accuracyMeters: 3,
    };
    // Salto de 120 m em 1 segundo = 432 km/h (impossível para qualquer kart)
    const teleportJump: GpsSample = {
      ...unprojectFromLocalMeters({ x: 0, y: 115 }, origin),
      timestampMs: 11_000,
      accuracyMeters: 4,
    };

    const result = filterGpsSample(prev, teleportJump);

    expect(result.accepted).toBe(false);
    expect(result.reason).toBe('IMPLAUSIBLE_SPEED');
    expect(result.impliedSpeedKmh).toBeGreaterThan(400);
  });

  it('rejeita aceleração longitudinal absurda mesmo abaixo da velocidade máxima', () => {
    const prev: GpsSample = {
      ...unprojectFromLocalMeters({ x: 0, y: 0 }, origin),
      timestampMs: 1_000,
      accuracyMeters: 2,
      speedMps: 5, // 18 km/h
    };
    // Salta 8 m em 0.2 s -> 40 m/s (144 km/h): aceleração = (40 - 5) / 0.2 = 175 m/s² (~18G!)
    const spike: GpsSample = {
      ...unprojectFromLocalMeters({ x: 0, y: 8 }, origin),
      timestampMs: 1_200,
      accuracyMeters: 2,
    };

    const result = filterGpsSample(prev, spike, {
      maxSpeedKmh: 160,
      maxLongitudinalAccelMps2: 30,
    });

    expect(result.accepted).toBe(false);
    expect(result.reason).toBe('IMPLAUSIBLE_ACCELERATION');
    expect(result.impliedAccelerationMps2).toBeGreaterThan(100);
  });

  it('impede falso cruzamento de linha de chegada no TimingEngine durante um salto GPS espúrio', () => {
    const config = RBC_TRACADO_1_CLOCKWISE;
    const engine = new TimingEngine(config);

    // Amostra válida parada antes da linha de chegada
    const beforeGate: GpsSample = {
      ...unprojectFromLocalMeters({ x: 0, y: -12 }, config.finishLine.center),
      timestampMs: 1_000,
      accuracyMeters: 2,
    };
    expect(engine.processSample(beforeGate).accepted).toBe(true);

    // Salto espúrio de 90 m em 0.5 s (= 648 km/h) cruzando a linha de chegada -> DEVE SER REJEITADO!
    const spuriousCross: GpsSample = {
      ...unprojectFromLocalMeters({ x: 0, y: 78 }, config.finishLine.center),
      timestampMs: 1_500,
      accuracyMeters: 2,
    };
    const rejectedStep = engine.processSample(spuriousCross);
    expect(rejectedStep.accepted).toBe(false);
    expect(rejectedStep.rejectionReason).toBe('IMPLAUSIBLE_SPEED');
    expect(rejectedStep.events).toHaveLength(0);
    expect(rejectedStep.snapshot.phase).toBe('WAITING_START');

    // Passagem real em reta rápida (~108 km/h: 30 m em 1 s) cruzando a chegada -> ACEITA!
    const realCross: GpsSample = {
      ...unprojectFromLocalMeters({ x: 0, y: 18 }, config.finishLine.center),
      timestampMs: 2_000,
      accuracyMeters: 1.5,
    };
    const acceptedStep = engine.processSample(realCross);
    expect(acceptedStep.accepted).toBe(true);
    expect(acceptedStep.snapshot.phase).toBe('IN_SECTOR_1');
    expect(acceptedStep.events).toHaveLength(1);
    expect(acceptedStep.events[0]!.type).toBe('LAP_STARTED');
  });
});
