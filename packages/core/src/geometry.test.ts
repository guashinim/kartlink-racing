import { describe, expect, it } from 'vitest';
import {
  EARTH_RADIUS_METERS,
  computeGateNormal,
  detectGateCrossing,
  distanceMeters,
  isWithinBoundingBox,
  isWithinTrackBounds,
  projectToLocalMeters,
} from './geometry';
import { RBC_RACING_MAIN_NORMAL } from './tracks/rbcRacing';
import type { GeoCoordinate, GpsSample, TimingGate } from './types';

const DEG_TO_RAD = Math.PI / 180;

/**
 * Helper para converter deslocamentos em metros (East=x, North=y) em coordenadas WGS84
 * a partir de uma origem local. Permite criar cenários sintéticos exatos.
 */
function offsetMeters(origin: GeoCoordinate, eastMeters: number, northMeters: number): GeoCoordinate {
  const lat = origin.lat + (northMeters / EARTH_RADIUS_METERS) / DEG_TO_RAD;
  const lon =
    origin.lon +
    (eastMeters / (EARTH_RADIUS_METERS * Math.cos(origin.lat * DEG_TO_RAD))) / DEG_TO_RAD;
  return { lat, lon };
}

describe('geometry — projeção local e cruzamento de pórticos', () => {
  const origin: GeoCoordinate = { lat: -19.7495, lon: -43.9385 };

  // Pórtico horizontal (Leste-Oeste) no eixo y = 0, de x = -10 m até x = +10 m.
  // Sentido NORMAL: cruzando de Sul para Norte (+y).
  const northBoundGate: TimingGate = {
    id: 'gate-start-finish',
    name: 'Linha de Chegada',
    pointA: offsetMeters(origin, -10, 0), // esquerda do piloto indo para o Norte
    pointB: offsetMeters(origin, 10, 0), // direita do piloto indo para o Norte
  };

  it('projeta coordenadas para o plano local ENU com precisão sub-milimétrica', () => {
    const target = offsetMeters(origin, 120, -45);
    const projected = projectToLocalMeters(target, origin);

    expect(projected.x).toBeCloseTo(120, 6);
    expect(projected.y).toBeCloseTo(-45, 6);
    // Diferença entre projeção centrada na origem vs ponto médio é ~0.14 mm (sub-milimétrica)
    expect(distanceMeters(origin, target)).toBeCloseTo(Math.hypot(120, -45), 3);
  });

  it('calcula o vetor normal unitário correto para sentido normal e invertido', () => {
    const normalDir = computeGateNormal(northBoundGate, origin, 'normal');
    const reverseDir = computeGateNormal(northBoundGate, origin, 'reverse');

    expect(normalDir.x).toBeCloseTo(0, 6);
    expect(normalDir.y).toBeCloseTo(1, 6);
    expect(reverseDir.x).toBeCloseTo(0, 6);
    expect(reverseDir.y).toBeCloseTo(-1, 6);
  });

  it('detecta cruzamento exato no meio de um intervalo de 1 segundo (alpha = 0.5)', () => {
    const p1: GpsSample = { ...offsetMeters(origin, 0, -10), timestampMs: 1_000 };
    const p2: GpsSample = { ...offsetMeters(origin, 0, 10), timestampMs: 2_000 };

    const crossing = detectGateCrossing(p1, p2, northBoundGate, origin);

    expect(crossing).not.toBeNull();
    expect(crossing!.gateId).toBe('gate-start-finish');
    expect(crossing!.alpha).toBeCloseTo(0.5, 6);
    expect(crossing!.beta).toBeCloseTo(0.5, 6);
    expect(crossing!.timestampMs).toBeCloseTo(1_500, 6);
    expect(crossing!.speedMps).toBeCloseTo(20, 5);
    expect(crossing!.alignmentCosine).toBeCloseTo(1, 6);

    const crossingMeters = projectToLocalMeters(crossing!.coordinate, origin);
    expect(crossingMeters.x).toBeCloseTo(0, 5);
    expect(crossingMeters.y).toBeCloseTo(0, 5);
  });

  it('interpola com precisão de milissegundos quando o cruzamento ocorre em frações assimétricas', () => {
    // Sai de y = -3 m até y = +7 m em 1000 ms -> cruza y = 0 em alpha = 3/10 = 0.30 (t = 10_300 ms)
    const p1: GpsSample = { ...offsetMeters(origin, 2, -3), timestampMs: 10_000 };
    const p2: GpsSample = { ...offsetMeters(origin, 2, 7), timestampMs: 11_000 };

    const crossing = detectGateCrossing(p1, p2, northBoundGate, origin);

    expect(crossing).not.toBeNull();
    expect(crossing!.alpha).toBeCloseTo(0.3, 6);
    expect(crossing!.timestampMs).toBeCloseTo(10_300, 6);
  });

  it('detecta cruzamento em diagonal sobre pórtico inclinado', () => {
    // Pórtico inclinado a 45°: de (-10, 10) até (10, -10). Normal aponta para Nordeste (+x, +y).
    const tiltedGate: TimingGate = {
      id: 'tilted-gate',
      name: 'Pórtico Diagonal',
      pointA: offsetMeters(origin, -10, 10),
      pointB: offsetMeters(origin, 10, -10),
    };

    // Trajetória de (-6, -6) até (14, 14) em 1000 ms -> cruza (0, 0) em alpha = 6/20 = 0.3
    const p1: GpsSample = { ...offsetMeters(origin, -6, -6), timestampMs: 5_000 };
    const p2: GpsSample = { ...offsetMeters(origin, 14, 14), timestampMs: 6_000 };

    const crossing = detectGateCrossing(p1, p2, tiltedGate, origin);

    expect(crossing).not.toBeNull();
    expect(crossing!.alpha).toBeCloseTo(0.3, 6);
    expect(crossing!.timestampMs).toBeCloseTo(5_300, 6);
    expect(crossing!.alignmentCosine).toBeCloseTo(1, 6);
  });

  it('ignora passagem no sentido oposto e aceita quando configurado como sentido invertido', () => {
    // Movimento de Norte para Sul (-y), oposto ao sentido normal
    const p1: GpsSample = { ...offsetMeters(origin, 0, 12), timestampMs: 1_000 };
    const p2: GpsSample = { ...offsetMeters(origin, 0, -8), timestampMs: 2_000 };

    const normalAttempt = detectGateCrossing(p1, p2, northBoundGate, origin, {
      direction: 'normal',
    });
    expect(normalAttempt).toBeNull();

    const reverseAttempt = detectGateCrossing(p1, p2, northBoundGate, origin, {
      direction: 'reverse',
    });
    expect(reverseAttempt).not.toBeNull();
    // Sai de +12 até -8 (distância 20m) -> cruza 0 em alpha = 12/20 = 0.6 -> t = 1600 ms
    expect(reverseAttempt!.alpha).toBeCloseTo(0.6, 6);
    expect(reverseAttempt!.timestampMs).toBeCloseTo(1_600, 6);
  });

  it('rejeita trajetória que passa fora da largura do pórtico e respeita toleranceMeters', () => {
    // Pórtico vai de x = -10 m até x = +10 m; kart passa em x = +12 m (2 m além da ponta)
    const p1: GpsSample = { ...offsetMeters(origin, 12, -5), timestampMs: 1_000 };
    const p2: GpsSample = { ...offsetMeters(origin, 12, 5), timestampMs: 2_000 };

    expect(detectGateCrossing(p1, p2, northBoundGate, origin, { toleranceMeters: 0 })).toBeNull();

    const withTolerance = detectGateCrossing(p1, p2, northBoundGate, origin, {
      toleranceMeters: 3,
    });
    expect(withTolerance).not.toBeNull();
    expect(withTolerance!.timestampMs).toBeCloseTo(1_500, 6);
  });

  it('rejeita movimentos paralelos, parados, inválidos ou com timestamp não crescente', () => {
    const p1: GpsSample = { ...offsetMeters(origin, -5, 2), timestampMs: 1_000 };
    const p2Parallel: GpsSample = { ...offsetMeters(origin, 5, 2), timestampMs: 2_000 };
    expect(detectGateCrossing(p1, p2Parallel, northBoundGate, origin)).toBeNull();

    const pSameSpot: GpsSample = { ...offsetMeters(origin, 0, 0), timestampMs: 2_000 };
    expect(
      detectGateCrossing({ ...offsetMeters(origin, 0, 0), timestampMs: 1_000 }, pSameSpot, northBoundGate, origin),
    ).toBeNull();

    const pBackInTime: GpsSample = { ...offsetMeters(origin, 0, 10), timestampMs: 1_000 };
    expect(
      detectGateCrossing(
        { ...offsetMeters(origin, 0, -10), timestampMs: 2_000 },
        pBackInTime,
        northBoundGate,
        origin,
      ),
    ).toBeNull();

    const invalidCoord: GpsSample = { lat: Number.NaN, lon: origin.lon, timestampMs: 2_000 };
    expect(detectGateCrossing(p1, invalidCoord, northBoundGate, origin)).toBeNull();
  });

  it('valida bounding box com e sem margem de tolerância', () => {
    expect(isWithinTrackBounds(RBC_RACING_MAIN_NORMAL.origin, RBC_RACING_MAIN_NORMAL)).toBe(true);
    expect(
      isWithinBoundingBox(
        { lat: -23.5505, lon: -46.6333 }, // São Paulo (fora do RBC Racing em MG)
        RBC_RACING_MAIN_NORMAL.boundingBox,
      ),
    ).toBe(false);
  });
});
