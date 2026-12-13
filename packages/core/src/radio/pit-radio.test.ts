import { describe, expect, it } from 'vitest';
import {
  PIT_MESSAGE_TTL_MS,
  acknowledgePitMessage,
  createPitMessage,
  getActiveBannerMessage,
  getRemainingBannerMs,
  isPitMessageActive,
} from './pit-radio';

describe('pit-radio — protocolo de mensagens Pit Wall <-> Piloto (janela de 7 segundos)', () => {
  it('cria mensagens com presets padrão e TTL exato de 7000 ms', () => {
    const boxMsg = createPitMessage({
      id: 'msg-1',
      sessionId: 'sess-1',
      preset: 'BOX_THIS_LAP',
      createdAtMs: 100_000,
    });

    expect(PIT_MESSAGE_TTL_MS).toBe(7_000);
    expect(boxMsg.text).toBe('BOX THIS LAP');
    expect(boxMsg.priority).toBe('URGENT');
    expect(boxMsg.expiresAtMs).toBe(107_000);

    const fuelMsg = createPitMessage({
      id: 'msg-2',
      sessionId: 'sess-1',
      preset: 'SAVE_FUEL',
      createdAtMs: 100_000,
    });
    expect(fuelMsg.text).toBe('SAVE FUEL / LIFT & COAST');
    expect(fuelMsg.priority).toBe('NORMAL');

    expect(() =>
      createPitMessage({
        id: 'msg-bad',
        sessionId: 'sess-1',
        preset: 'CUSTOM_TEXT',
        text: '   ',
        createdAtMs: 100_000,
      }),
    ).toThrow();
  });

  it('mantém o banner ativo exatamente até t + 6999 ms e expira automaticamente em t + 7000 ms', () => {
    const t0 = 50_000;
    const msg = createPitMessage({
      id: 'msg-push',
      sessionId: 'sess-1',
      preset: 'PUSH_NOW',
      createdAtMs: t0,
    });

    // Antes da criação -> inativa
    expect(isPitMessageActive(msg, t0 - 1)).toBe(false);
    expect(getActiveBannerMessage([msg], t0 - 1)).toBeNull();

    // No instante da criação (t) -> ativa, faltam 7000 ms
    expect(getActiveBannerMessage([msg], t0)?.id).toBe('msg-push');
    expect(getRemainingBannerMs(msg, t0)).toBe(7_000);

    // No último milissegundo válido (t + 6999 ms) -> ativa, falta 1 ms
    expect(isPitMessageActive(msg, t0 + 6_999)).toBe(true);
    expect(getActiveBannerMessage([msg], t0 + 6_999)?.id).toBe('msg-push');
    expect(getRemainingBannerMs(msg, t0 + 6_999)).toBe(1);

    // Exatamente em t + 7000 ms -> expirada automaticamente!
    expect(isPitMessageActive(msg, t0 + 7_000)).toBe(false);
    expect(getActiveBannerMessage([msg], t0 + 7_000)).toBeNull();
    expect(getRemainingBannerMs(msg, t0 + 7_000)).toBe(0);
  });

  it('prioriza mensagem URGENT sobre mensagem NORMAL mesmo se a NORMAL for mais recente', () => {
    const urgentMsg = createPitMessage({
      id: 'msg-urgent',
      sessionId: 'sess-1',
      preset: 'BOX_THIS_LAP',
      priority: 'URGENT',
      createdAtMs: 10_000, // expira em 17_000
    });

    const newerNormalMsg = createPitMessage({
      id: 'msg-normal',
      sessionId: 'sess-1',
      preset: 'GAP_INFO',
      text: 'P2 +1.4s',
      priority: 'NORMAL',
      createdAtMs: 12_000, // expira em 19_000
    });

    const messages = [urgentMsg, newerNormalMsg];

    // Em t = 14_000 ambas estão ativas -> URGENT vence mesmo tendo sido criada antes
    expect(getActiveBannerMessage(messages, 14_000)?.id).toBe('msg-urgent');
    // Em t = 16_999 URGENT ainda vence
    expect(getActiveBannerMessage(messages, 16_999)?.id).toBe('msg-urgent');
    // Em t = 17_000 URGENT expirou -> NORMAL assume imediatamente até 18_999
    expect(getActiveBannerMessage(messages, 17_000)?.id).toBe('msg-normal');
    expect(getActiveBannerMessage(messages, 18_999)?.id).toBe('msg-normal');
    // Em t = 19_000 ambas expiraram -> banner vazio
    expect(getActiveBannerMessage(messages, 19_000)).toBeNull();
  });

  it('desempata mensagens de mesma prioridade pela mais recente e oculta mensagem confirmada pelo piloto', () => {
    const msg1 = createPitMessage({
      id: 'msg-traffic',
      sessionId: 'sess-1',
      preset: 'TRAFFIC',
      priority: 'NORMAL',
      createdAtMs: 1_000,
    });
    const msg2 = createPitMessage({
      id: 'msg-custom',
      sessionId: 'sess-1',
      preset: 'CUSTOM_TEXT',
      text: 'FREIE MAIS TARDE NA 3',
      priority: 'NORMAL',
      createdAtMs: 2_500,
    });

    expect(getActiveBannerMessage([msg1, msg2], 3_000)?.id).toBe('msg-custom');

    // Piloto confirma leitura de msg2 em t = 3_500 -> banner volta para msg1 ainda ativa
    const ackedMsg2 = acknowledgePitMessage(msg2, 3_500);
    expect(getActiveBannerMessage([msg1, ackedMsg2], 3_500)?.id).toBe('msg-traffic');
    // Com includeAcknowledged = true, msg2 ainda pode ser inspecionada
    expect(
      getActiveBannerMessage([msg1, ackedMsg2], 3_500, { includeAcknowledged: true })?.id,
    ).toBe('msg-custom');
  });
});
