import { describe, expect, it } from 'vitest';
import { EARTH_RADIUS_METERS } from './geometry';
import { TimingEngine } from './timingEngine';
import { withTrackDirection } from './tracks/rbcRacing';
import type { GeoCoordinate, GpsSample, TrackLayout } from './types';

const DEG_TO_RAD = Math.PI / 180;

function offsetMeters(origin: GeoCoordinate, eastMeters: number, northMeters: number): GeoCoordinate {
  const lat = origin.lat + (northMeters / EARTH_RADIUS_METERS) / DEG_TO_RAD;
  const lon =
    origin.lon +
    (eastMeters / (EARTH_RADIUS_METERS * Math.cos(origin.lat * DEG_TO_RAD))) / DEG_TO_RAD;
  return { lat, lon };
}

/**
 * Cria um circuito retangular sintético fechado de 800 m (200 m x 200 m):
 * - Origem (0, 0) no centro da reta de largada/chegada (lado Oeste, x = 0, indo para o Norte).
 * - Reta Oeste: (0, -100) -> (0, +100), com pórtico de largada/chegada em y = 0.
 * - Reta Norte: (0, +100) -> (+200, +100).
 * - Reta Leste: (+200, +100) -> (+200, -100), com pórtico S1/S2 em y = 0 (indo para o Sul).
 * - Reta Sul:   (+200, -100) -> (0, -100).
 *
 * No sentido NORMAL (horário):
 * - Largada/Chegada em (0, 0) indo para +y (Norte): pointA = (-10, 0), pointB = (+10, 0).
 * - Pórtico S1/S2 em (200, 0) indo para -y (Sul): pointA = (210, 0) [esquerda], pointB = (190, 0) [direita].
 */
function createSyntheticTrack(direction: 'normal' | 'reverse' = 'normal'): TrackLayout {
  const origin: GeoCoordinate = { lat: -19.7495, lon: -43.9385 };
  const base: TrackLayout = {
    id: 'synthetic-oval-normal',
    name: 'Circuito Sintético (Normal)',
    venue: 'Ambiente de Teste',
    layoutCode: 'TEST',
    direction: 'normal',
    origin,
    startFinishLine: {
      id: 'sf',
      name: 'Largada/Chegada',
      pointA: offsetMeters(origin, -10, 0),
      pointB: offsetMeters(origin, 10, 0),
    },
    sectorSplitLine: {
      id: 's1-s2',
      name: 'Setor 1 / Setor 2',
      pointA: offsetMeters(origin, 210, 0),
      pointB: offsetMeters(origin, 190, 0),
    },
    boundingBox: {
      minLat: offsetMeters(origin, 0, -120).lat,
      maxLat: offsetMeters(origin, 0, 120).lat,
      minLon: offsetMeters(origin, -30, 0).lon,
      maxLon: offsetMeters(origin, 230, 0).lon,
    },
    gateToleranceMeters: 2,
    minSectorTimeMs: 5_000,
    minLapTimeMs: 15_000,
  };

  return withTrackDirection(base, direction);
}

/**
 * Converte uma distância acumulada ao longo do perímetro (0..800 m, partindo da linha de chegada
 * no sentido normal horário) em coordenadas (eastMeters, northMeters).
 */
function positionOnTrackPerimeter(distanceAlongLoopMeters: number): { x: number; y: number } {
  const perimeter = 800;
  const s = ((distanceAlongLoopMeters % perimeter) + perimeter) % perimeter;

  if (s < 100) {
    // (0, 0) -> (0, +100)
    return { x: 0, y: s };
  }
  if (s < 300) {
    // (0, +100) -> (+200, +100)
    return { x: s - 100, y: 100 };
  }
  if (s < 500) {
    // (+200, +100) -> (+200, -100), cruza o pórtico S1/S2 exatamente em s = 400 m (y = 0)
    return { x: 200, y: 100 - (s - 300) };
  }
  if (s < 700) {
    // (+200, -100) -> (0, -100)
    return { x: 200 - (s - 500), y: -100 };
  }
  // (0, -100) -> (0, 0), fecha a volta exatamente em s = 800 m (y = 0)
  return { x: 0, y: -100 + (s - 700) };
}

interface SyntheticLapSpec {
  readonly sector1Ms: number;
  readonly sector2Ms: number;
}

/**
 * Gera uma trajetória GPS sintética contínua (ex.: 1 Hz) com tempos de S1 e S2 exatamente
 * conhecidos, garantindo que os cruzamentos ocorram em frações sub-segundo entre amostras!
 */
function generateSyntheticSession(
  origin: GeoCoordinate,
  laps: readonly SyntheticLapSpec[],
  options: {
    readonly sampleIntervalMs?: number;
    readonly startCrossingMs?: number;
    readonly direction?: 'normal' | 'reverse';
  } = {},
): GpsSample[] {
  const { sampleIntervalMs = 1_000, startCrossingMs = 2_400, direction = 'normal' } = options;
  const sign = direction === 'normal' ? 1 : -1;

  // Define marcos (tempo absoluto -> distância acumulada orientada em metros):
  // Cada setor tem 400 m. Em uma zona de reta de ±30 m em torno de cada pórtico (velocidade
  // constante de 20 m/s = 1.5 s antes e 1.5 s depois), garantimos velocidade constante durante
  // o intervalo de amostragem GPS de 1 Hz que cruza a linha — exatamente como ocorre em uma reta real.
  const gateZoneDist = 30;
  const gateZoneTimeMs = 1_500; // 30 m a 20 m/s

  const keyframes: Array<{ t: number; s: number }> = [
    { t: 0, s: sign * (-gateZoneDist - ((startCrossingMs - gateZoneTimeMs) / 1000) * 20) },
    { t: startCrossingMs - gateZoneTimeMs, s: sign * -gateZoneDist },
    { t: startCrossingMs + gateZoneTimeMs, s: sign * gateZoneDist },
  ];

  let currentTime = startCrossingMs;
  let currentDist = 0;

  for (const lap of laps) {
    // Fim da zona do pórtico S1/S2
    const splitTime = currentTime + lap.sector1Ms;
    const splitDist = currentDist + sign * 400;
    keyframes.push({ t: splitTime - gateZoneTimeMs, s: splitDist - sign * gateZoneDist });
    keyframes.push({ t: splitTime + gateZoneTimeMs, s: splitDist + sign * gateZoneDist });

    // Fim da zona do pórtico de chegada
    const finishTime = splitTime + lap.sector2Ms;
    const finishDist = splitDist + sign * 400;
    keyframes.push({ t: finishTime - gateZoneTimeMs, s: finishDist - sign * gateZoneDist });
    keyframes.push({ t: finishTime + gateZoneTimeMs, s: finishDist + sign * gateZoneDist });

    currentTime = finishTime;
    currentDist = finishDist;
  }

  // Trecho extra após o último cruzamento
  keyframes.push({
    t: currentTime + gateZoneTimeMs + 1_000,
    s: currentDist + sign * (gateZoneDist + 20),
  });

  const totalDuration = keyframes[keyframes.length - 1]!.t;
  const samples: GpsSample[] = [];

  for (let t = 0; t <= totalDuration; t += sampleIntervalMs) {
    // Encontra o segmento de keyframe que contém t
    let segIndex = 0;
    while (segIndex < keyframes.length - 2 && keyframes[segIndex + 1]!.t < t) {
      segIndex += 1;
    }

    const k0 = keyframes[segIndex]!;
    const k1 = keyframes[segIndex + 1]!;
    const frac = k1.t === k0.t ? 0 : (t - k0.t) / (k1.t - k0.t);
    const s = k0.s + frac * (k1.s - k0.s);
    const pt = positionOnTrackPerimeter(s);
    const coord = offsetMeters(origin, pt.x, pt.y);

    samples.push({
      lat: coord.lat,
      lon: coord.lon,
      timestampMs: t,
      accuracyMeters: 1.5,
    });
  }

  return samples;
}

describe('TimingEngine — máquina de estados de voltas e 2 setores', () => {
  it('cronometra voltas consecutivas, S1/S2, deltas e volta teórica ideal com GPS 1 Hz', () => {
    const track = createSyntheticTrack('normal');
    const engine = new TimingEngine(track);

    const plannedLaps: SyntheticLapSpec[] = [
      { sector1Ms: 22_400, sector2Ms: 25_600 }, // Volta 1: 48.000 s (melhor inicial)
      { sector1Ms: 21_850, sector2Ms: 26_350 }, // Volta 2: 48.200 s (melhor S1! delta +200 ms)
      { sector1Ms: 22_100, sector2Ms: 25_150 }, // Volta 3: 47.250 s (melhor S2 e melhor volta! delta -750 ms)
    ];

    const samples = generateSyntheticSession(track.origin, plannedLaps, {
      sampleIntervalMs: 1_000,
      startCrossingMs: 2_350, // fração sub-segundo proposital
      direction: 'normal',
    });

    const { events, snapshot } = engine.processSamples(samples);

    expect(snapshot.phase).toBe('IN_SECTOR_1');
    expect(snapshot.currentLapNumber).toBe(4);
    expect(snapshot.completedLaps).toHaveLength(3);

    const [lap1, lap2, lap3] = snapshot.completedLaps;

    // Volta 1
    expect(lap1!.lapNumber).toBe(1);
    expect(lap1!.sector1Ms).toBeCloseTo(22_400, 0);
    expect(lap1!.sector2Ms).toBeCloseTo(25_600, 0);
    expect(lap1!.lapTimeMs).toBeCloseTo(48_000, 0);
    expect(lap1!.deltaToPreviousBestMs).toBeNull();
    expect(lap1!.isSessionBest).toBe(true);
    expect(lap1!.isCompleteSectors).toBe(true);

    // Volta 2 (melhor S1, volta total +200 ms mais lenta)
    expect(lap2!.lapNumber).toBe(2);
    expect(lap2!.sector1Ms).toBeCloseTo(21_850, 0);
    expect(lap2!.sector2Ms).toBeCloseTo(26_350, 0);
    expect(lap2!.lapTimeMs).toBeCloseTo(48_200, 0);
    expect(lap2!.deltaToPreviousBestMs).toBeCloseTo(200, 0);
    expect(lap2!.isSessionBest).toBe(false);

    // Volta 3 (melhor S2 e melhor volta total, -750 ms sobre os 48.000 s anteriores)
    expect(lap3!.lapNumber).toBe(3);
    expect(lap3!.sector1Ms).toBeCloseTo(22_100, 0);
    expect(lap3!.sector2Ms).toBeCloseTo(25_150, 0);
    expect(lap3!.lapTimeMs).toBeCloseTo(47_250, 0);
    expect(lap3!.deltaToPreviousBestMs).toBeCloseTo(-750, 0);
    expect(lap3!.isSessionBest).toBe(true);

    // Melhores marcas e volta teórica ideal (21.850 + 25.150 = 47.000 s)
    expect(snapshot.bestLapMs).toBeCloseTo(47_250, 0);
    expect(snapshot.bestSector1Ms).toBeCloseTo(21_850, 0);
    expect(snapshot.bestSector2Ms).toBeCloseTo(25_150, 0);
    expect(snapshot.theoreticalBestLapMs).toBeCloseTo(47_000, 0);

    // Eventos emitidos: 1 LAP_STARTED + 3 SECTOR_1_COMPLETED + 3 LAP_COMPLETED = 7
    expect(events.filter((e) => e.type === 'LAP_STARTED')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'SECTOR_1_COMPLETED')).toHaveLength(3);
    expect(events.filter((e) => e.type === 'LAP_COMPLETED')).toHaveLength(3);
  });

  it('funciona no sentido invertido e ignora voltas no sentido errado', () => {
    const reverseTrack = createSyntheticTrack('reverse');

    // Piloto andando no sentido NORMAL dentro de um layout REVERSE -> deve ser completamente ignorado
    const wrongDirectionSamples = generateSyntheticSession(
      reverseTrack.origin,
      [{ sector1Ms: 22_000, sector2Ms: 24_000 }],
      { direction: 'normal' },
    );
    const wrongEngine = new TimingEngine(reverseTrack);
    const wrongResult = wrongEngine.processSamples(wrongDirectionSamples);

    expect(wrongResult.snapshot.phase).toBe('WAITING_START');
    expect(wrongResult.snapshot.completedLaps).toHaveLength(0);
    expect(wrongResult.events).toHaveLength(0);

    // Piloto andando no sentido REVERSE dentro do layout REVERSE -> cronometra normalmente
    const rightDirectionSamples = generateSyntheticSession(
      reverseTrack.origin,
      [
        { sector1Ms: 23_250, sector2Ms: 24_750 },
        { sector1Ms: 22_900, sector2Ms: 24_100 },
      ],
      { direction: 'reverse', startCrossingMs: 2_600 },
    );
    const rightEngine = new TimingEngine(reverseTrack);
    const rightResult = rightEngine.processSamples(rightDirectionSamples);

    expect(rightResult.snapshot.completedLaps).toHaveLength(2);
    expect(rightResult.snapshot.completedLaps[0]!.lapTimeMs).toBeCloseTo(48_000, 0);
    expect(rightResult.snapshot.completedLaps[1]!.sector1Ms).toBeCloseTo(22_900, 0);
    expect(rightResult.snapshot.completedLaps[1]!.sector2Ms).toBeCloseTo(24_100, 0);
    expect(rightResult.snapshot.bestLapMs).toBeCloseTo(47_000, 0);
  });

  it('não dispara volta duplicada quando uma amostra GPS cai exatamente sobre o pórtico', () => {
    const track = createSyntheticTrack('normal');
    const engine = new TimingEngine(track);

    // Ponto cai exatamente em y = 0 (alpha = 1 no primeiro segmento e alpha = 0 no segundo)
    const samples: GpsSample[] = [
      { ...offsetMeters(track.origin, 0, -10), timestampMs: 1_000 },
      { ...offsetMeters(track.origin, 0, 0), timestampMs: 2_000 },
      { ...offsetMeters(track.origin, 0, 10), timestampMs: 3_000 },
    ];

    const { events, snapshot } = engine.processSamples(samples);
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe('LAP_STARTED');
    expect(snapshot.phase).toBe('IN_SECTOR_1');
    expect(snapshot.currentLapNumber).toBe(1);
    expect(snapshot.completedLaps).toHaveLength(0);
  });

  it('recupera a cronometragem de volta se houver perda de sinal GPS no pórtico intermediário', () => {
    const track = createSyntheticTrack('normal');
    const engine = new TimingEngine(track);

    // Simula cruzamento da largada em t = 1_500 ms e nova passagem na chegada em t = 49_500 ms
    // sem amostras cruzando o pórtico S1/S2 no meio.
    const samples: GpsSample[] = [
      { ...offsetMeters(track.origin, 0, -10), timestampMs: 1_000 },
      { ...offsetMeters(track.origin, 0, 10), timestampMs: 2_000 }, // cruza largada em 1_500 ms
      { ...offsetMeters(track.origin, 0, -10), timestampMs: 49_000 },
      { ...offsetMeters(track.origin, 0, 10), timestampMs: 50_000 }, // cruza chegada em 49_500 ms
    ];

    const { snapshot } = engine.processSamples(samples);

    expect(snapshot.completedLaps).toHaveLength(1);
    expect(snapshot.completedLaps[0]!.lapTimeMs).toBeCloseTo(48_000, 0);
    expect(snapshot.completedLaps[0]!.isCompleteSectors).toBe(false);
    expect(snapshot.completedLaps[0]!.sector1Ms).toBeNull();
    expect(snapshot.completedLaps[0]!.sector2Ms).toBeNull();
    expect(snapshot.theoreticalBestLapMs).toBeNull();
    expect(snapshot.phase).toBe('IN_SECTOR_1');
    expect(snapshot.currentLapNumber).toBe(2);
  });

  it('descarta amostras fora de ordem, imprecisas ou fora do bounding box e permite reset()', () => {
    const track = createSyntheticTrack('normal');
    const engine = new TimingEngine(track, {
      enforceBoundingBox: true,
      maxAccuracyMeters: 5,
    });

    const valid1 = engine.processSample({
      ...offsetMeters(track.origin, 0, -10),
      timestampMs: 1_000,
      accuracyMeters: 2,
    });
    expect(valid1.accepted).toBe(true);

    // Timestamp regressivo -> rejeitado
    const outOfOrder = engine.processSample({
      ...offsetMeters(track.origin, 0, 10),
      timestampMs: 900,
      accuracyMeters: 2,
    });
    expect(outOfOrder.accepted).toBe(false);

    // Precisão ruim (12 m > 5 m) -> rejeitado
    const lowAccuracy = engine.processSample({
      ...offsetMeters(track.origin, 0, 10),
      timestampMs: 2_000,
      accuracyMeters: 12,
    });
    expect(lowAccuracy.accepted).toBe(false);

    // Fora do bounding box -> rejeitado
    const outOfBounds = engine.processSample({
      ...offsetMeters(track.origin, 500, 500),
      timestampMs: 2_500,
      accuracyMeters: 1,
    });
    expect(outOfBounds.accepted).toBe(false);

    // Cruzamento válido -> aceito
    const valid2 = engine.processSample({
      ...offsetMeters(track.origin, 0, 10),
      timestampMs: 3_000,
      accuracyMeters: 2,
    });
    expect(valid2.accepted).toBe(true);
    expect(valid2.snapshot.phase).toBe('IN_SECTOR_1');

    // Reset limpa toda a sessão
    engine.reset();
    const afterReset = engine.getSnapshot();
    expect(afterReset.phase).toBe('WAITING_START');
    expect(afterReset.currentLapNumber).toBe(0);
    expect(afterReset.completedLaps).toHaveLength(0);
  });
});
