import React from 'react';
import { Download, FileJson, LineChart } from 'lucide-react';
import type { PaceEstimate, SessionLapRecord } from '@kartlink/core';
import { formatDelta, formatLapTime, formatSectorTime } from '../utils/formatters';

export interface LapHistoryPanelProps {
  readonly laps: readonly SessionLapRecord[];
  readonly cleanLaps: readonly SessionLapRecord[];
  readonly pace: PaceEstimate | null;
  readonly bestLapMs: number | null;
  readonly bestSector1Ms: number | null;
  readonly bestSector2Ms: number | null;
  readonly theoreticalBestLapMs: number | null;
  readonly onExportCsv?: () => void;
  readonly onExportJson?: () => void;
}

/**
 * Gráfico SVG puro da evolução do tempo de volta limpo + reta de tendência OLS do `@kartlink/core`.
 * Exclui automaticamente `inLap` e `outLap` da curva e da escala vertical para preservar leitura fina.
 */
const PaceSvgChart: React.FC<{
  readonly cleanLaps: readonly SessionLapRecord[];
  readonly pace: PaceEstimate | null;
  readonly bestLapMs: number | null;
  readonly theoreticalBestLapMs: number | null;
}> = ({ cleanLaps, pace, bestLapMs, theoreticalBestLapMs }) => {
  const width = 680;
  const height = 190;
  const padLeft = 56;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  if (cleanLaps.length === 0) {
    return (
      <div className="flex h-[190px] items-center justify-center rounded-lg border border-dashed border-zinc-800 bg-[#09090B] text-xs text-zinc-500">
        Aguardando voltas limpas para plotar curva de pace e regressão linear...
      </div>
    );
  }

  const values = cleanLaps.map((l) => l.lapTimeMs);
  if (theoreticalBestLapMs !== null) values.push(theoreticalBestLapMs);

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const range = Math.max(800, rawMax - rawMin);
  const yMin = Math.max(0, rawMin - range * 0.15);
  const yMax = rawMax + range * 0.15;

  const toX = (index: number): number => {
    if (cleanLaps.length === 1) return padLeft + plotW / 2;
    return padLeft + (index / (cleanLaps.length - 1)) * plotW;
  };

  const toY = (ms: number): number => {
    const ratio = (ms - yMin) / (yMax - yMin);
    return padTop + plotH - ratio * plotH;
  };

  const polylinePoints = cleanLaps.map((lap, idx) => `${toX(idx)},${toY(lap.lapTimeMs)}`).join(' ');

  // Linha de tendência OLS sobre a janela das últimas `pace.sampleCount` voltas limpas
  let trendCoords: { x1: number; y1: number; x2: number; y2: number } | null = null;
  if (pace && pace.sampleCount >= 2 && cleanLaps.length >= 2) {
    const startIdx = Math.max(0, cleanLaps.length - pace.sampleCount);
    const endIdx = cleanLaps.length - 1;
    const windowSpan = endIdx - startIdx;
    const yStart = pace.interceptMs;
    const yEnd = pace.interceptMs + pace.slopeMsPerLap * windowSpan;
    trendCoords = {
      x1: toX(startIdx),
      y1: toY(yStart),
      x2: toX(endIdx),
      y2: toY(yEnd),
    };
  }

  const yTicks = [yMin, (yMin + yMax) / 2, yMax];

  return (
    <div className="rounded-lg border border-zinc-800/80 bg-[#09090B] p-2">
      <svg
        data-testid="pace-svg-chart"
        viewBox={`0 0 ${width} ${height}`}
        className="h-[190px] w-full"
        role="img"
        aria-label="Gráfico de evolução do tempo de volta e linha de tendência de pace"
      >
        {/* Linhas de grade horizontais */}
        {yTicks.map((tick, idx) => {
          const y = toY(tick);
          return (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#27272A"
                strokeDasharray="3 4"
                strokeWidth={1}
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fill="#71717A"
                fontSize={10}
                fontFamily="monospace"
              >
                {(tick / 1_000).toFixed(2)}s
              </text>
            </g>
          );
        })}

        {/* Referência da Volta Ideal Teórica */}
        {theoreticalBestLapMs !== null ? (
          <line
            x1={padLeft}
            y1={toY(theoreticalBestLapMs)}
            x2={width - padRight}
            y2={toY(theoreticalBestLapMs)}
            stroke="#22C55E"
            strokeOpacity={0.55}
            strokeDasharray="5 4"
            strokeWidth={1.2}
          />
        ) : null}

        {/* Curva de voltas limpas */}
        <polyline
          fill="none"
          stroke="#06B6D4"
          strokeWidth={2.2}
          points={polylinePoints}
        />

        {/* Reta de tendência linear OLS do @kartlink/core */}
        {trendCoords ? (
          <line
            data-testid="pace-trend-line"
            x1={trendCoords.x1}
            y1={trendCoords.y1}
            x2={trendCoords.x2}
            y2={trendCoords.y2}
            stroke={pace?.trend === 'degrading' ? '#EF4444' : '#FACC15'}
            strokeWidth={2}
            strokeDasharray="6 3"
          />
        ) : null}

        {/* Pontos individuais das voltas limpas */}
        {cleanLaps.map((lap, idx) => {
          const cx = toX(idx);
          const cy = toY(lap.lapTimeMs);
          const isBest = bestLapMs !== null && Math.abs(lap.lapTimeMs - bestLapMs) < 1;
          return (
            <g key={lap.lapNumber}>
              <circle
                cx={cx}
                cy={cy}
                r={isBest ? 5.5 : 4}
                fill={isBest ? '#A855F7' : '#06B6D4'}
                stroke="#09090B"
                strokeWidth={1.5}
              >
                <title>
                  Volta #{lap.lapNumber} ({lap.driverName}): {formatLapTime(lap.lapTimeMs)}
                </title>
              </circle>
              <text
                x={cx}
                y={height - 8}
                textAnchor="middle"
                fill="#A1A1AA"
                fontSize={10}
                fontFamily="monospace"
              >
                V{lap.lapNumber}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const LapHistoryPanel: React.FC<LapHistoryPanelProps> = ({
  laps,
  cleanLaps,
  pace,
  bestLapMs,
  bestSector1Ms,
  bestSector2Ms,
  theoreticalBestLapMs,
  onExportCsv,
  onExportJson,
}) => {
  const reversedLaps = [...laps].reverse();

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-[#121216] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <LineChart className="h-4 w-4 text-cyan-400" />
          <h2 className="text-xs font-black tracking-wider text-zinc-200">
            EVOLUÇÃO DE PACE & HISTÓRICO DE VOLTAS
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-semibold text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-cyan-400" /> Voltas limpas
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3 bg-amber-400" /> Tendência OLS
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3 bg-emerald-400" /> Ideal Lap
          </span>

          {onExportCsv ? (
            <button
              data-testid="export-csv-btn"
              type="button"
              onClick={onExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-300 transition hover:bg-emerald-500/20"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar CSV (Excel)
            </button>
          ) : null}

          {onExportJson ? (
            <button
              data-testid="export-json-btn"
              type="button"
              onClick={onExportJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-[11px] font-bold text-zinc-200 transition hover:border-zinc-500 hover:bg-zinc-700"
            >
              <FileJson className="h-3.5 w-3.5" />
              Exportar JSON
            </button>
          ) : null}
        </div>
      </div>

      <PaceSvgChart
        cleanLaps={cleanLaps}
        pace={pace}
        bestLapMs={bestLapMs}
        theoreticalBestLapMs={theoreticalBestLapMs}
      />

      {/* Tabela cronológica de voltas (mais recente no topo) */}
      <div className="max-h-[340px] overflow-auto rounded-lg border border-zinc-800/80">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-zinc-900/95 text-[11px] font-extrabold uppercase tracking-wider text-zinc-400">
            <tr>
              <th className="px-3 py-2">#</th>
              <th className="px-3 py-2">Piloto / Stint</th>
              <th className="px-3 py-2 text-right">S1</th>
              <th className="px-3 py-2 text-right">S2</th>
              <th className="px-3 py-2 text-right">Volta</th>
              <th className="px-3 py-2 text-right">Delta</th>
              <th className="px-3 py-2 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {reversedLaps.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-zinc-500">
                  Nenhuma volta registrada ainda.
                </td>
              </tr>
            ) : (
              reversedLaps.map((lap) => {
                const isBestLap = bestLapMs !== null && Math.abs(lap.lapTimeMs - bestLapMs) < 1;
                const isBestS1 =
                  lap.sector1Ms !== null &&
                  bestSector1Ms !== null &&
                  Math.abs(lap.sector1Ms - bestSector1Ms) < 1;
                const isBestS2 =
                  lap.sector2Ms !== null &&
                  bestSector2Ms !== null &&
                  Math.abs(lap.sector2Ms - bestSector2Ms) < 1;

                const deltaToBest = bestLapMs !== null ? lap.lapTimeMs - bestLapMs : null;

                return (
                  <tr
                    key={lap.lapNumber}
                    className={`transition hover:bg-zinc-800/40 ${
                      lap.isPitLap ? 'bg-amber-950/15 text-zinc-400' : 'text-zinc-100'
                    }`}
                  >
                    <td className="font-mono-tabular px-3 py-2 font-black text-zinc-300">
                      {lap.lapNumber}
                    </td>
                    <td className="px-3 py-2">
                      <span className="font-bold text-zinc-200">{lap.driverName}</span>
                      <span className="ml-1.5 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold text-zinc-400">
                        S{lap.stintNumber}
                      </span>
                    </td>
                    <td
                      className={`font-mono-tabular px-3 py-2 text-right font-bold ${
                        isBestS1 ? 'text-purple-400' : ''
                      }`}
                    >
                      {formatSectorTime(lap.sector1Ms)}
                    </td>
                    <td
                      className={`font-mono-tabular px-3 py-2 text-right font-bold ${
                        isBestS2 ? 'text-purple-400' : ''
                      }`}
                    >
                      {formatSectorTime(lap.sector2Ms)}
                    </td>
                    <td
                      className={`font-mono-tabular px-3 py-2 text-right font-black ${
                        isBestLap ? 'text-purple-400' : ''
                      }`}
                    >
                      {formatLapTime(lap.lapTimeMs)}
                    </td>
                    <td
                      className={`font-mono-tabular px-3 py-2 text-right font-bold ${
                        isBestLap
                          ? 'text-purple-400'
                          : deltaToBest !== null && deltaToBest <= 300
                            ? 'text-emerald-400'
                            : 'text-zinc-400'
                      }`}
                    >
                      {isBestLap ? 'BEST' : formatDelta(deltaToBest)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1">
                        {isBestLap ? (
                          <span className="rounded bg-purple-500/25 px-1.5 py-0.5 text-[10px] font-black text-purple-300">
                            BEST
                          </span>
                        ) : null}
                        {lap.isInLap ? (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-black text-amber-300">
                            IN LAP
                          </span>
                        ) : null}
                        {lap.isOutLap ? (
                          <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-black text-cyan-300">
                            OUT LAP
                          </span>
                        ) : null}
                        {!lap.isCompleteSectors ? (
                          <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-black text-red-300">
                            SEM S1/S2
                          </span>
                        ) : null}
                        {!isBestLap && !lap.isPitLap && lap.isCompleteSectors ? (
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold text-zinc-400">
                            LIMPA
                          </span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};
