import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GATE_HALF_WIDTH_METERS,
  createGateFromCenterPoint,
  invertCalibratedGate,
  normalizeHeadingDeg,
} from './gate-calibrator';
import {
  computeGateNormal,
  cross2D,
  detectGateCrossing,
  distanceMeters,
  dot2D,
  projectToLocalMeters,
  unprojectFromLocalMeters,
} from './geometry';
import type { GeoPoint, GpsSample } from './types';

describe('gate-calibrator — calibração geométrica de pórticos por GPS', () => {
  const rbcCenter: GeoPoint = { lat: -19.7495, lon: -43.9385 };

  it('usa meia-largura padrão de 8 m (linha transversal de 16 m) perpendicular ao rumo', () => {
    const gate = createGateFromCenterPoint(rbcCenter, 0);

    expect(DEFAULT_GATE_HALF_WIDTH_METERS).toBe(8);
    expect(gate.halfWidthMeters).toBe(8);
    expect(gate.headingDeg).toBe(0);

    const p1Local = projectToLocalMeters(gate.p1, rbcCenter);
    const p2Local = projectToLocalMeters(gate.p2, rbcCenter);
    const segmentVector = { x: p2Local.x - p1Local.x, y: p2Local.y - p1Local.y };
    const widthMeters = Math.hypot(segmentVector.x, segmentVector.y);

    expect(widthMeters).toBeCloseTo(16, 5);
    expect(distanceMeters(gate.p1, gate.p2)).toBeCloseTo(16, 4);

    // Rumo 0° (Norte): p1 fica a Oeste (-8, 0), p2 a Leste (+8, 0), validDirection = (0, 1)
    expect(p1Local.x).toBeCloseTo(-8, 5);
    expect(p1Local.y).toBeCloseTo(0, 5);
    expect(p2Local.x).toBeCloseTo(8, 5);
    expect(p2Local.y).toBeCloseTo(0, 5);
    expect(gate.validDirection.x).toBeCloseTo(0, 6);
    expect(gate.validDirection.y).toBeCloseTo(1, 6);

    // Ortogonalidade exata: (p2 - p1) · validDirection = 0
    expect(dot2D(segmentVector, gate.validDirection)).toBeCloseTo(0, 6);
  });

  it('gera pórticos perpendiculares com largura exata 2 * halfWidthMeters para qualquer rumo', () => {
    const headings = [0, 37, 90, 135, 180, 242.5, 270, 315, -45, 450];
    const halfWidthMeters = 12.5; // largura esperada = 25 m

    for (const heading of headings) {
      const gate = createGateFromCenterPoint(rbcCenter, heading, halfWidthMeters, {
        role: 'FINISH_LINE',
      });

      const p1Local = projectToLocalMeters(gate.p1, rbcCenter);
      const p2Local = projectToLocalMeters(gate.p2, rbcCenter);
      const seg = { x: p2Local.x - p1Local.x, y: p2Local.y - p1Local.y };
      const width = Math.hypot(seg.x, seg.y);
      const dirNorm = Math.hypot(gate.validDirection.x, gate.validDirection.y);

      expect(width).toBeCloseTo(2 * halfWidthMeters, 5);
      expect(dirNorm).toBeCloseTo(1, 6);
      // Estritamente perpendicular ao rumo
      expect(dot2D(seg, gate.validDirection)).toBeCloseTo(0, 6);
      // Orientação consistente esquerda (p1) -> direita (p2) em relação à direção de avanço
      expect(cross2D(seg, gate.validDirection)).toBeCloseTo(2 * halfWidthMeters, 5);

      // Normal computada pelo motor geométrico coincide com validDirection
      const normal = computeGateNormal(gate, rbcCenter, 'normal');
      expect(normal.x).toBeCloseTo(gate.validDirection.x, 6);
      expect(normal.y).toBeCloseTo(gate.validDirection.y, 6);
    }
  });

  it('inverte corretamente o pórtico (+180°), validDirection e extremidades p1/p2', () => {
    const original = createGateFromCenterPoint(rbcCenter, 135, 9, {
      id: 'miolo-split',
      role: 'SECTOR_1_SPLIT',
    });
    const inverted = invertCalibratedGate(original);

    expect(inverted.headingDeg).toBeCloseTo(315, 6);
    expect(inverted.validDirection.x).toBeCloseTo(-original.validDirection.x, 6);
    expect(inverted.validDirection.y).toBeCloseTo(-original.validDirection.y, 6);
    expect(dot2D(original.validDirection, inverted.validDirection)).toBeCloseTo(-1, 6);
    expect(inverted.p1).toEqual(original.p2);
    expect(inverted.p2).toEqual(original.p1);
    expect(distanceMeters(inverted.p1, inverted.p2)).toBeCloseTo(18, 4);

    // Um movimento no rumo 315° deve cruzar apenas o pórtico invertido, nunca o original
    const prevPos = unprojectFromLocalMeters(
      { x: -10 * inverted.validDirection.x, y: -10 * inverted.validDirection.y },
      rbcCenter,
    );
    const currPos = unprojectFromLocalMeters(
      { x: 10 * inverted.validDirection.x, y: 10 * inverted.validDirection.y },
      rbcCenter,
    );
    const prevSample: GpsSample = { ...prevPos, timestampMs: 1_000 };
    const currSample: GpsSample = { ...currPos, timestampMs: 2_000 };

    expect(detectGateCrossing(prevSample, currSample, original, rbcCenter)).toBeNull();

    const crossing = detectGateCrossing(prevSample, currSample, inverted, rbcCenter);
    expect(crossing).not.toBeNull();
    expect(crossing!.timestampMs).toBeCloseTo(1_500, 4);
    expect(crossing!.alignmentCosine).toBeCloseTo(1, 5);
  });

  it('normaliza ângulos e rejeita parâmetros inválidos', () => {
    expect(normalizeHeadingDeg(360)).toBe(0);
    expect(normalizeHeadingDeg(-90)).toBe(270);
    expect(normalizeHeadingDeg(765)).toBe(45);

    expect(() => createGateFromCenterPoint({ lat: 95, lon: 0 }, 0)).toThrow();
    expect(() => createGateFromCenterPoint(rbcCenter, Number.NaN)).toThrow();
    expect(() => createGateFromCenterPoint(rbcCenter, 0, 0)).toThrow();
    expect(() => createGateFromCenterPoint(rbcCenter, 0, -5)).toThrow();
  });
});
