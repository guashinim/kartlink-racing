import React, { useState } from 'react';
import { AlertOctagon, CheckCircle2, Radio, Send } from 'lucide-react';
import {
  PIT_MESSAGE_TTL_MS,
  getActiveBannerMessage,
  getRemainingBannerMs,
  isPitMessageActive,
  type PitMessage,
  type PitMessagePreset,
  type PitMessagePriority,
} from '@kartlink/core';
import type { SendPitMessageInput } from '../services/pitwall-data-service';

export interface PitRadioSenderProps {
  readonly messages: readonly PitMessage[];
  readonly currentTimestampMs: number;
  readonly onSendMessage: (input: SendPitMessageInput) => Promise<void> | void;
}

interface QuickPresetButton {
  readonly id: string;
  readonly label: string;
  readonly preset: PitMessagePreset;
  readonly text?: string;
  readonly priority: PitMessagePriority;
}

const QUICK_PRESETS: readonly QuickPresetButton[] = [
  {
    id: 'preset-box',
    label: 'BOX THIS LAP',
    preset: 'BOX_THIS_LAP',
    priority: 'URGENT',
  },
  {
    id: 'preset-push',
    label: 'PUSH NOW',
    preset: 'PUSH_NOW',
    priority: 'NORMAL',
  },
  {
    id: 'preset-save',
    label: 'LIFT & COAST / SAVE',
    preset: 'SAVE_FUEL',
    text: 'LIFT & COAST / SAVE',
    priority: 'NORMAL',
  },
  {
    id: 'preset-traffic',
    label: 'TRÁFEGO À FRENTE',
    preset: 'TRAFFIC',
    text: 'TRÁFEGO À FRENTE',
    priority: 'NORMAL',
  },
  {
    id: 'preset-ok',
    label: 'RITMO OK - MANTER',
    preset: 'CUSTOM_TEXT',
    text: 'RITMO OK - MANTER',
    priority: 'NORMAL',
  },
];

const MAX_CUSTOM_CHARS = 40;

export const PitRadioSender: React.FC<PitRadioSenderProps> = ({
  messages,
  currentTimestampMs,
  onSendMessage,
}) => {
  const [customText, setCustomText] = useState('');
  const [isUrgent, setIsUrgent] = useState(false);

  const activeBanner = getActiveBannerMessage(messages, currentTimestampMs);
  const activeRemainingMs = activeBanner
    ? getRemainingBannerMs(activeBanner, currentTimestampMs)
    : 0;
  const activeProgressPct = activeBanner
    ? Math.min(100, Math.max(0, (activeRemainingMs / PIT_MESSAGE_TTL_MS) * 100))
    : 0;

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customText.trim();
    if (!cleaned) return;

    void onSendMessage({
      preset: 'CUSTOM_TEXT',
      text: cleaned.toUpperCase(),
      priority: isUrgent ? 'URGENT' : 'NORMAL',
    });
    setCustomText('');
    setIsUrgent(false);
  };

  return (
    <section
      data-testid="pit-radio-panel"
      className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-[#121216] p-4"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-emerald-400" />
          <h2 className="text-xs font-black tracking-wider text-zinc-100">
            RÁDIO PIT WALL • MENSAGENS DE 7s
          </h2>
        </div>
        <span className="font-mono-tabular text-[11px] font-bold text-zinc-400">
          TTL = 7.0s
        </span>
      </div>

      {/* Preview em tempo real do banner ativo na tela do piloto */}
      {activeBanner ? (
        <div
          data-testid="active-pilot-banner"
          className={`rounded-lg border-2 p-3 ${
            activeBanner.priority === 'URGENT'
              ? 'border-amber-400 bg-red-900/60'
              : 'border-cyan-400 bg-blue-950/60'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-black">
            <span className="text-amber-300">
              NO VOLANTE DO PILOTO ({activeBanner.priority})
            </span>
            <span data-testid="active-banner-countdown" className="font-mono-tabular text-sm text-white">
              {Math.ceil(activeRemainingMs / 1_000)}s
            </span>
          </div>
          <div className="mt-1 text-lg font-black tracking-wide text-white">
            {activeBanner.text}
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/40">
            <div
              className="h-full bg-amber-400 transition-all duration-150"
              style={{ width: `${activeProgressPct}%` }}
            />
          </div>
        </div>
      ) : (
        <div
          data-testid="no-active-pilot-banner"
          className="rounded-lg border border-dashed border-zinc-800 bg-[#09090B] px-3 py-2 text-center text-xs text-zinc-500"
        >
          Nenhuma mensagem ativa na tela do piloto agora.
        </div>
      )}

      {/* Botões grandes de disparo em 1 clique */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {QUICK_PRESETS.map((btn) => {
          const isUrgentPreset = btn.priority === 'URGENT';
          return (
            <button
              key={btn.id}
              data-testid={btn.id}
              type="button"
              onClick={() =>
                void onSendMessage({
                  preset: btn.preset,
                  ...(btn.text ? { text: btn.text } : {}),
                  priority: btn.priority,
                })
              }
              className={`flex items-center justify-center gap-2 rounded-lg border-2 px-3 py-3 text-xs font-black tracking-wider transition active:scale-[0.98] ${
                isUrgentPreset
                  ? 'col-span-full border-amber-400 bg-red-600/90 text-white hover:bg-red-600'
                  : 'border-zinc-700 bg-[#09090B] text-zinc-100 hover:border-emerald-500/70 hover:bg-zinc-900'
              }`}
            >
              {isUrgentPreset ? <AlertOctagon className="h-4 w-4 text-amber-300" /> : null}
              {btn.label}
            </button>
          );
        })}
      </div>

      {/* Mensagem customizada curta (máx. 40 caracteres) + Toggle URGENTE */}
      <form onSubmit={handleCustomSubmit} className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-[11px] font-bold text-zinc-400">
          <span>Mensagem curta (leitura rápida no volante)</span>
          <span className="font-mono-tabular">
            {customText.length}/{MAX_CUSTOM_CHARS}
          </span>
        </div>
        <div className="flex gap-2">
          <input
            data-testid="custom-radio-input"
            type="text"
            value={customText}
            onChange={(e) => setCustomText(e.target.value.slice(0, MAX_CUSTOM_CHARS))}
            maxLength={MAX_CUSTOM_CHARS}
            placeholder="Ex.: P2 A +1.2S • SEGURA P1"
            className="flex-1 rounded-lg border border-zinc-700 bg-[#09090B] px-3 py-2 text-xs font-bold uppercase text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            data-testid="custom-urgent-toggle"
            type="button"
            onClick={() => setIsUrgent((prev) => !prev)}
            className={`rounded-lg border px-2.5 py-2 text-[11px] font-black transition ${
              isUrgent
                ? 'border-red-500 bg-red-500/25 text-red-300'
                : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            URGENTE
          </button>
          <button
            data-testid="custom-send-btn"
            type="submit"
            disabled={!customText.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-black text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
            ENVIAR (7s)
          </button>
        </div>
      </form>

      {/* Histórico recente das mensagens enviadas */}
      <div className="border-t border-zinc-800/80 pt-2.5">
        <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wider text-zinc-400">
          Últimas Mensagens Enviadas
        </div>
        <div className="flex max-h-[180px] flex-col gap-1.5 overflow-auto">
          {messages.length === 0 ? (
            <p className="text-xs text-zinc-500">Nenhuma mensagem enviada nesta sessão.</p>
          ) : (
            messages.slice(0, 8).map((msg) => {
              const isActive = isPitMessageActive(msg, currentTimestampMs);
              const remainingMs = getRemainingBannerMs(msg, currentTimestampMs);
              const isAcked =
                msg.acknowledgedAtMs !== null &&
                msg.acknowledgedAtMs !== undefined &&
                msg.acknowledgedAtMs <= currentTimestampMs;

              return (
                <div
                  key={msg.id}
                  data-testid={`radio-history-item-${msg.id}`}
                  className="flex items-center justify-between gap-2 rounded-md border border-zinc-800/80 bg-[#09090B] px-2.5 py-1.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span
                      className={`mr-1.5 rounded px-1 py-0.5 text-[9px] font-black ${
                        msg.priority === 'URGENT'
                          ? 'bg-red-500/25 text-red-300'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {msg.priority}
                    </span>
                    <span className="truncate font-bold text-zinc-100">{msg.text}</span>
                  </div>

                  {isAcked ? (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-black text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" />
                      LIDA / ACK
                    </span>
                  ) : isActive ? (
                    <span className="font-mono-tabular rounded bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-black text-amber-300">
                      ATIVA • {Math.ceil(remainingMs / 1_000)}s
                    </span>
                  ) : (
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold text-zinc-500">
                      EXPIRADA
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
};
