import { isValidCoordinate, unprojectFromLocalMeters } from './geometry';
import type { CalibratedGate, GateRole, GeoPoint, Point2D } from './types';

/**
 * Meia-largura padrão de um pórtico virtual calibrado por GPS (8 m para cada lado = 16 m totais),
 * suficientemente larga para cobrir pistas de kart (8–10 m) e margem de erro GPS (~2–5 m).
 */
export const DEFAULT_GATE_HALF_WIDTH_METERS = 8;

const DEG_TO_RAD = Math.PI / 180;

export interface GateCalibratorMetadata {
  readonly id?: string;
  readonly name?: string;
  readonly role?: GateRole;
}

/**
 * Normaliza qualquer ângulo de rumo (heading em graus) para o intervalo [0, 360).
 */
export function normalizeHeadingDeg(headingDeg: number): number {
  if (!Number.isFinite(headingDeg)) {
    throw new Error('headingDeg must be a finite number.');
  }
  const normalized = ((headingDeg % 360) + 360) % 360;
  return normalized === 360 ? 0 : normalized;
}

/**
 * Gera automaticamente um pórtico virtual transversal a partir de um único ponto central GPS
 * e do rumo (heading) da trajetória do kart naquele ponto.
 *
 * Convenção de bússola / navegação:
 * - `headingDeg = 0°`   -> Norte (+y no plano ENU)
 * - `headingDeg = 90°`  -> Leste (+x no plano ENU)
 * - `headingDeg = 180°` -> Sul (-y no plano ENU)
 * - `headingDeg = 270°` -> Oeste (-x no plano ENU)
 *
 * O segmento gerado (`p1`–`p2`, também exposto como `pointA`–`pointB`) é estritamente
 * perpendicular ao vetor unitário `validDirection` e tem largura total igual a `2 * halfWidthMeters`:
 * - `p1` / `pointA`: extremidade à esquerda do piloto.
 * - `p2` / `pointB`: extremidade à direita do piloto.
 */
export function createGateFromCenterPoint(
  center: GeoPoint,
  headingDeg: number,
  halfWidthMeters: number = DEFAULT_GATE_HALF_WIDTH_METERS,
  metadata: GateCalibratorMetadata = {},
): CalibratedGate {
  if (!isValidCoordinate(center)) {
    throw new Error('center must be a valid WGS84 GeoPoint.');
  }
  if (!Number.isFinite(halfWidthMeters) || halfWidthMeters <= 0) {
    throw new Error('halfWidthMeters must be a finite positive number.');
  }

  const normalizedHeading = normalizeHeadingDeg(headingDeg);
  const headingRad = normalizedHeading * DEG_TO_RAD;

  // Vetor unitário de avanço (sentido válido de cruzamento) no plano local ENU
  const validDirection: Point2D = {
    x: Math.sin(headingRad),
    y: Math.cos(headingRad),
  };

  // Vetor unitário perpendicular à esquerda do rumo (+90° anti-horário no plano ENU)
  const leftUnit: Point2D = {
    x: -Math.cos(headingRad),
    y: Math.sin(headingRad),
  };

  // Vetor unitário perpendicular à direita do rumo (-90° horário no plano ENU)
  const rightUnit: Point2D = {
    x: Math.cos(headingRad),
    y: -Math.sin(headingRad),
  };

  const p1 = unprojectFromLocalMeters(
    {
      x: leftUnit.x * halfWidthMeters,
      y: leftUnit.y * halfWidthMeters,
    },
    center,
  );

  const p2 = unprojectFromLocalMeters(
    {
      x: rightUnit.x * halfWidthMeters,
      y: rightUnit.y * halfWidthMeters,
    },
    center,
  );

  const role = metadata.role;
  const id = metadata.id ?? (role ? role.toLowerCase() : 'calibrated-gate');
  const name =
    metadata.name ??
    (role === 'FINISH_LINE'
      ? 'Linha de Largada/Chegada'
      : role === 'SECTOR_1_SPLIT'
        ? 'Divisão Setor 1 / Setor 2'
        : 'Pórtico Calibrado');

  return {
    id,
    name,
    role,
    center: { lat: center.lat, lon: center.lon },
    headingDeg: normalizedHeading,
    halfWidthMeters,
    p1,
    p2,
    pointA: p1,
    pointB: p2,
    validDirection,
  };
}

/**
 * Inverte a orientação de um pórtico calibrado (+180°), invertendo `validDirection`
 * e trocando `p1`/`p2` (`pointA`/`pointB`) para manter a convenção esquerda -> direita
 * consistente com o sentido invertido da pista.
 */
export function invertCalibratedGate(gate: CalibratedGate): CalibratedGate {
  const invertedDirection: Point2D = {
    x: gate.validDirection.x === 0 ? 0 : -gate.validDirection.x,
    y: gate.validDirection.y === 0 ? 0 : -gate.validDirection.y,
  };

  return {
    ...gate,
    headingDeg: normalizeHeadingDeg(gate.headingDeg + 180),
    p1: gate.p2,
    p2: gate.p1,
    pointA: gate.p2,
    pointB: gate.p1,
    validDirection: invertedDirection,
  };
}
