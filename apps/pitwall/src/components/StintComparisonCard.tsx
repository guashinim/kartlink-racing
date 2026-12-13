import React from 'react';
import { BarChart3, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { computeStintComparisons, type SessionSnapshot } from '@kartlink/core';
import { formatDelta, formatLapTime, formatSectorTime } from '../utils/formatters';

export interface StintComparisonCardProps {
  readonly snapshot: SessionSnapshot;
}

/**
 * Comparativo lado a lado de cada stint da sessão ENDURANCE:
 * piloto, voltas válidas (sem inLap/outLap), melhor volta, melhor S1/S2,
 * pace médio, consistência (desvio padrão em segundos) e indicador de degradação
 * (média das 3 últimas voltas válidas menos média das 3 primeiras voltas válidas).
 */
export const StintComparisonCard: React.FC<StintComparisonCardProps> = ({ snapshot }) => {
  const comparisons = computeStintComparisons(snapshot);

  if (comparisons.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="stint-comparison-card"
      className="flex flex-col gap-2 border-t border-zinc-800/80 pt-3"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-zinc-300">
          <BarChart3 className="h-3.5 w-3.5 text-cyan-400" />
          Comparativo de Stints &amp; Degradação
        </div>
        <span className="text-[10px] font-semibold text-zinc-500">
          3 últimas vs. 3 primeiras válidas
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {comparisons.map((stint) => {
          const degMs = stint.degradationMs;
          const degMeta =
            degMs === null
              ? {
                  label: 'COLETANDO (3+ v.)',
                  value: '---',
                  classes: 'border-zinc-800 bg-zinc-900 text-zinc-400',
                  icon: <Minus className="h-3 w-3" />,
                }
              : degMs > 50
                ? {
                    label: 'DEGRADAÇÃO',
                    value: formatDelta(degMs),
                    classes: 'border-red-500/40 bg-red-950/50 text-red-300',
                    icon: <TrendingUp className="h-3 w-3" />,
                  }
                : degMs < -50
                  ? {
                      label: 'EVOLUÇÃO',
                      value: formatDelta(degMs),
                      classes: 'border-emerald-500/40 bg-emerald-950/50 text-emerald-300',
                      icon: <TrendingDown className="h-3 w-3" />,
                    }
                  : {
                      label: 'ESTÁVEL',
                      value: formatDelta(degMs),
                      classes: 'border-amber-500/30 bg-amber-950/40 text-amber-200',
                      icon: <Minus className="h-3 w-3" />,
                    };

          return (
            <div
              key={stint.stintNumber}
              data-testid={`stint-compare-item-${stint.stintNumber}`}
              className={`flex flex-col gap-2 rounded-lg border p-2.5 ${
                stint.isActive
                  ? 'border-purple-500/45 bg-[#09090B]'
                  : 'border-zinc-800 bg-[#09090B]/80'
              }`}
            >
              {/* Cabeçalho do Stint */}
              <div className="flex items-center justify-between gap-1">
                <div className="min-w-0">
                  <span className="text-xs font-black text-zinc-100">
                    S{stint.stintNumber} • {stint.driverName}
                  </span>
                </div>
                <span className="font-mono-tabular shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold text-zinc-300">
                  {stint.validLapCount} válidas
                </span>
              </div>

              {/* Métricas de tempo */}
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <div className="rounded bg-zinc-900/90 px-2 py-1">
                  <span className="block text-[9px] font-bold uppercase text-zinc-500">
                    Melhor Volta
                  </span>
                  <span
                    data-testid={`stint-best-lap-${stint.stintNumber}`}
                    className="font-mono-tabular font-black text-purple-300"
                  >
                    {formatLapTime(stint.bestLapMs)}
                  </span>
                </div>

                <div className="rounded bg-zinc-900/90 px-2 py-1">
                  <span className="block text-[9px] font-bold uppercase text-zinc-500">
                    Pace Médio
                  </span>
                  <span
                    data-testid={`stint-mean-pace-${stint.stintNumber}`}
                    className="font-mono-tabular font-black text-zinc-100"
                  >
                    {formatLapTime(stint.meanLapTimeMs)}
                  </span>
                </div>

                <div className="rounded bg-zinc-900/90 px-2 py-1">
                  <span className="block text-[9px] font-bold uppercase text-zinc-500">
                    Melhor S1 / S2
                  </span>
                  <span
                    data-testid={`stint-best-sectors-${stint.stintNumber}`}
                    className="font-mono-tabular font-bold text-cyan-300"
                  >
                    {formatSectorTime(stint.bestSector1Ms)} / {formatSectorTime(stint.bestSector2Ms)}
                  </span>
                </div>

                <div className="rounded bg-zinc-900/90 px-2 py-1">
                  <span className="block text-[9px] font-bold uppercase text-zinc-500">
                    Consistência (σ)
                  </span>
                  <span
                    data-testid={`stint-consistency-${stint.stintNumber}`}
                    className="font-mono-tabular font-bold text-zinc-200"
                  >
                    {stint.consistencyStdDevMs !== null
                      ? `±${(stint.consistencyStdDevMs / 1_000).toFixed(3)}s`
                      : '---'}
                  </span>
                </div>
              </div>

              {/* Indicador de Degradação */}
              <div
                data-testid={`stint-degradation-${stint.stintNumber}`}
                className={`flex items-center justify-between rounded border px-2 py-1 text-[10px] font-black ${degMeta.classes}`}
              >
                <span className="inline-flex items-center gap-1">
                  {degMeta.icon}
                  {degMeta.label}
                </span>
                <span className="font-mono-tabular">{degMeta.value}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
