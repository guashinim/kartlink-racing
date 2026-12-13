/**
 * Duração padrão de exibição do banner temporário na tela do piloto: exatamente 7 segundos.
 */
export const PIT_MESSAGE_TTL_MS = 7_000;

/**
 * Presets rápidos de comunicação Pit Wall -> Piloto.
 */
export type PitMessagePreset =
  | 'BOX_THIS_LAP'
  | 'PUSH_NOW'
  | 'SAVE_FUEL'
  | 'GAP_INFO'
  | 'TRAFFIC'
  | 'CUSTOM_TEXT';

/**
 * Nível de prioridade da mensagem exibida no banner do piloto.
 */
export type PitMessagePriority = 'NORMAL' | 'URGENT';

/**
 * Texto padrão amigável para cada preset rápido de rádio visual.
 */
export const PIT_MESSAGE_PRESET_LABELS: Readonly<Record<PitMessagePreset, string>> = {
  BOX_THIS_LAP: 'BOX THIS LAP',
  PUSH_NOW: 'PUSH NOW',
  SAVE_FUEL: 'SAVE FUEL / LIFT & COAST',
  GAP_INFO: 'GAP AHEAD / BEHIND',
  TRAFFIC: 'TRAFFIC',
  CUSTOM_TEXT: '',
};

/**
 * Mensagem tipada trocada entre o Pit Wall e o dispositivo do piloto.
 */
export interface PitMessage {
  readonly id: string;
  readonly sessionId: string;
  readonly preset: PitMessagePreset;
  readonly text: string;
  readonly priority: PitMessagePriority;
  readonly senderName?: string;
  /** Timestamp de criação da mensagem em milissegundos. */
  readonly createdAtMs: number;
  /** Timestamp exato de expiração (`createdAtMs + 7000` por padrão). */
  readonly expiresAtMs: number;
  /** Timestamp opcional de confirmação de leitura pelo piloto. */
  readonly acknowledgedAtMs?: number | null;
}

export interface CreatePitMessageInput {
  readonly id: string;
  readonly sessionId: string;
  readonly preset: PitMessagePreset;
  /** Texto customizado (obrigatório quando `preset === 'CUSTOM_TEXT'`, opcional para sobrescrever presets). */
  readonly text?: string;
  readonly priority?: PitMessagePriority;
  readonly senderName?: string;
  readonly createdAtMs: number;
  /** Janela de exibição em ms. Padrão: `PIT_MESSAGE_TTL_MS` (7000 ms). */
  readonly ttlMs?: number;
}

export interface ActiveBannerOptions {
  /**
   * Quando `false` (padrão), mensagens já confirmadas (`acknowledgedAtMs <= currentTimestampMs`)
   * deixam de ocupar o banner imediatamente.
   */
  readonly includeAcknowledged?: boolean;
}

/**
 * Cria uma mensagem de Pit Wall validada com ciclo de vida padrão de 7 segundos
 * (`expiresAtMs = createdAtMs + 7000`).
 */
export function createPitMessage(input: CreatePitMessageInput): PitMessage {
  const {
    id,
    sessionId,
    preset,
    text,
    priority = preset === 'BOX_THIS_LAP' ? 'URGENT' : 'NORMAL',
    senderName,
    createdAtMs,
    ttlMs = PIT_MESSAGE_TTL_MS,
  } = input;

  if (!id.trim()) {
    throw new Error('PitMessage id must be non-empty.');
  }
  if (!sessionId.trim()) {
    throw new Error('PitMessage sessionId must be non-empty.');
  }
  if (!Number.isFinite(createdAtMs)) {
    throw new Error('PitMessage createdAtMs must be a finite number.');
  }
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new Error('PitMessage ttlMs must be a positive finite number.');
  }

  const resolvedText = (text ?? PIT_MESSAGE_PRESET_LABELS[preset]).trim();
  if (!resolvedText) {
    throw new Error(`PitMessage text cannot be empty for preset "${preset}".`);
  }

  return {
    id,
    sessionId,
    preset,
    text: resolvedText,
    priority,
    ...(senderName !== undefined ? { senderName } : {}),
    createdAtMs,
    expiresAtMs: createdAtMs + ttlMs,
    acknowledgedAtMs: null,
  };
}

/**
 * Marca uma mensagem como lida/confirmada pelo piloto de forma imutável.
 */
export function acknowledgePitMessage(message: PitMessage, acknowledgedAtMs: number): PitMessage {
  if (!Number.isFinite(acknowledgedAtMs) || acknowledgedAtMs < message.createdAtMs) {
    throw new Error('acknowledgedAtMs must be finite and >= message.createdAtMs.');
  }
  return {
    ...message,
    acknowledgedAtMs,
  };
}

/**
 * Verifica se uma mensagem está dentro da janela ativa semi-aberta `[createdAtMs, expiresAtMs)`.
 *
 * Exemplo com TTL de 7000 ms:
 * - Em `t + 6999 ms` -> ativa (`true`, falta 1 ms)
 * - Em `t + 7000 ms` -> expirada (`false`)
 */
export function isPitMessageActive(
  message: PitMessage,
  currentTimestampMs: number,
  options: ActiveBannerOptions = {},
): boolean {
  if (!Number.isFinite(currentTimestampMs)) {
    return false;
  }

  const withinWindow =
    currentTimestampMs >= message.createdAtMs && currentTimestampMs < message.expiresAtMs;
  if (!withinWindow) {
    return false;
  }

  if (
    !options.includeAcknowledged &&
    message.acknowledgedAtMs !== null &&
    message.acknowledgedAtMs !== undefined &&
    message.acknowledgedAtMs <= currentTimestampMs
  ) {
    return false;
  }

  return true;
}

/**
 * Calcula quantos milissegundos restam para a mensagem expirar no banner do piloto.
 */
export function getRemainingBannerMs(message: PitMessage, currentTimestampMs: number): number {
  if (!isPitMessageActive(message, currentTimestampMs, { includeAcknowledged: true })) {
    return 0;
  }
  return Math.max(0, message.expiresAtMs - currentTimestampMs);
}

/**
 * Retorna a mensagem ativa que deve ser exibida no banner de 7 segundos do piloto no instante
 * `currentTimestampMs`, descartando automaticamente mensagens expiradas e priorizando:
 * 1. `priority === 'URGENT'` acima de `priority === 'NORMAL'`;
 * 2. Entre mensagens da mesma prioridade, a mais recente (`createdAtMs` maior).
 */
export function getActiveBannerMessage(
  messages: readonly PitMessage[],
  currentTimestampMs: number,
  options: ActiveBannerOptions = {},
): PitMessage | null {
  let winner: PitMessage | null = null;
  let winnerIndex = -1;

  for (let i = 0; i < messages.length; i++) {
    const candidate = messages[i]!;
    if (!isPitMessageActive(candidate, currentTimestampMs, options)) {
      continue;
    }

    if (winner === null) {
      winner = candidate;
      winnerIndex = i;
      continue;
    }

    const candidateRank = candidate.priority === 'URGENT' ? 1 : 0;
    const winnerRank = winner.priority === 'URGENT' ? 1 : 0;

    if (candidateRank > winnerRank) {
      winner = candidate;
      winnerIndex = i;
      continue;
    }

    if (candidateRank === winnerRank) {
      if (
        candidate.createdAtMs > winner.createdAtMs ||
        (candidate.createdAtMs === winner.createdAtMs && i > winnerIndex)
      ) {
        winner = candidate;
        winnerIndex = i;
      }
    }
  }

  return winner;
}
