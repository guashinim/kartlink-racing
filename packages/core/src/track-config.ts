import { invertCalibratedGate } from './gate-calibrator';
import type {
  CalibratedGate,
  SessionDirection,
  TrackConfiguration,
  TrackLayout,
  TrackVariant,
} from './types';

function ensureGateRole(gate: CalibratedGate, role: 'FINISH_LINE' | 'SECTOR_1_SPLIT'): CalibratedGate {
  return {
    ...gate,
    role,
  };
}

/**
 * Resolve a configuração ativa de uma sessão a partir da definição geométrica base
 * de uma variante (`TrackVariant`) e do sentido escolhido (`CLOCKWISE` | `COUNTER_CLOCKWISE`).
 *
 * Comportamento garantido:
 * - Quando `direction === variant.baseDirection`: mantém o `validDirection` original de
 *   `FINISH_LINE` e `SECTOR_1_SPLIT`.
 * - Quando `direction !== variant.baseDirection`: inverte automaticamente o `validDirection`
 *   (e a orientação esquerda/direita `p1`–`p2`) de ambos os pórticos, sem exigir coordenadas
 *   duplicadas.
 * - Em ambos os sentidos, o trecho de `FINISH_LINE` até `SECTOR_1_SPLIT` é registrado como
 *   **Setor 1 (S1)** e o retorno de `SECTOR_1_SPLIT` até `FINISH_LINE` como **Setor 2 (S2)**.
 */
export function resolveTrackSessionConfig(
  variant: TrackVariant,
  direction: SessionDirection,
): TrackConfiguration {
  const isInverted = direction !== variant.baseDirection;

  const baseFinishLine = ensureGateRole(variant.finishLine, 'FINISH_LINE');
  const baseSector1Split = ensureGateRole(variant.sector1Split, 'SECTOR_1_SPLIT');

  const finishLine = isInverted ? invertCalibratedGate(baseFinishLine) : { ...baseFinishLine };
  const sector1Split = isInverted
    ? invertCalibratedGate(baseSector1Split)
    : { ...baseSector1Split };

  const directionSlug = direction === 'CLOCKWISE' ? 'cw' : 'ccw';
  const directionLabel = direction === 'CLOCKWISE' ? 'Horário' : 'Anti-horário';

  return {
    id: `${variant.id}:${directionSlug}`,
    name: `${variant.name} (${directionLabel})`,
    venue: variant.venue,
    layoutCode: variant.layoutCode,
    variantId: variant.id,
    variantName: variant.name,
    baseDirection: variant.baseDirection,
    direction,
    isInverted,
    origin: { ...variant.origin },
    finishLine,
    sector1Split,
    gates: {
      FINISH_LINE: finishLine,
      SECTOR_1_SPLIT: sector1Split,
    },
    boundingBox: { ...variant.boundingBox },
    gateToleranceMeters: variant.gateToleranceMeters,
    minSectorTimeMs: variant.minSectorTimeMs,
    minLapTimeMs: variant.minLapTimeMs,
  };
}

/**
 * Type guard para diferenciar `TrackConfiguration` (Fase 1.5) de `TrackLayout` (Fase 1).
 */
export function isTrackConfiguration(
  track: TrackLayout | TrackConfiguration,
): track is TrackConfiguration {
  return 'gates' in track && 'variantId' in track;
}

/**
 * Converte uma `TrackConfiguration` já resolvida em um `TrackLayout` compatível com
 * qualquer consumidor legado da Fase 1. Como os pórticos já possuem `validDirection` e
 * `pointA`/`pointB` ajustados para o sentido ativo, `direction` é marcado como `'normal'`
 * para evitar inversão duplicada.
 */
export function toTrackLayout(config: TrackConfiguration): TrackLayout {
  return {
    id: config.id,
    name: config.name,
    venue: config.venue,
    layoutCode: config.layoutCode,
    direction: 'normal',
    origin: config.origin,
    startFinishLine: config.finishLine,
    sectorSplitLine: config.sector1Split,
    boundingBox: config.boundingBox,
    gateToleranceMeters: config.gateToleranceMeters,
    minSectorTimeMs: config.minSectorTimeMs,
    minLapTimeMs: config.minLapTimeMs,
  };
}
