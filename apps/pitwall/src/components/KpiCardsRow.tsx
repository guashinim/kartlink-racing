import React from 'react';
import { Activity, Award, Sparkles, Timer, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import type { SessionSnapshot } from '@kartlink/core';
import {
  formatDelta,
  formatLapTime,
  formatPaceTrend,
  formatSectorTime,
} from '../utils/formatters';

export interface KpiCardsRowProps {
  readonly snapshot: SessionSnapshot;
}

export const KpiCardsRow: React.FC<KpiCardsRowProps> = ({ snapshot }) => {
  const { timing, pace, laps } = snapshot;
  const lastLap = laps.length > 0 ? laps[laps.length - 1]! : null;

  const isBestS1 =
    lastLap?.sector1Ms !== null &&
    lastLap?.sector1Ms !== undefined &&
    timing.bestSector1Ms !== null &&
    Math.abs(lastLap.sector1Ms - timing.bestSector1Ms) < 1;

  const isBestS2 =
    lastLap?.sector2Ms !== null &&
    lastLap?.sector2Ms !== undefined &&
    timing.bestSector2Ms !== null &&
    Math.abs(lastLap.sector2Ms - timing.bestSector2Ms) < 1;

  const idealGainMs =
    timing.bestLapMs !== null && timing.theoreticalBestLapMs !== null
      ? timing.bestLapMs - timing.theoreticalBestLapMs
      : null;

  const trendStyle =
    pace?.trend === 'improving'
      ? {
          color: 'text-emerald-400',
          bg: 'bg-emerald-500/15 border-emerald-500/40',
          icon: <TrendingDown className="h-3.5 w-3.5" />,
        }
      : pace?.trend === 'degrading'
        ? {
            color: 'text-red-400',
            bg: 'bg-red-500/15 border-red-500/40',
            icon: <TrendingUp className="h-3.5 w-3.5" />,
          }
        : {
            color: 'text-amber-300',
            bg: 'bg-amber-500/15 border-amber-500/40',
            icon: <Minus className="h-3.5 w-3.5" />,
          };

  return (
    <section
      aria-label="KPIs de ritmo e volta"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      {/* Card 1 — Última Volta + S1 / S2 */}
      <div className="rounded-xl border border-zinc-800 bg-[#121216] p-4">
        <div className="flex items-center justify-between text-xs font-bold tracking-wider text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <Timer className="h-4 w-4 text-cyan-400" />
            ÚLTIMA VOLTA {lastLap ? `#${lastLap.lapNumber}` : ''}
          </span>
          {lastLap?.isPitLap ? (
            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-black text-amber-300">
              {lastLap.isInLap ? 'IN LAP' : 'OUT LAP'}
            </span>
          ) : null}
        </div>

        <div
          data-testid="kpi-last-lap"
          className="font-mono-tabular mt-2 text-3xl font-black tracking-tight text-zinc-50"
        >
          {formatLapTime(lastLap?.lapTimeMs ?? null)}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-zinc-800/90 pt-2.5 text-xs">
          <div className="flex items-center justify-between rounded-md bg-[#09090B] px-2.5 py-1.5">
            <span className="font-bold text-zinc-400">S1</span>
            <span
              data-testid="kpi-last-s1"
              className={`font-mono-tabular font-black ${
                isBestS1 ? 'text-purple-400' : 'text-zinc-100'
              }`}
            >
              {formatSectorTime(lastLap?.sector1Ms ?? null)}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-md bg-[#09090B] px-2.5 py-1.5">
            <span className="font-bold text-zinc-400">S2</span>
            <span
              data-testid="kpi-last-s2"
              className={`font-mono-tabular font-black ${
                isBestS2 ? 'text-purple-400' : 'text-zinc-100'
              }`}
            >
              {formatSectorTime(lastLap?.sector2Ms ?? null)}
            </span>
          </div>
        </div>
      </div>

      {/* Card 2 — Melhor Volta da Sessão */}
      <div className="rounded-xl border border-purple-500/30 bg-[#121216] p-4">
        <div className="flex items-center justify-between text-xs font-bold tracking-wider text-purple-300">
          <span className="inline-flex items-center gap-1.5">
            <Award className="h-4 w-4 text-purple-400" />
            MELHOR VOLTA (BEST)
          </span>
          <span className="text-[11px] font-bold text-zinc-400">
            {snapshot.laps.length} voltas
          </span>
        </div>

        <div
          data-testid="kpi-best-lap"
          className="font-mono-tabular mt-2 text-3xl font-black tracking-tight text-purple-400"
        >
          {formatLapTime(timing.bestLapMs)}
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-zinc-800/90 pt-2.5 text-xs">
          <span className="text-zinc-400">Delta última volta</span>
          <span
            data-testid="kpi-last-delta"
            className={`font-mono-tabular font-black ${
              lastLap?.deltaToPreviousBestMs === null || lastLap?.deltaToPreviousBestMs === undefined
                ? 'text-zinc-400'
                : lastLap.deltaToPreviousBestMs <= 0
                  ? 'text-emerald-400'
                  : 'text-red-400'
            }`}
          >
            {formatDelta(lastLap?.deltaToPreviousBestMs ?? null)}
          </span>
        </div>
      </div>

      {/* Card 3 — Volta Ideal Teórica (Best S1 + Best S2) */}
      <div className="rounded-xl border border-emerald-500/25 bg-[#121216] p-4">
        <div className="flex items-center justify-between text-xs font-bold tracking-wider text-emerald-300">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            VOLTA IDEAL TEÓRICA
          </span>
          <span className="font-mono-tabular text-[11px] text-zinc-400">
            {formatSectorTime(timing.bestSector1Ms)} + {formatSectorTime(timing.bestSector2Ms)}
          </span>
        </div>

        <div
          data-testid="kpi-ideal-lap"
          className="font-mono-tabular mt-2 text-3xl font-black tracking-tight text-emerald-400"
        >
          {formatLapTime(timing.theoreticalBestLapMs)}
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-zinc-800/90 pt-2.5 text-xs">
          <span className="text-zinc-400">Potencial de ganho</span>
          <span className="font-mono-tabular font-bold text-emerald-300">
            {idealGainMs !== null ? `-${(idealGainMs / 1_000).toFixed(3)}s` : '---'}
          </span>
        </div>
      </div>

      {/* Card 4 — Pace Médio (Últimas N limpas) + Tendência Estatística */}
      <div className="rounded-xl border border-zinc-800 bg-[#121216] p-4">
        <div className="flex items-center justify-between text-xs font-bold tracking-wider text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <Activity className="h-4 w-4 text-amber-400" />
            PACE MÉDIO ({pace?.sampleCount ?? 0} LIMPAS)
          </span>
          <span
            data-testid="kpi-pace-trend"
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-black ${trendStyle.bg} ${trendStyle.color}`}
          >
            {trendStyle.icon}
            {formatPaceTrend(pace?.trend)}
          </span>
        </div>

        <div
          data-testid="kpi-pace-mean"
          className="font-mono-tabular mt-2 text-3xl font-black tracking-tight text-zinc-50"
        >
          {formatLapTime(pace?.meanLapTimeMs ?? null)}
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-zinc-800/90 pt-2.5 text-xs">
          <span className="font-mono-tabular text-zinc-400">
            σ = {pace ? `${(pace.stdDevMs / 1_000).toFixed(3)}s` : '--'}
          </span>
          <span className="font-mono-tabular font-bold text-zinc-300">
            OLS:{' '}
            {pace
              ? `${pace.slopeMsPerLap > 0 ? '+' : ''}${Math.round(pace.slopeMsPerLap)} ms/v`
              : '--'}
          </span>
        </div>
      </div>
    </section>
  );
};
