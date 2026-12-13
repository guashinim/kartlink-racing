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
