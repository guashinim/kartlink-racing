import * as Location from 'expo-location';
import type { GeoPoint, GpsSample } from '@kartlink/core';

export interface CapturedGpsAnchor {
  readonly point: GeoPoint;
  readonly headingDeg: number;
  readonly accuracyMeters: number | null;
}

export interface GpsSubscription {
  remove(): void;
}

/**
 * Solicita permissão de localização em primeiro plano ao sistema operacional Android/iOS.
 */
export async function requestGpsPermission(): Promise<boolean> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  return status === Location.PermissionStatus.GRANTED;
}

/**
 * Captura uma leitura instantânea de alta precisão (ponto + rumo em graus) para o assistente
 * de Calibração Rápida de Pista (`createGateFromCenterPoint`).
 */
export async function captureCurrentGpsAnchor(): Promise<CapturedGpsAnchor> {
  const granted = await requestGpsPermission();
  if (!granted) {
    throw new Error('Permissão de GPS negada. Habilite a localização para calibrar a pista.');
  }

  const position = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.BestForNavigation,
  });

  const rawHeading = position.coords.heading;
  const headingDeg =
    rawHeading !== null && Number.isFinite(rawHeading) && rawHeading >= 0 ? rawHeading : 0;

  return {
    point: {
      lat: position.coords.latitude,
      lon: position.coords.longitude,
    },
    headingDeg,
    accuracyMeters:
      position.coords.accuracy !== null && Number.isFinite(position.coords.accuracy)
        ? position.coords.accuracy
        : null,
  };
}

/**
 * Inicia assinatura contínua do receptor GPS na maior frequência disponível (`BestForNavigation`).
 */
export async function subscribeHighPrecisionGps(
  onSample: (sample: GpsSample) => void,
): Promise<GpsSubscription> {
  const granted = await requestGpsPermission();
  if (!granted) {
    throw new Error('Permissão de GPS negada. Não é possível iniciar a telemetria ao vivo.');
  }

  const subscription = await Location.watchPositionAsync(
    {
      accuracy: Location.Accuracy.BestForNavigation,
      timeInterval: 100, // solicita até 10 Hz quando suportado pelo receptor/Android
      distanceInterval: 0,
    },
    (location) => {
      const sample: GpsSample = {
        lat: location.coords.latitude,
        lon: location.coords.longitude,
        timestampMs: location.timestamp,
        ...(location.coords.accuracy !== null && Number.isFinite(location.coords.accuracy)
          ? { accuracyMeters: location.coords.accuracy }
          : {}),
        ...(location.coords.speed !== null &&
        Number.isFinite(location.coords.speed) &&
        location.coords.speed >= 0
          ? { speedMps: location.coords.speed }
          : {}),
      };
      onSample(sample);
    },
  );

  return subscription;
}
