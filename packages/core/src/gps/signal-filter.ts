import { distanceMeters, isValidCoordinate } from '../geometry';
import type { GpsSample } from '../types';

/** Acurácia horizontal máxima padrão (m) aceita para telemetria de kartismo. */
export const DEFAULT_MAX_GPS_ACCURACY_METERS = 15;

/**
 * Velocidade máxima fisicamente plausível padrão (km/h) para um kart de competição
 * (cobre 4T indoor/rental e 2T / Shifter KZ, descartando saltos espúrios de GPS).
 */
export const DEFAULT_MAX_KART_SPEED_KMH = 160;

/**
 * Aceleração longitudinal máxima padrão (m/s² ≈ 3.0G) aceita entre amostras consecutivas
 * para filtrar saltos instantâneos absurdos sem rejeitar frenagens fortes reais.
 */
export const DEFAULT_MAX_LONGITUDINAL_ACCEL_MPS2 = 30;

export type GpsFilterRejectionReason =
  | 'OK'
  | 'INVALID_COORDINATE'
  | 'NON_MONOTONIC_TIMESTAMP'
  | 'LOW_ACCURACY'
  | 'IMPLAUSIBLE_SPEED'
  | 'IMPLAUSIBLE_ACCELERATION';

export interface GpsSignalFilterOptions {
  /** Limite máximo de acurácia horizontal do GPS em metros. Padrão: 15 m. */
  readonly maxAccuracyMeters?: number;
  /** Velocidade implícita máxima plausível em km/h. Padrão: 160 km/h. */
  readonly maxSpeedKmh?: number;
  /**
   * Aceleração longitudinal máxima plausível em m/s² (comparando velocidade implícita
   * com a velocidade anterior conhecida). Padrão: 30 m/s².
   * Defina como `null` para desativar a checagem de aceleração.
   */
  readonly maxLongitudinalAccelMps2?: number | null;
  /** Velocidade anterior conhecida (m/s), usada para validar aceleração longitudinal. */
  readonly previousSpeedMps?: number | null;
}

export interface GpsFilterResult {
  readonly accepted: boolean;
  readonly reason: GpsFilterRejectionReason;
  readonly distanceMeters: number | null;
  readonly deltaTimeMs: number | null;
  readonly impliedSpeedMps: number | null;
  readonly impliedSpeedKmh: number | null;
  readonly impliedAccelerationMps2: number | null;
}

/**
 * Filtra amostras GPS brutas descartando leituras corrompidas, imprecisas ou saltos
 * fisicamente impossíveis (multipath sob coberturas metálicas ou ruído de antena).
 *
 * - Checa validade geográfica WGS84 e monotonicidade do timestamp (`t_curr > t_prev`);
 * - Descarta leituras com `accuracyMeters > maxAccuracyMeters` (padrão 15 m);
 * - Calcula a velocidade implícita entre `previousSample` e `currentSample` e rejeita
 *   saltos acima de `maxSpeedKmh` (padrão 160 km/h) ou aceleração longitudinal absurda.
 */
export function filterGpsSample(
  previousSample: GpsSample | null,
  currentSample: GpsSample,
  options: GpsSignalFilterOptions = {},
): GpsFilterResult {
  const {
    maxAccuracyMeters = DEFAULT_MAX_GPS_ACCURACY_METERS,
    maxSpeedKmh = DEFAULT_MAX_KART_SPEED_KMH,
    maxLongitudinalAccelMps2 = DEFAULT_MAX_LONGITUDINAL_ACCEL_MPS2,
    previousSpeedMps,
  } = options;

  if (!isValidCoordinate(currentSample) || !Number.isFinite(currentSample.timestampMs)) {
    return {
      accepted: false,
      reason: 'INVALID_COORDINATE',
      distanceMeters: null,
      deltaTimeMs: null,
      impliedSpeedMps: null,
      impliedSpeedKmh: null,
      impliedAccelerationMps2: null,
    };
  }

  if (
    currentSample.accuracyMeters !== undefined &&
    (!Number.isFinite(currentSample.accuracyMeters) ||
      currentSample.accuracyMeters < 0 ||
      currentSample.accuracyMeters > maxAccuracyMeters)
  ) {
    return {
      accepted: false,
      reason: 'LOW_ACCURACY',
      distanceMeters: null,
      deltaTimeMs: null,
      impliedSpeedMps: null,
      impliedSpeedKmh: null,
      impliedAccelerationMps2: null,
    };
  }

  if (previousSample === null) {
    return {
      accepted: true,
      reason: 'OK',
      distanceMeters: null,
      deltaTimeMs: null,
      impliedSpeedMps: currentSample.speedMps ?? null,
      impliedSpeedKmh:
        currentSample.speedMps !== undefined ? currentSample.speedMps * 3.6 : null,
      impliedAccelerationMps2: null,
    };
  }

  const deltaTimeMs = currentSample.timestampMs - previousSample.timestampMs;
  if (!Number.isFinite(deltaTimeMs) || deltaTimeMs <= 0) {
    return {
      accepted: false,
      reason: 'NON_MONOTONIC_TIMESTAMP',
      distanceMeters: null,
      deltaTimeMs,
      impliedSpeedMps: null,
      impliedSpeedKmh: null,
      impliedAccelerationMps2: null,
    };
  }

  const distMeters = distanceMeters(previousSample, currentSample);
  const deltaSeconds = deltaTimeMs / 1_000;
  const impliedSpeedMps = distMeters / deltaSeconds;
  const impliedSpeedKmh = impliedSpeedMps * 3.6;

  if (impliedSpeedKmh > maxSpeedKmh) {
    return {
      accepted: false,
      reason: 'IMPLAUSIBLE_SPEED',
      distanceMeters: distMeters,
      deltaTimeMs,
      impliedSpeedMps,
      impliedSpeedKmh,
      impliedAccelerationMps2: null,
    };
  }

  const refPreviousSpeedMps = previousSpeedMps ?? previousSample.speedMps ?? null;
  let impliedAccelerationMps2: number | null = null;

  if (
    maxLongitudinalAccelMps2 !== null &&
    refPreviousSpeedMps !== null &&
    Number.isFinite(refPreviousSpeedMps)
  ) {
    impliedAccelerationMps2 = Math.abs(impliedSpeedMps - refPreviousSpeedMps) / deltaSeconds;
    if (impliedAccelerationMps2 > maxLongitudinalAccelMps2) {
      return {
        accepted: false,
        reason: 'IMPLAUSIBLE_ACCELERATION',
        distanceMeters: distMeters,
        deltaTimeMs,
        impliedSpeedMps,
        impliedSpeedKmh,
        impliedAccelerationMps2,
      };
    }
  }

  return {
    accepted: true,
    reason: 'OK',
    distanceMeters: distMeters,
    deltaTimeMs,
    impliedSpeedMps,
    impliedSpeedKmh,
    impliedAccelerationMps2,
  };
}
