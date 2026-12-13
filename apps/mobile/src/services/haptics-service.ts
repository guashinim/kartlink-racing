import * as Haptics from 'expo-haptics';
import type { PitMessagePriority } from '@kartlink/core';

/**
 * Dispara vibração curta e nítida ao cruzar a linha de chegada / fechar volta.
 */
export async function triggerLapCrossingHaptic(): Promise<void> {
  try {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  } catch {
    // Dispositivo sem motor háptico ou emulador: falha silenciosa segura
  }
}

/**
 * Pulso háptico leve ao iniciar o segurar (Press & Hold) de um botão crítico.
 */
export async function triggerHoldStartHaptic(): Promise<void> {
  try {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  } catch {
    // Falha silenciosa segura
  }
}

/**
 * Confirmação háptica forte ao concluir 1,5s de Press & Hold na troca de piloto / Pit Stop.
 */
export async function triggerPitStopConfirmedHaptic(): Promise<void> {
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // Falha silenciosa segura
  }
}

/**
 * Dispara alerta háptico diferenciado ao receber mensagem do Pit Wall.
 * Mensagens `URGENT` (ex.: BOX THIS LAP) recebem feedback de alerta reforçado.
 */
export async function triggerPitMessageHaptic(priority: PitMessagePriority): Promise<void> {
  try {
    if (priority === 'URGENT') {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    } else {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  } catch {
    // Falha silenciosa em dispositivos/emuladores sem suporte háptico
  }
}
