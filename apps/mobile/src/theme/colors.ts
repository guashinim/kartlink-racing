/**
 * Modo de contraste visual do HUD do piloto:
 * - `'dark'`: Modo Noturno / padrão de pista (`#09090B`).
 * - `'sunlight'`: Modo Sol Forte / Alto Contraste (`#F4F4F5` com números pretos `#09090B` e bordas reforçadas).
 */
export type ThemeMode = 'dark' | 'sunlight';

export interface RacingThemeColors {
  readonly background: string;
  readonly surface: string;
  readonly surfaceElevated: string;
  readonly border: string;
  readonly borderStrong: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly textMuted: string;
  readonly purple: string;
  readonly purpleBg: string;
  readonly green: string;
  readonly greenBg: string;
  readonly yellow: string;
  readonly yellowBg: string;
  readonly red: string;
  readonly redBg: string;
  readonly cyan: string;
  readonly cyanBg: string;
  readonly buttonContrastText: string;
}

/**
 * Paleta escura padrão otimizada para contraste noturno e sombra.
 */
export const DARK_THEME_COLORS: RacingThemeColors = {
  background: '#09090B',
  surface: '#141418',
  surfaceElevated: '#1C1C22',
  border: '#27272A',
  borderStrong: '#3F3F46',

  textPrimary: '#FAFAFA',
  textSecondary: '#D4D4D8',
  textMuted: '#A1A1AA',

  purple: '#A855F7',
  purpleBg: '#2E1065',
  green: '#22C55E',
  greenBg: '#052E16',
  yellow: '#FACC15',
  yellowBg: '#422006',
  red: '#EF4444',
  redBg: '#450A0A',
  cyan: '#06B6D4',
  cyanBg: '#083344',
  buttonContrastText: '#09090B',
};

/**
 * Paleta Modo Sol Forte / Alto Contraste para máxima legibilidade sob sol direto no volante.
 */
export const SUNLIGHT_THEME_COLORS: RacingThemeColors = {
  background: '#F4F4F5',
  surface: '#FFFFFF',
  surfaceElevated: '#E4E4E7',
  border: '#18181B',
  borderStrong: '#09090B',

  textPrimary: '#09090B',
  textSecondary: '#18181B',
  textMuted: '#52525B',

  purple: '#6B21A8',
  purpleBg: '#F3E8FF',
  green: '#15803D',
  greenBg: '#DCFCE7',
  yellow: '#B45309',
  yellowBg: '#FEF3C7',
  red: '#B91C1C',
  redBg: '#FEE2E2',
  cyan: '#0E7490',
  cyanBg: '#CFFAFE',
  buttonContrastText: '#FFFFFF',
};

/** Alias preservado para compatibilidade retroativa com a Fase 3. */
export const RACING_COLORS = DARK_THEME_COLORS;

export function getThemeColors(mode: ThemeMode = 'dark'): RacingThemeColors {
  return mode === 'sunlight' ? SUNLIGHT_THEME_COLORS : DARK_THEME_COLORS;
}

/**
 * Estilo tipográfico para números tabulares de largura fixa (evita tremor lateral no cronômetro).
 */
export const TABULAR_NUMS_STYLE = {
  fontVariant: ['tabular-nums' as const],
};
