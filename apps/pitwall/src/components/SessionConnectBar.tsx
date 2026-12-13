import React, { useEffect, useState } from 'react';
import {
  Flag,
  Play,
  PlusCircle,
  Radio,
  RotateCcw,
  RotateCw,
  Wifi,
  WifiOff,
  Clock,
} from 'lucide-react';
import {
  RBC_RACING_TRACK,
  formatPairingCode,
  type SessionDirection,
  type SessionMode,
  type TrackVariant,
} from '@kartlink/core';
import type { ConnectionStatus } from '../services/pitwall-data-service';
import { formatSessionClock } from '../utils/formatters';

export interface SessionConnectBarProps {
  readonly pairingCode: string;
  readonly connectionStatus: ConnectionStatus;
  readonly mode: SessionMode;
  readonly variant: TrackVariant;
  readonly direction: SessionDirection;
  readonly elapsedSessionMs: number;
  readonly onCreateNewSession: () => void;
  readonly onConnectByCode: (code: string) => void;
  readonly onStartSimulatedSession: () => void;
  readonly onChangeVariant: (variant: TrackVariant) => void;
  readonly onChangeDirection: (direction: SessionDirection) => void;
  readonly onChangeMode: (mode: SessionMode) => void;
}

export const SessionConnectBar: React.FC<SessionConnectBarProps> = ({
  pairingCode,
  connectionStatus,
  mode,
  variant,
  direction,
  elapsedSessionMs,
  onCreateNewSession,
  onConnectByCode,
  onStartSimulatedSession,
  onChangeVariant,
  onChangeDirection,
  onChangeMode,
}) => {
  const [codeInput, setCodeInput] = useState(pairingCode);

  useEffect(() => {
    setCodeInput(pairingCode);
  }, [pairingCode]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const formatted = formatPairingCode(codeInput);
    if (formatted) {
      setCodeInput(formatted);
      onConnectByCode(formatted);
    }
  };

  const statusMeta =
    connectionStatus === 'ONLINE_SUPABASE'
      ? {
          label: 'ONLINE - SUPABASE',
          classes: 'bg-emerald-950/80 text-emerald-400 border-emerald-500/40',
          icon: <Wifi className="h-3.5 w-3.5" />,
        }
      : connectionStatus === 'LOCAL_SIMULATOR'
        ? {
            label: 'MODO SIMULADOR LOCAL',
            classes: 'bg-cyan-950/80 text-cyan-300 border-cyan-500/40',
            icon: <Radio className="h-3.5 w-3.5 animate-pulse" />,
          }
        : {
            label: 'OFFLINE',
            classes: 'bg-red-950/80 text-red-400 border-red-500/40',
            icon: <WifiOff className="h-3.5 w-3.5" />,
          };

  return (
    <header className="sticky top-0 z-30 border-b border-zinc-800 bg-[#09090B]/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3">
        {/* Identidade + Pareamento */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 pr-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
              <Flag className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-black tracking-wider text-zinc-50">
                KARTLINK PIT WALL
              </h1>
              <p className="text-[11px] font-medium text-zinc-400">
                RBC Racing Telemetry Console
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
            <input
              data-testid="pairing-code-input"
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(formatPairingCode(e.target.value))}
              placeholder="Ex.: RBC-428"
              maxLength={7}
              aria-label="Código da sessão"
              className="font-mono-tabular w-24 rounded-lg border border-zinc-700 bg-[#121216] px-2.5 py-1.5 text-xs font-black tracking-wider text-emerald-300 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-bold text-zinc-100 transition hover:border-zinc-500 hover:bg-zinc-700"
            >
              Conectar
            </button>
          </form>

          <button
            data-testid="create-session-btn"
            type="button"
            onClick={onCreateNewSession}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/25"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            Nova Sessão (Gerar Código)
          </button>

          <button
            data-testid="start-simulator-btn"
            type="button"
            onClick={onStartSimulatedSession}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-bold text-cyan-300 transition hover:bg-cyan-500/20"
          >
            <Play className="h-3.5 w-3.5" />
            Simular RBC
          </button>
        </div>

        {/* Seletor de Traçado, Sentido, Modo, Status e Relógio */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Variante */}
          <select
            data-testid="variant-select"
            aria-label="Variante de traçado"
            value={variant.id}
            onChange={(e) => {
              const found = RBC_RACING_TRACK.variants.find((v) => v.id === e.target.value);
              if (found) onChangeVariant(found);
            }}
            className="rounded-lg border border-zinc-700 bg-[#121216] px-2.5 py-1.5 text-xs font-bold text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
            {RBC_RACING_TRACK.variants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>

          {/* Toggle Sentido Horário / Anti-horário */}
          <div className="inline-flex rounded-lg border border-zinc-800 bg-[#121216] p-0.5">
            <button
              data-testid="dir-cw-btn"
              type="button"
              onClick={() => onChangeDirection('CLOCKWISE')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold transition ${
                direction === 'CLOCKWISE'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <RotateCw className="h-3.5 w-3.5" />
              Horário
            </button>
            <button
              data-testid="dir-ccw-btn"
              type="button"
              onClick={() => onChangeDirection('COUNTER_CLOCKWISE')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold transition ${
                direction === 'COUNTER_CLOCKWISE'
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Anti-horário
            </button>
          </div>

          {/* Toggle Modo Endurance / Sprint */}
          <div className="inline-flex rounded-lg border border-zinc-800 bg-[#121216] p-0.5">
            <button
              data-testid="mode-endurance-btn"
              type="button"
              onClick={() => onChangeMode('ENDURANCE')}
              className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                mode === 'ENDURANCE'
                  ? 'bg-purple-500/25 text-purple-300'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              ENDURANCE
            </button>
            <button
              data-testid="mode-sprint-btn"
              type="button"
              onClick={() => onChangeMode('PRACTICE_SPRINT')}
              className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                mode === 'PRACTICE_SPRINT'
                  ? 'bg-cyan-500/25 text-cyan-300'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              SPRINT
            </button>
          </div>

          {/* Status de Conexão */}
          <span
            data-testid="connection-status-pill"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-extrabold tracking-wide ${statusMeta.classes}`}
          >
            {statusMeta.icon}
            {statusMeta.label}
          </span>

          {/* Relógio Geral da Sessão */}
          <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#121216] px-3 py-1.5">
            <Clock className="h-3.5 w-3.5 text-zinc-400" />
            <span
              data-testid="session-clock"
              className="font-mono-tabular text-xs font-black text-zinc-100"
            >
              {formatSessionClock(elapsedSessionMs)}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
};
