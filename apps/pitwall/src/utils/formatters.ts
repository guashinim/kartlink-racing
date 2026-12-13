import type { PaceTrend } from '@kartlink/core';

/**
 * Formata tempo de volta em `mm:ss.ddd` (ou `--:--.---` quando ausente).
 */
export function formatLapTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return '--:--.---';
  }
  const rounded = Math.round(ms);
  const minutes = Math.floor(rounded / 60_000);
  const seconds = Math.floor((rounded % 60_000) / 1_000);
  const millis = rounded % 1_000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/**
 * Formata tempo de setor (S1 ou S2) em `ss.ddd`.
 */
export function formatSectorTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return '--.---';
  }
  return (ms / 1_000).toFixed(3);
}

/**
 * Formata delta de tempo em segundos com sinal explícito (`-0.245s`, `+0.180s`).
 */
export function formatDelta(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return '---';
  }
  const sign = ms > 0 ? '+' : ms < 0 ? '-' : '';
  return `${sign}${(Math.abs(ms) / 1_000).toFixed(3)}s`;
}

/**
 * Formata relógio geral da sessão em `hh:mm:ss`.
 */
export function formatSessionClock(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return '00:00:00';
  }
  const totalSeconds = Math.floor(ms / 1_000);
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Formata cronômetro/contagem regressiva de stint em `mm:ss` (com `-` quando excedido).
 */
export function formatStintClock(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return '--:--';
  }
  const isNeg = ms < 0;
  const totalSeconds = Math.floor(Math.abs(ms) / 1_000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${isNeg ? '-' : ''}${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Formata duração de pit stop em segundos (`32.4s`).
 */
export function formatPitDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return 'NO BOX';
  }
  return `${(ms / 1_000).toFixed(1)}s`;
}

/**
 * Traduz a tendência OLS do `@kartlink/core` para rótulo de telemetria em português.
 */
export function formatPaceTrend(trend: PaceTrend | null | undefined): string {
  switch (trend) {
    case 'improving':
      return 'MELHORANDO';
    case 'stable':
      return 'ESTÁVEL';
    case 'degrading':
      return 'DEGRADANDO';
    case 'insufficient_data':
    default:
      return 'COLETANDO';
  }
}
