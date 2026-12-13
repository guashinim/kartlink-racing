/**
 * Paleta de alto contraste otimizada para leitura instantânea sob sol forte e vibração
 * no suporte de volante/painel do kart.
 */
export const RACING_COLORS = {
  background: '#09090B',
  surface: '#141418',
  surfaceElevated: '#1C1C22',
  border: '#27272A',
  borderStrong: '#3F3F46',

  textPrimary: '#FAFAFA',
  textSecondary: '#D4D4D8',
  textMuted: '#A1A1AA',

  // Semântica de cronometragem (padrão F1 / kartismo competitivo)
  purple: '#A855F7', // Melhor marca absoluta da sessão
  purpleBg: '#2E1065',
  green: '#22C55E', // Ganho de delta / ritmo melhorando / sincronizado
  greenBg: '#052E16',
  yellow: '#FACC15', // Alerta / janela de box / pendente offline
  yellowBg: '#422006',
  red: '#EF4444', // Perda de tempo / mensagem URGENT / erro
  redBg: '#450A0A',
  cyan: '#06B6D4', // Destaque auxiliar (velocidade / modo sprint)
  cyanBg: '#083344',
} as const;

/**
 * Estilo tipográfico para números tabulares de largura fixa (evita tremor lateral no cronômetro).
 */
export const TABULAR_NUMS_STYLE = {
  fontVariant: ['tabular-nums' as const],
};
