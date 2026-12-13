import { describe, expect, it } from 'vitest';
import {
  EARTH_RADIUS_METERS,
  KARTLINK_CORE_VERSION,
  RBC_RACING_MAIN_NORMAL,
  RBC_RACING_MAIN_REVERSE,
  TimingEngine,
  estimatePace,
  projectEndurance,
  withTrackDirection,
  type GeoCoordinate,
  type GpsSample,
} from './index';

const DEG_TO_RAD = Math.PI / 180;

function offsetMeters(origin: GeoCoordinate, eastMeters: number, northMeters: number): GeoCoordinate {
  const lat = origin.lat + (northMeters / EARTH_RADIUS_METERS) / DEG_TO_RAD;
  const lon =
    origin.lon +
    (eastMeters / (EARTH_RADIUS_METERS * Math.cos(origin.lat * DEG_TO_RAD))) / DEG_TO_RAD;
  return { lat, lon };
}

describe('@kartlink/core integração ponta a ponta', () => {
  it('exporta versão e presets do Kartódromo RBC Racing (normal e invertido)', () => {
    expect(KARTLINK_CORE_VERSION).toBe('0.1.0');
    expect(RBC_RACING_MAIN_NORMAL.direction).toBe('normal');
    expect(RBC_RACING_MAIN_REVERSE.direction).toBe('reverse');
    expect(RBC_RACING_MAIN_REVERSE.id).toBe('rbc-racing-main-reverse');
    expect(withTrackDirection(RBC_RACING_MAIN_REVERSE, 'normal').id).toBe(
      'rbc-racing-main-normal',
    );
  });

  it('conecta fluxo GPS -> TimingEngine -> estimatePace -> projectEndurance', () => {
    const layout = RBC_RACING_MAIN_NORMAL;
    const engine = new TimingEngine(layout);

    // Simula 4 voltas completas cruzando startFinishLine e sectorSplitLine do preset RBC Racing
    const sfCenter: GeoCoordinate = {
      lat: (layout.startFinishLine.pointA.lat + layout.startFinishLine.pointB.lat) / 2,
      lon: (layout.startFinishLine.pointA.lon + layout.startFinishLine.pointB.lon) / 2,
    };
    const splitCenter: GeoCoordinate = {
      lat: (layout.sectorSplitLine.pointA.lat + layout.sectorSplitLine.pointB.lat) / 2,
      lon: (layout.sectorSplitLine.pointA.lon + layout.sectorSplitLine.pointB.lon) / 2,
    };

    // Na reta principal (pointA Oeste -> pointB Leste), normal aponta para Norte (+y).
    // No sectorSplitLine (pointA Leste -> pointB Oeste), normal aponta para Sul (-y).
    const samples: GpsSample[] = [];
    const lapSpecMs = [
      { s1: 24_000, s2: 26_000 }, // 50.0 s
      { s1: 23_700, s2: 25_800 }, // 49.5 s
      { s1: 23_500, s2: 25_500 }, // 49.0 s
      { s1: 23_200, s2: 25_300 }, // 48.5 s
    ];

    let t = 10_000;
    // Aproximação e largada exata em t = 10_500 ms
    samples.push({ ...offsetMeters(sfCenter, 0, -10), timestampMs: t });
    samples.push({ ...offsetMeters(sfCenter, 0, 10), timestampMs: t + 1_000 });
    t += 500; // timestamp exato da largada = 10_500 ms

    for (const lap of lapSpecMs) {
      const splitTime = t + lap.s1;
      // Cruza sectorSplitLine no sentido Sul (-y) exatamente em splitTime
      samples.push({ ...offsetMeters(splitCenter, 0, 10), timestampMs: splitTime - 500 });
      samples.push({ ...offsetMeters(splitCenter, 0, -10), timestampMs: splitTime + 500 });

      const finishTime = splitTime + lap.s2;
      // Cruza startFinishLine no sentido Norte (+y) exatamente em finishTime
      samples.push({ ...offsetMeters(sfCenter, 0, -10), timestampMs: finishTime - 500 });
      samples.push({ ...offsetMeters(sfCenter, 0, 10), timestampMs: finishTime + 500 });

      t = finishTime;
    }

    const { snapshot } = engine.processSamples(samples);
    expect(snapshot.completedLaps).toHaveLength(4);
    expect(snapshot.bestLapMs).toBeCloseTo(48_500, 1);
    expect(snapshot.theoreticalBestLapMs).toBeCloseTo(48_500, 1);

    const pace = estimatePace(snapshot.completedLaps, { windowSize: 4 });
    expect(pace).not.toBeNull();
    expect(pace!.meanLapTimeMs).toBeCloseTo(49_250, 1);
    expect(pace!.slopeMsPerLap).toBeCloseTo(-500, 1);
    expect(pace!.trend).toBe('improving');

    // Projeção para os próximos 15 minutos de stint (900_000 ms)
    const projection = projectEndurance(pace!, {
      remainingDurationMs: 900_000,
      targetLaps: 18,
    });
    expect(projection.projectedCompleteLapsMean).toBe(18);
    expect(projection.projectedCompleteLapsWithTrend).toBeGreaterThanOrEqual(18);
    expect(projection.projectedDurationForTargetLapsMs).toBeCloseTo(18 * 49_250, 0);
  });
});
