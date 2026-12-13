import { createGateFromCenterPoint } from '../gate-calibrator';
import { resolveTrackSessionConfig } from '../track-config';
import type { TrackConfiguration, TrackDefinition, TrackVariant } from '../types';

/**
 * Catálogo inicial de variantes do Kartódromo RBC Racing (Vespasiano/MG).
 *
 * Todas as variantes abaixo são calibradas com `createGateFromCenterPoint` a partir de
 * pontos centrais de referência na região do kartódromo, mantendo o sentido base em
 * `'CLOCKWISE'`. Para operar no sentido inverso, basta chamar:
 *
 *   resolveTrackSessionConfig(RBC_TRACADO_1, 'COUNTER_CLOCKWISE')
 *
 * NOTA: As coordenadas servem como fixtures realistas para desenvolvimento e testes;
 * na Fase 2 poderão ser refinadas com precisão centimétrica via gravações GPX reais.
 */
export const RBC_TRACADO_1: TrackVariant = {
  id: 'rbc-tracado-1',
  name: 'RBC - Traçado Principal',
  venue: 'Kartódromo RBC Racing (Vespasiano/MG)',
  layoutCode: 'T1',
  baseDirection: 'CLOCKWISE',
  origin: {
    lat: -19.7495,
    lon: -43.9385,
  },
  // Reta principal orientada aproximadamente para o Norte (heading 0°), largura total 16 m
  finishLine: createGateFromCenterPoint(
    { lat: -19.7495, lon: -43.9385 },
    0,
    8,
    {
      id: 'rbc-t1-finish',
      name: 'Linha de Largada/Chegada — Traçado 1',
      role: 'FINISH_LINE',
    },
  ),
  // Pórtico intermediário no trecho oposto orientado para o Sul (heading 180°), largura total 16 m
  sector1Split: createGateFromCenterPoint(
    { lat: -19.7478, lon: -43.93702 },
    180,
    8,
    {
      id: 'rbc-t1-sector-split',
      name: 'Divisão Setor 1 / Setor 2 — Traçado 1',
      role: 'SECTOR_1_SPLIT',
    },
  ),
  boundingBox: {
    minLat: -19.7515,
    maxLat: -19.7465,
    minLon: -43.941,
    maxLon: -43.9355,
  },
  gateToleranceMeters: 3,
  minSectorTimeMs: 8_000,
  minLapTimeMs: 25_000,
};

/**
 * Variante 2 do Kartódromo RBC Racing (Traçado Miolo / técnico), compartilhando a reta
 * principal e utilizando um pórtico intermediário distinto dentro do trecho travado.
 */
export const RBC_TRACADO_2: TrackVariant = {
  id: 'rbc-tracado-2',
  name: 'RBC - Traçado Miolo',
  venue: 'Kartódromo RBC Racing (Vespasiano/MG)',
  layoutCode: 'T2',
  baseDirection: 'CLOCKWISE',
  origin: {
    lat: -19.7495,
    lon: -43.9385,
  },
  finishLine: createGateFromCenterPoint(
    { lat: -19.7495, lon: -43.9385 },
    0,
    8,
    {
      id: 'rbc-t2-finish',
      name: 'Linha de Largada/Chegada — Traçado 2',
      role: 'FINISH_LINE',
    },
  ),
  // Pórtico intermediário no miolo orientado a 135° (Sudeste), largura total 16 m
  sector1Split: createGateFromCenterPoint(
    { lat: -19.7484, lon: -43.9376 },
    135,
    8,
    {
      id: 'rbc-t2-sector-split',
      name: 'Divisão Setor 1 / Setor 2 — Miolo',
      role: 'SECTOR_1_SPLIT',
    },
  ),
  boundingBox: {
    minLat: -19.7515,
    maxLat: -19.7465,
    minLon: -43.941,
    maxLon: -43.9355,
  },
  gateToleranceMeters: 3,
  minSectorTimeMs: 7_000,
  minLapTimeMs: 22_000,
};

/**
 * Definição consolidada do Kartódromo RBC Racing com todas as variantes cadastradas.
 */
export const RBC_RACING_TRACK: TrackDefinition = {
  id: 'rbc-racing',
  name: 'Kartódromo RBC Racing',
  city: 'Vespasiano/MG',
  country: 'Brasil',
  defaultOrigin: {
    lat: -19.7495,
    lon: -43.9385,
  },
  variants: [RBC_TRACADO_1, RBC_TRACADO_2],
};

// Exemplos prontos de sessões resolvidas em ambos os sentidos (sem duplicar coordenadas base)
export const RBC_TRACADO_1_CLOCKWISE: TrackConfiguration = resolveTrackSessionConfig(
  RBC_TRACADO_1,
  'CLOCKWISE',
);

export const RBC_TRACADO_1_COUNTER_CLOCKWISE: TrackConfiguration = resolveTrackSessionConfig(
  RBC_TRACADO_1,
  'COUNTER_CLOCKWISE',
);

export const RBC_TRACADO_2_CLOCKWISE: TrackConfiguration = resolveTrackSessionConfig(
  RBC_TRACADO_2,
  'CLOCKWISE',
);

export const RBC_TRACADO_2_COUNTER_CLOCKWISE: TrackConfiguration = resolveTrackSessionConfig(
  RBC_TRACADO_2,
  'COUNTER_CLOCKWISE',
);
