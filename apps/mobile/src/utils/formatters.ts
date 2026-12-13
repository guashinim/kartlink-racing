import type { PaceTrend } from '@kartlink/core';

/**
 * Formata uma duração em milissegundos no padrão de cronometragem `mm:ss.ddd`.
 * Retorna `--:--.---` quando o valor for nulo ou inválido.
 */
export function formatLapTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return '--:--.---';
  }
  const roundedMs = Math.round(ms);
  const minutes = Math.floor(roundedMs / 60_000);
  const seconds = Math.floor((roundedMs % 60_000) / 1_000);
  const millis = roundedMs % 1_000;

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/**
 * Formata um tempo de setor (S1 ou S2) em segundos com 3 casas decimais (`ss.ddd`).
 */
export function formatSectorTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return '--.---';
  }
  return (ms / 1_000).toFixed(3);
}

/**
 * Formata um delta de tempo em segundos com sinal explícito (`-0.245s` ou `+0.180s`).
 */
export function formatDelta(deltaMs: number | null | undefined): string {
  if (deltaMs === null || deltaMs === undefined || !Number.isFinite(deltaMs)) {
    return '---';
  }
  const sign = deltaMs > 0 ? '+' : deltaMs < 0 ? '-' : '';
  return `${sign}${(Math.abs(deltaMs) / 1_000).toFixed(3)}s`;
}

/**
 * Formata cronômetro/contagem regressiva de stint (`mm:ss`, com sinal `-` se excedido).
 */
export function formatStintClock(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return '--:--';
  }
  const isNegative = ms < 0;
  const totalSeconds = Math.floor(Math.abs(ms) / 1_000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${isNegative ? '-' : ''}${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Converte velocidade de m/s para km/h arredondado para exibição limpa no painel.
 */
export function formatSpeedKmh(speedMps: number | null | undefined): string {
  if (speedMps === null || speedMps === undefined || !Number.isFinite(speedMps) || speedMps < 0) {
    return '0';
  }
  return String(Math.round(speedMps * 3.6));
}

/**
 * Traduz a tendência estatística do `@kartlink/core` para rótulo curto de pista.
 */
export function formatPaceTrendLabel(trend: PaceTrend | null | undefined): string {
  switch (trend) {
    case 'improving':
      return 'MELHORANDO';
    case 'stable':
      return 'ESTÁVEL';
    case 'degrading':
      return 'CAINDO';
    case 'insufficient_data':
    default:
      return 'COLETANDO';
  }
}
