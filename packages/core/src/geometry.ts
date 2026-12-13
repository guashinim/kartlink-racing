import type {
  BoundingBox,
  GateCrossing,
  GeoCoordinate,
  GpsSample,
  Point2D,
  TimingGate,
  TrackDirection,
  TrackLayout,
} from './types';

/** Raio médio esférico da Terra (WGS84) em metros. */
export const EARTH_RADIUS_METERS = 6_371_000;

const DEG_TO_RAD = Math.PI / 180;
const GEOMETRY_EPSILON = 1e-9;

/**
 * Valida se uma coordenada geográfica está dentro dos limites físicos do globo.
 */
export function isValidCoordinate(coord: GeoCoordinate): boolean {
  return (
    Number.isFinite(coord.lat) &&
    Number.isFinite(coord.lon) &&
    coord.lat >= -90 &&
    coord.lat <= 90 &&
    coord.lon >= -180 &&
    coord.lon <= 180
  );
}

/**
 * Projeta uma coordenada geográfica (lat, lon) em um plano tangente local ENU (metros)
 * centrado em `origin`. Em escalas de kartódromo (~1 km), o erro geométrico é sub-milimétrico.
 */
export function projectToLocalMeters(coord: GeoCoordinate, origin: GeoCoordinate): Point2D {
  const originLatRad = origin.lat * DEG_TO_RAD;
  const deltaLatRad = (coord.lat - origin.lat) * DEG_TO_RAD;
  const deltaLonRad = (coord.lon - origin.lon) * DEG_TO_RAD;

  const x = EARTH_RADIUS_METERS * deltaLonRad * Math.cos(originLatRad);
  const y = EARTH_RADIUS_METERS * deltaLatRad;

  return { x, y };
}

/**
 * Operação inversa de `projectToLocalMeters`: converte um deslocamento local ENU (metros)
 * a partir de `origin` de volta para uma coordenada geográfica WGS84 (lat, lon).
 */
export function unprojectFromLocalMeters(point: Point2D, origin: GeoCoordinate): GeoCoordinate {
  const originLatRad = origin.lat * DEG_TO_RAD;
  const cosLat = Math.max(Math.abs(Math.cos(originLatRad)), 1e-6);

  const lat = origin.lat + (point.y / EARTH_RADIUS_METERS) / DEG_TO_RAD;
  const lon = origin.lon + (point.x / (EARTH_RADIUS_METERS * cosLat)) / DEG_TO_RAD;

  return { lat, lon };
}

/**
 * Calcula a distância euclidiana aproximada em metros entre duas coordenadas próximas
 * usando projeção local centrada no ponto médio.
 */
export function distanceMeters(a: GeoCoordinate, b: GeoCoordinate): number {
  const midOrigin: GeoCoordinate = {
    lat: (a.lat + b.lat) / 2,
    lon: (a.lon + b.lon) / 2,
  };
  const pa = projectToLocalMeters(a, midOrigin);
  const pb = projectToLocalMeters(b, midOrigin);
  return Math.hypot(pb.x - pa.x, pb.y - pa.y);
}

/**
 * Verifica se uma coordenada está dentro de um retângulo envolvente geográfico,
 * com margem opcional em metros.
 */
export function isWithinBoundingBox(
  coord: GeoCoordinate,
  box: BoundingBox,
  marginMeters = 0,
): boolean {
  if (!isValidCoordinate(coord)) {
    return false;
  }

  const centerLatRad = ((box.minLat + box.maxLat) / 2) * DEG_TO_RAD;
  const latMarginDeg = (marginMeters / EARTH_RADIUS_METERS) / DEG_TO_RAD;
  const cosLat = Math.max(Math.abs(Math.cos(centerLatRad)), 1e-6);
  const lonMarginDeg = (marginMeters / (EARTH_RADIUS_METERS * cosLat)) / DEG_TO_RAD;

  return (
    coord.lat >= box.minLat - latMarginDeg &&
    coord.lat <= box.maxLat + latMarginDeg &&
    coord.lon >= box.minLon - lonMarginDeg &&
    coord.lon <= box.maxLon + lonMarginDeg
  );
}

/**
 * Verifica se uma coordenada pertence aos limites da pista considerando a tolerância configurada.
 */
export function isWithinTrackBounds(
  coord: GeoCoordinate,
  layout: Pick<TrackLayout, 'boundingBox' | 'gateToleranceMeters'>,
): boolean {
  return isWithinBoundingBox(coord, layout.boundingBox, layout.gateToleranceMeters);
}

/**
 * Produto vetorial 2D (determinante): u.x * v.y - u.y * v.x.
 */
export function cross2D(u: Point2D, v: Point2D): number {
  return u.x * v.y - u.y * v.x;
}

/**
 * Produto escalar 2D: u.x * v.x + u.y * v.y.
 */
export function dot2D(u: Point2D, v: Point2D): number {
  return u.x * v.x + u.y * v.y;
}

/**
 * Calcula o vetor normal unitário de um pórtico no plano ENU, respeitando o sentido da pista.
 *
 * Pela convenção de `TimingGate`:
 * - `pointA` está à esquerda do piloto e `pointB` à direita no sentido NORMAL.
 * - O vetor normal do sentido normal é a rotação +90° de (B - A): (-gy, gx) / ||g||.
 * - No sentido REVERSE, multiplica-se a normal por -1.
 */
export function computeGateNormal(
  gate: TimingGate,
  origin: GeoCoordinate,
  direction: TrackDirection = 'normal',
): Point2D {
  const sign = direction === 'normal' ? 1 : -1;

  if (gate.validDirection !== undefined) {
    const dirLen = Math.hypot(gate.validDirection.x, gate.validDirection.y);
    if (dirLen <= GEOMETRY_EPSILON) {
      throw new Error(`Invalid timing gate "${gate.id}": validDirection cannot be zero vector.`);
    }
    return {
      x: (sign * gate.validDirection.x) / dirLen,
      y: (sign * gate.validDirection.y) / dirLen,
    };
  }

  const a = projectToLocalMeters(gate.pointA, origin);
  const b = projectToLocalMeters(gate.pointB, origin);
  const gx = b.x - a.x;
  const gy = b.y - a.y;
  const length = Math.hypot(gx, gy);

  if (length <= GEOMETRY_EPSILON) {
    throw new Error(`Invalid timing gate "${gate.id}": pointA and pointB must be distinct.`);
  }

  return {
    x: (sign * -gy) / length,
    y: (sign * gx) / length,
  };
}

/** Velocidade mínima padrão (km/h) para considerar um cruzamento de pórtico válido (evita jitter parado no grid/box). */
export const DEFAULT_MIN_CROSSING_SPEED_KMH = 5;

export interface GateCrossingOptions {
  /** Sentido válido da pista ('normal' ou 'reverse'). Padrão: 'normal'. */
  readonly direction?: TrackDirection;
  /** Extensão lateral nas pontas do pórtico em metros. Padrão: 0. */
  readonly toleranceMeters?: number;
  /**
   * Cosseno mínimo entre o vetor movimento e a normal válida do pórtico.
   * Padrão: 0 (qualquer cruzamento com componente positiva na direção válida).
   */
  readonly minAlignmentCosine?: number;
  /**
   * Velocidade mínima em km/h (tanto reportada pelo GPS quanto implícita pelo deslocamento)
   * para aceitar um cruzamento de pórtico e ignorar jitter de GPS parado no grid/box.
   * Padrão: 5 km/h. Defina como 0 para desativar.
   */
  readonly minCrossingSpeedKmh?: number;
}

/**
 * Detecta se o segmento percorrido entre duas amostras GPS consecutivas (P1 -> P2)
 * cruzou um pórtico no sentido correto e calcula o instante exato da passagem
 * por interpolação linear:
 *
 *   t_cruzamento = t1 + alpha * (t2 - t1),   alpha in [0, 1]
 *
 * Retorna `null` se não houver interseção válida ou se o movimento for no sentido oposto.
 */
export function detectGateCrossing(
  prevSample: GpsSample,
  currSample: GpsSample,
  gate: TimingGate,
  origin: GeoCoordinate,
  options: GateCrossingOptions = {},
): GateCrossing | null {
  const {
    direction = 'normal',
    toleranceMeters = 0,
    minAlignmentCosine = 0,
    minCrossingSpeedKmh = DEFAULT_MIN_CROSSING_SPEED_KMH,
  } = options;

  if (!isValidCoordinate(prevSample) || !isValidCoordinate(currSample)) {
    return null;
  }

  const deltaTimeMs = currSample.timestampMs - prevSample.timestampMs;
  if (!Number.isFinite(deltaTimeMs) || deltaTimeMs <= 0) {
    return null;
  }

  // Rejeita jitter de GPS parado no grid/box quando o receptor informa velocidade Doppler abaixo do mínimo
  if (
    minCrossingSpeedKmh > 0 &&
    currSample.speedMps !== undefined &&
    Number.isFinite(currSample.speedMps) &&
    currSample.speedMps * 3.6 < minCrossingSpeedKmh
  ) {
    return null;
  }

  const p1 = projectToLocalMeters(prevSample, origin);
  const p2 = projectToLocalMeters(currSample, origin);
  const d: Point2D = { x: p2.x - p1.x, y: p2.y - p1.y };
  const travelDistanceMeters = Math.hypot(d.x, d.y);

  if (travelDistanceMeters <= GEOMETRY_EPSILON) {
    return null;
  }

  const impliedSpeedMps = travelDistanceMeters / (deltaTimeMs / 1000);
  if (minCrossingSpeedKmh > 0 && impliedSpeedMps * 3.6 < minCrossingSpeedKmh) {
    return null;
  }

  const rawA = projectToLocalMeters(gate.pointA, origin);
  const rawB = projectToLocalMeters(gate.pointB, origin);
  const rawGx = rawB.x - rawA.x;
  const rawGy = rawB.y - rawA.y;
  const rawGateLength = Math.hypot(rawGx, rawGy);

  if (rawGateLength <= GEOMETRY_EPSILON) {
    return null;
  }

  // Direção unitária do segmento do pórtico e aplicação opcional de tolerância lateral
  const ux = rawGx / rawGateLength;
  const uy = rawGy / rawGateLength;
  const clampedTolerance = Math.max(0, toleranceMeters);

  const gateA: Point2D = {
    x: rawA.x - ux * clampedTolerance,
    y: rawA.y - uy * clampedTolerance,
  };
  const gateB: Point2D = {
    x: rawB.x + ux * clampedTolerance,
    y: rawB.y + uy * clampedTolerance,
  };
  const g: Point2D = { x: gateB.x - gateA.x, y: gateB.y - gateA.y };

  // Verifica direção de passagem usando a normal do pórtico (respeitando validDirection explícito se houver)
  const sign = direction === 'normal' ? 1 : -1;
  let normal: Point2D;
  if (gate.validDirection !== undefined) {
    const dirLen = Math.hypot(gate.validDirection.x, gate.validDirection.y);
    if (dirLen <= GEOMETRY_EPSILON) {
      return null;
    }
    normal = {
      x: (sign * gate.validDirection.x) / dirLen,
      y: (sign * gate.validDirection.y) / dirLen,
    };
  } else {
    normal = { x: sign * -uy, y: sign * ux };
  }
  const alignmentCosine = dot2D(d, normal) / travelDistanceMeters;

  if (alignmentCosine <= Math.max(0, minAlignmentCosine)) {
    return null;
  }

  // Interseção de segmentos 2D: P1 + alpha * d = gateA + beta * g
  const denominator = cross2D(d, g);
  if (Math.abs(denominator) <= GEOMETRY_EPSILON) {
    return null;
  }

  const w: Point2D = { x: gateA.x - p1.x, y: gateA.y - p1.y };
  const rawAlpha = cross2D(w, g) / denominator;
  const rawBeta = cross2D(w, d) / denominator;

  if (
    rawAlpha < -GEOMETRY_EPSILON ||
    rawAlpha > 1 + GEOMETRY_EPSILON ||
    rawBeta < -GEOMETRY_EPSILON ||
    rawBeta > 1 + GEOMETRY_EPSILON
  ) {
    return null;
  }

  const alpha = Math.min(1, Math.max(0, rawAlpha));
  const beta = Math.min(1, Math.max(0, rawBeta));
  const timestampMs = prevSample.timestampMs + alpha * deltaTimeMs;
  const coordinate: GeoCoordinate = {
    lat: prevSample.lat + alpha * (currSample.lat - prevSample.lat),
    lon: prevSample.lon + alpha * (currSample.lon - prevSample.lon),
  };
  const speedMps = impliedSpeedMps;

  return {
    gateId: gate.id,
    alpha,
    beta,
    timestampMs,
    coordinate,
    speedMps,
    alignmentCosine,
  };
}
