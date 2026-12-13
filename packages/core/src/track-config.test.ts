import { describe, expect, it } from 'vitest';
import {
  RBC_RACING_TRACK,
  RBC_TRACADO_1,
  RBC_TRACADO_1_CLOCKWISE,
  RBC_TRACADO_1_COUNTER_CLOCKWISE,
  RBC_TRACADO_2,
  RBC_TRACADO_2_CLOCKWISE,
  RBC_TRACADO_2_COUNTER_CLOCKWISE,
} from './fixtures/rbc-racing';
import { createGateFromCenterPoint } from './gate-calibrator';
import { distanceMeters, dot2D, unprojectFromLocalMeters } from './geometry';
import { TimingEngine } from './timingEngine';
import { resolveTrackSessionConfig } from './track-config';
import type { GeoPoint, GpsSample, SessionDirection, TrackConfiguration, TrackVariant } from './types';

/**
 * Gera um fluxo sintético de GPS para uma variante calibrada (`TrackConfiguration`),
 * cruzando `FINISH_LINE` e `SECTOR_1_SPLIT` no sentido desejado (horário ou anti-horário)
 * para tempos de S1 e S2 especificados.
 */
function generateGateCrossingSamples(
  config: TrackConfiguration,
  travelDirection: SessionDirection,
  laps: ReadonlyArray<{ readonly s1Ms: number; readonly s2Ms: number }>,
  startCrossingMs = 5_400,
): GpsSample[] {
  // Vetores unitários de deslocamento do kart ao cruzar cada pórtico no sentido `travelDirection`
  const directionSign = travelDirection === config.direction ? 1 : -1;
  const finishVec = {
    x: directionSign * config.finishLine.validDirection.x,
    y: directionSign * config.finishLine.validDirection.y,
  };
  const splitVec = {
    x: directionSign * config.sector1Split.validDirection.x,
    y: directionSign * config.sector1Split.validDirection.y,
  };

  const samples: GpsSample[] = [];
  const halfStepMeters = 10; // ±10 m em 1 s -> velocidade 20 m/s, cruzamento exato em alpha = 0.5

  const pushCrossingPair = (
    center: GeoPoint,
    vec: { x: number; y: number },
    exactCrossingMs: number,
  ) => {
    const before = unprojectFromLocalMeters(
      { x: -halfStepMeters * vec.x, y: -halfStepMeters * vec.y },
      center,
    );
    const after = unprojectFromLocalMeters(
      { x: halfStepMeters * vec.x, y: halfStepMeters * vec.y },
      center,
    );
    samples.push({ ...before, timestampMs: exactCrossingMs - 500 });
    samples.push({ ...after, timestampMs: exactCrossingMs + 500 });
  };

  let currentTimeMs = startCrossingMs;
  pushCrossingPair(config.finishLine.center, finishVec, currentTimeMs);

  for (const lap of laps) {
    const splitCrossingMs = currentTimeMs + lap.s1Ms;
    pushCrossingPair(config.sector1Split.center, splitVec, splitCrossingMs);

    const finishCrossingMs = splitCrossingMs + lap.s2Ms;
    pushCrossingPair(config.finishLine.center, finishVec, finishCrossingMs);

    currentTimeMs = finishCrossingMs;
  }

  return samples;
}

describe('track-config — múltiplos traçados e inversão CLOCKWISE / COUNTER_CLOCKWISE', () => {
  // Variante única com arcos físicos assimétricos:
  // - Arco A (da chegada até o pórtico intermediário no sentido horário): 20.000 ms
  // - Arco B (do pórtico intermediário de volta à chegada no sentido horário): 28.000 ms
  const origin: GeoPoint = { lat: -19.7495, lon: -43.9385 };
  const asymmetricVariant: TrackVariant = {
    id: 'test-asymmetric-variant',
    name: 'Variante Assimétrica de Teste',
    venue: 'Kartódromo de Teste',
    layoutCode: 'ASYM',
    baseDirection: 'CLOCKWISE',
    origin,
    finishLine: createGateFromCenterPoint(origin, 0, 8, {
      id: 'asym-finish',
      role: 'FINISH_LINE',
    }),
    sector1Split: createGateFromCenterPoint(
      unprojectFromLocalMeters({ x: 200, y: 50 }, origin),
      180,
      8,
      {
        id: 'asym-split',
        role: 'SECTOR_1_SPLIT',
      },
    ),
    boundingBox: {
      minLat: -19.752,
      maxLat: -19.747,
      minLon: -43.941,
      maxLon: -43.935,
    },
    gateToleranceMeters: 2,
    minSectorTimeMs: 5_000,
    minLapTimeMs: 15_000,
  };

  it('resolveTrackSessionConfig mantém vetores em CLOCKWISE e inverte automaticamente em COUNTER_CLOCKWISE', () => {
    const cw = resolveTrackSessionConfig(asymmetricVariant, 'CLOCKWISE');
    const ccw = resolveTrackSessionConfig(asymmetricVariant, 'COUNTER_CLOCKWISE');

    expect(cw.direction).toBe('CLOCKWISE');
    expect(cw.isInverted).toBe(false);
    expect(ccw.direction).toBe('COUNTER_CLOCKWISE');
    expect(ccw.isInverted).toBe(true);

    // Vetores validDirection de ambos os pórticos são exatamente opostos (produto escalar = -1)
    expect(dot2D(cw.gates.FINISH_LINE.validDirection, ccw.gates.FINISH_LINE.validDirection)).toBeCloseTo(
      -1,
      6,
    );
    expect(
      dot2D(cw.gates.SECTOR_1_SPLIT.validDirection, ccw.gates.SECTOR_1_SPLIT.validDirection),
    ).toBeCloseTo(-1, 6);

    // A definição base da variante permanece imutável
    expect(asymmetricVariant.finishLine.headingDeg).toBe(0);
    expect(asymmetricVariant.sector1Split.headingDeg).toBe(180);
    expect(ccw.gates.FINISH_LINE.headingDeg).toBe(180);
    expect(ccw.gates.SECTOR_1_SPLIT.headingDeg).toBe(0);
  });

  it('cronometra S1 e S2 corretamente na mesma variante rodando em CLOCKWISE', () => {
    const cwConfig = resolveTrackSessionConfig(asymmetricVariant, 'CLOCKWISE');
    const engine = new TimingEngine(cwConfig);

    // Em CLOCKWISE: Arco A = S1 (20.250 s / 19.900 s), Arco B = S2 (28.150 s / 27.800 s)
    const samples = generateGateCrossingSamples(cwConfig, 'CLOCKWISE', [
      { s1Ms: 20_250, s2Ms: 28_150 },
      { s1Ms: 19_900, s2Ms: 27_800 },
    ]);

    const { snapshot } = engine.processSamples(samples);

    expect(snapshot.sessionDirection).toBe('CLOCKWISE');
    expect(snapshot.direction).toBe('normal');
    expect(snapshot.completedLaps).toHaveLength(2);

    expect(snapshot.completedLaps[0]!.sector1Ms).toBeCloseTo(20_250, 1);
    expect(snapshot.completedLaps[0]!.sector2Ms).toBeCloseTo(28_150, 1);
    expect(snapshot.completedLaps[0]!.lapTimeMs).toBeCloseTo(48_400, 1);

    expect(snapshot.completedLaps[1]!.sector1Ms).toBeCloseTo(19_900, 1);
    expect(snapshot.completedLaps[1]!.sector2Ms).toBeCloseTo(27_800, 1);
    expect(snapshot.completedLaps[1]!.lapTimeMs).toBeCloseTo(47_700, 1);
    expect(snapshot.theoreticalBestLapMs).toBeCloseTo(47_700, 1);
  });

  it('cronometra S1 e S2 na ordem inversa na mesma variante em COUNTER_CLOCKWISE e rejeita sentido contrário', () => {
    const ccwConfig = resolveTrackSessionConfig(asymmetricVariant, 'COUNTER_CLOCKWISE');

    // 1) Piloto rodando no sentido COUNTER_CLOCKWISE (correto para a sessão):
    //    Agora o primeiro trecho após a chegada é o Arco B (28 s -> S1!) e o retorno é o Arco A (20 s -> S2!)
    const validSamples = generateGateCrossingSamples(ccwConfig, 'COUNTER_CLOCKWISE', [
      { s1Ms: 28_150, s2Ms: 20_250 },
      { s1Ms: 27_600, s2Ms: 20_100 },
    ]);
    const validEngine = new TimingEngine(ccwConfig);
    const validResult = validEngine.processSamples(validSamples);

    expect(validResult.snapshot.sessionDirection).toBe('COUNTER_CLOCKWISE');
    expect(validResult.snapshot.direction).toBe('reverse');
    expect(validResult.snapshot.completedLaps).toHaveLength(2);

    expect(validResult.snapshot.completedLaps[0]!.sector1Ms).toBeCloseTo(28_150, 1);
    expect(validResult.snapshot.completedLaps[0]!.sector2Ms).toBeCloseTo(20_250, 1);
    expect(validResult.snapshot.completedLaps[0]!.lapTimeMs).toBeCloseTo(48_400, 1);

    expect(validResult.snapshot.completedLaps[1]!.sector1Ms).toBeCloseTo(27_600, 1);
    expect(validResult.snapshot.completedLaps[1]!.sector2Ms).toBeCloseTo(20_100, 1);
    expect(validResult.snapshot.completedLaps[1]!.lapTimeMs).toBeCloseTo(47_700, 1);

    // 2) Piloto rodando no sentido CLOCKWISE (sentido contrário!) -> todos os cruzamentos devem ser rejeitados
    const wrongDirectionSamples = generateGateCrossingSamples(ccwConfig, 'CLOCKWISE', [
      { s1Ms: 20_000, s2Ms: 28_000 },
    ]);
    const wrongEngine = new TimingEngine(ccwConfig);
    const wrongResult = wrongEngine.processSamples(wrongDirectionSamples);

    expect(wrongResult.events).toHaveLength(0);
    expect(wrongResult.snapshot.phase).toBe('WAITING_START');
    expect(wrongResult.snapshot.completedLaps).toHaveLength(0);
  });

  it('valida fixtures do Kartódromo RBC Racing (Traçado 1 e Traçado 2) em ambos os sentidos', () => {
    expect(RBC_RACING_TRACK.variants).toHaveLength(2);
    expect(RBC_RACING_TRACK.variants[0]!.id).toBe(RBC_TRACADO_1.id);
    expect(RBC_RACING_TRACK.variants[1]!.id).toBe(RBC_TRACADO_2.id);

    // Confirma largura de 16 m em todos os pórticos calibrados das duas variantes
    for (const variant of RBC_RACING_TRACK.variants) {
      expect(distanceMeters(variant.finishLine.p1, variant.finishLine.p2)).toBeCloseTo(16, 4);
      expect(distanceMeters(variant.sector1Split.p1, variant.sector1Split.p2)).toBeCloseTo(16, 4);
    }

    // Executa simulações em todas as 4 combinações (2 traçados x 2 sentidos)
    const configs: readonly TrackConfiguration[] = [
      RBC_TRACADO_1_CLOCKWISE,
      RBC_TRACADO_1_COUNTER_CLOCKWISE,
      RBC_TRACADO_2_CLOCKWISE,
      RBC_TRACADO_2_COUNTER_CLOCKWISE,
    ];

    for (const config of configs) {
      const engine = new TimingEngine(config);
      const validSamples = generateGateCrossingSamples(config, config.direction, [
        { s1Ms: 23_400, s2Ms: 25_600 },
      ]);
      const { snapshot } = engine.processSamples(validSamples);

      expect(snapshot.sessionDirection).toBe(config.direction);
      expect(snapshot.completedLaps).toHaveLength(1);
      expect(snapshot.completedLaps[0]!.sector1Ms).toBeCloseTo(23_400, 1);
      expect(snapshot.completedLaps[0]!.sector2Ms).toBeCloseTo(25_600, 1);
      expect(snapshot.completedLaps[0]!.lapTimeMs).toBeCloseTo(49_000, 1);

      // Rejeita sentido oposto na mesma configuração
      const opposite: SessionDirection =
        config.direction === 'CLOCKWISE' ? 'COUNTER_CLOCKWISE' : 'CLOCKWISE';
      const oppositeEngine = new TimingEngine(config);
      const wrongSamples = generateGateCrossingSamples(config, opposite, [
        { s1Ms: 23_400, s2Ms: 25_600 },
      ]);
      expect(oppositeEngine.processSamples(wrongSamples).snapshot.completedLaps).toHaveLength(0);
    }
  });
});
