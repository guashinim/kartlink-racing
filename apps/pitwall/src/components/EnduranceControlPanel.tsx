import React from 'react';
import { AlertTriangle, ArrowRightLeft, Clock4, Users, Wrench } from 'lucide-react';
import type { DriverProfile, SessionSnapshot } from '@kartlink/core';
import { formatPitDuration, formatStintClock } from '../utils/formatters';
import { StintComparisonCard } from './StintComparisonCard';

export interface EnduranceControlPanelProps {
  readonly snapshot: SessionSnapshot;
  readonly driverQueue: readonly DriverProfile[];
  readonly targetStintMinutes: number;
  readonly onUpdateTargetStintMinutes: (minutes: number) => void;
  readonly onManualPitEntry: () => void;
  readonly onManualPitExit: (nextDriver?: DriverProfile) => void;
  readonly onSwitchToEndurance: () => void;
}

export const EnduranceControlPanel: React.FC<EnduranceControlPanelProps> = ({
  snapshot,
  driverQueue,
  targetStintMinutes,
  onUpdateTargetStintMinutes,
  onManualPitEntry,
  onManualPitExit,
  onSwitchToEndurance,
}) => {
  const { endurance, status, mode } = snapshot;
  const activeStint = endurance.activeStint;
  const isInPit = status === 'IN_PIT';
  const nextDriver = driverQueue[0];

  if (mode !== 'ENDURANCE') {
    return (
      <section
        data-testid="endurance-panel-sprint-notice"
        className="rounded-xl border border-zinc-800 bg-[#121216] p-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-zinc-400" />
            <h2 className="text-xs font-black tracking-wider text-zinc-300">
              CONTROLE DE ENDURANCE & STINTS
            </h2>
          </div>
          <button
            type="button"
            onClick={onSwitchToEndurance}
            className="rounded-lg border border-purple-500/40 bg-purple-500/15 px-3 py-1 text-xs font-bold text-purple-300 hover:bg-purple-500/25"
          >
            Ativar Modo Endurance
          </button>
        </div>
        <p className="mt-2 text-xs text-zinc-400">
          Sessão atual em modo <strong className="text-cyan-300">PRACTICE / SPRINT</strong>. Ative
          o modo Endurance para gerenciar stints, janela de pit stop e troca de pilotos.
        </p>
      </section>
    );
  }

  const isWindowAlert = endurance.isPitWindowOpen;

  return (
    <section
      data-testid="endurance-control-panel"
      className={`flex flex-col gap-3 rounded-xl border p-4 ${
        isWindowAlert
          ? 'border-amber-500/60 bg-gradient-to-b from-amber-950/20 to-[#121216]'
          : 'border-zinc-800 bg-[#121216]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-purple-400" />
          <h2 className="text-xs font-black tracking-wider text-zinc-100">
            ENDURANCE • STINTS & PIT STOPS
          </h2>
        </div>

        {isWindowAlert ? (
          <span
            data-testid="pit-window-alert"
            className="inline-flex animate-pulse items-center gap-1 rounded-full border border-amber-400/50 bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-black text-amber-300"
          >
            <AlertTriangle className="h-3 w-3" />
            JANELA DE BOX (&lt; 2 MIN)
          </span>
        ) : (
          <span className="rounded-full bg-purple-500/20 px-2.5 py-0.5 text-[10px] font-black text-purple-300">
            STINT #{activeStint?.stintNumber ?? 1} ATIVO
          </span>
        )}
      </div>

      {/* Piloto atual + Cronômetros */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-2.5">
          <span className="text-[10px] font-bold uppercase text-zinc-400">Piloto na Pista</span>
          <div
            data-testid="endurance-active-driver"
            className="mt-1 truncate text-base font-black text-zinc-50"
          >
            {activeStint?.driver.name ?? '--'}
          </div>
          <span className="font-mono-tabular text-[11px] text-zinc-400">
            {activeStint?.lapCount ?? 0} voltas no stint
          </span>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-2.5">
          <span className="text-[10px] font-bold uppercase text-zinc-400">Tempo do Stint</span>
          <div
            data-testid="endurance-stint-elapsed"
            className="font-mono-tabular mt-1 text-xl font-black text-zinc-100"
          >
            {formatStintClock(endurance.currentStintElapsedMs)}
          </div>
          <span className="text-[11px] text-zinc-500">Alvo: {targetStintMinutes} min</span>
        </div>

        <div
          className={`rounded-lg border p-2.5 ${
            isWindowAlert
              ? 'border-amber-500/60 bg-amber-950/30'
              : 'border-zinc-800 bg-[#09090B]'
          }`}
        >
          <span className="text-[10px] font-bold uppercase text-zinc-400">Restante Janela</span>
          <div
            data-testid="endurance-pit-countdown"
            className={`font-mono-tabular mt-1 text-xl font-black ${
              isWindowAlert ? 'text-amber-300' : 'text-emerald-400'
            }`}
          >
            {formatStintClock(endurance.currentStintRemainingToTargetMs)}
          </div>
          <span className="font-mono-tabular text-[11px] text-zinc-400">
            {endurance.enduranceProjection
              ? `~${endurance.enduranceProjection.projectedCompleteLapsMean} v. corr.`
              : 'calculando'}
          </span>
        </div>
      </div>

      {/* Controle da janela alvo + Forçar Pit Stop Manual */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-[#09090B] px-3 py-2">
        <div className="flex items-center gap-2 text-xs">
          <Clock4 className="h-3.5 w-3.5 text-zinc-400" />
          <span className="font-bold text-zinc-400">Janela Alvo:</span>
          <button
            type="button"
            onClick={() => onUpdateTargetStintMinutes(Math.max(5, targetStintMinutes - 5))}
            className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 font-mono-tabular text-xs font-bold text-zinc-200 hover:bg-zinc-700"
          >
            -5m
          </button>
          <span className="font-mono-tabular font-black text-zinc-100">{targetStintMinutes}m</span>
          <button
            type="button"
            onClick={() => onUpdateTargetStintMinutes(Math.min(120, targetStintMinutes + 5))}
            className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 font-mono-tabular text-xs font-bold text-zinc-200 hover:bg-zinc-700"
          >
            +5m
          </button>
        </div>

        <button
          data-testid="manual-pit-swap-btn"
          type="button"
          onClick={() => (isInPit ? onManualPitExit(nextDriver) : onManualPitEntry())}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-black transition ${
            isInPit
              ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
              : 'border-amber-500/60 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
          }`}
        >
          <ArrowRightLeft className="h-3.5 w-3.5" />
          {isInPit
            ? `Sair do Box (${nextDriver?.name ?? 'Próximo'})`
            : 'Forçar Entrada no Box'}
        </button>
      </div>

      {/* Fila de Próximos Pilotos */}
      {driverQueue.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="font-bold text-zinc-400">Fila de Pilotos:</span>
          {driverQueue.map((driver, idx) => (
            <span
              key={`${driver.id}-${idx}`}
              className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                idx === 0
                  ? 'border-purple-500/50 bg-purple-500/15 text-purple-200'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-400'
              }`}
            >
              {idx === 0 ? 'Próximo: ' : `${idx + 1}º `}
              {driver.name}
            </span>
          ))}
        </div>
      ) : null}

      {/* Comparativo de Stints e Degradação */}
      <StintComparisonCard snapshot={snapshot} />

      {/* Histórico de Paradas no Box */}
      <div className="border-t border-zinc-800/80 pt-2.5">
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-zinc-400">
          <Wrench className="h-3.5 w-3.5" />
          Histórico de Paradas no Box ({endurance.pitStops.length})
        </div>
        {endurance.pitStops.length === 0 ? (
          <p className="text-xs text-zinc-500">Nenhuma parada registrada nesta corrida.</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {endurance.pitStops.map((pit) => (
              <div
                key={pit.pitStopNumber}
                className="flex items-center justify-between rounded-md bg-[#09090B] px-2.5 py-1.5 text-xs"
              >
                <span className="font-bold text-zinc-200">
                  Pit #{pit.pitStopNumber}: {pit.previousDriver.name} →{' '}
                  {pit.nextDriver?.name ?? 'em troca...'}
                </span>
                <span className="font-mono-tabular font-black text-amber-300">
                  {formatPitDuration(pit.durationMs)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
