import type { TrackDirection, TrackLayout } from '../types';

/**
 * Traçado de referência inicial do Kartódromo RBC Racing (Vespasiano/MG — Traçado Principal).
 *
 * NOTA DE CALIBRAÇÃO:
 * As coordenadas abaixo posicionam o traçado na região do Kartódromo RBC Racing
 * para validar a arquitetura e os testes do motor na Fase 1. A calibração fina
 * centimétrica de cada traçado oficial do RBC Racing (com dados de satélite/GPX reais)
 * faz parte da Fase 2.
 */
export const RBC_RACING_MAIN_NORMAL: TrackLayout = {
  id: 'rbc-racing-main-normal',
  name: 'RBC Racing — Traçado Principal (Normal)',
  venue: 'Kartódromo RBC Racing (Vespasiano/MG)',
  layoutCode: 'MAIN',
  direction: 'normal',
  origin: {
    lat: -19.7495,
    lon: -43.9385,
  },
  // Reta principal orientada aproximadamente no sentido Norte (pointA à esquerda/Oeste, pointB à direita/Leste)
  startFinishLine: {
    id: 'rbc-start-finish',
    name: 'Linha de Largada/Chegada',
    pointA: { lat: -19.7495, lon: -43.93862 },
    pointB: { lat: -19.7495, lon: -43.93838 },
  },
  // Ponto intermediário dividindo a volta em 2 setores (S1 e S2)
  sectorSplitLine: {
    id: 'rbc-sector-split',
    name: 'Divisão Setor 1 / Setor 2',
    pointA: { lat: -19.7478, lon: -43.9369 },
    pointB: { lat: -19.7478, lon: -43.93714 },
  },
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
 * Gera uma variação do traçado no sentido desejado (`normal` ou `reverse`)
 * sem duplicar manualmente as coordenadas dos pórticos.
 */
export function withTrackDirection(layout: TrackLayout, direction: TrackDirection): TrackLayout {
  if (layout.direction === direction) {
    return layout;
  }

  const baseId = layout.id.replace(/-(normal|reverse)$/, '');
  const baseName = layout.name.replace(/\s*\((Normal|Invertido)\)\s*$/i, '');
  const label = direction === 'normal' ? 'Normal' : 'Invertido';

  return {
    ...layout,
    id: `${baseId}-${direction}`,
    name: `${baseName} (${label})`,
    direction,
  };
}

/**
 * Traçado principal do RBC Racing configurado no sentido invertido.
 */
export const RBC_RACING_MAIN_REVERSE: TrackLayout = withTrackDirection(
  RBC_RACING_MAIN_NORMAL,
  'reverse',
);
