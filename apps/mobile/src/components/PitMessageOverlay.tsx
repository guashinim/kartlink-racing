import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  PIT_MESSAGE_TTL_MS,
  getActiveBannerMessage,
  getRemainingBannerMs,
  type PitMessage,
} from '@kartlink/core';
import { RACING_COLORS, TABULAR_NUMS_STYLE } from '../theme/colors';

export interface PitMessageOverlayProps {
  readonly messages: readonly PitMessage[];
  readonly currentTimestampMs: number;
  readonly onAcknowledge?: (messageId: string) => void;
}

/**
 * Banner de sobreposição de alto contraste exibido por exatamente 7 segundos na tela do piloto.
 * Toda a regra de expiração (`t + 7000 ms`) e priorização (`URGENT > NORMAL`) vem diretamente
 * de `getActiveBannerMessage` no `@kartlink/core`.
 */
export const PitMessageOverlay: React.FC<PitMessageOverlayProps> = ({
  messages,
  currentTimestampMs,
  onAcknowledge,
}) => {
  const activeMessage = getActiveBannerMessage(messages, currentTimestampMs);

  if (!activeMessage) {
    return null;
  }

  const remainingMs = getRemainingBannerMs(activeMessage, currentTimestampMs);
  const totalTtlMs = Math.max(1, activeMessage.expiresAtMs - activeMessage.createdAtMs || PIT_MESSAGE_TTL_MS);
  const progressPercent = Math.min(100, Math.max(0, (remainingMs / totalTtlMs) * 100));
  const remainingSeconds = Math.ceil(remainingMs / 1_000);
  const isUrgent = activeMessage.priority === 'URGENT';

  return (
    <View
      testID="pit-message-overlay"
      accessibilityRole="alert"
      style={[styles.container, isUrgent ? styles.urgentContainer : styles.normalContainer]}
    >
      <View style={styles.headerRow}>
        <View style={styles.badgeRow}>
          <Text style={[styles.priorityBadge, isUrgent ? styles.urgentBadge : styles.normalBadge]}>
            {isUrgent ? 'ALERTA URGENTE — PIT WALL' : 'PIT WALL'}
          </Text>
          {activeMessage.senderName ? (
            <Text style={styles.senderText}>{activeMessage.senderName}</Text>
          ) : null}
        </View>

        <View style={styles.rightControls}>
          <Text testID="pit-message-countdown" style={[styles.countdownText, TABULAR_NUMS_STYLE]}>
            {remainingSeconds}s
          </Text>
          {onAcknowledge ? (
            <Pressable
              testID="pit-message-ack-button"
              onPress={() => onAcknowledge(activeMessage.id)}
              style={styles.ackButton}
            >
              <Text style={styles.ackButtonText}>OK</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <Text testID="pit-message-text" style={styles.messageText} numberOfLines={2}>
        {activeMessage.text}
      </Text>

      <View style={styles.progressTrack}>
        <View
          style={[
            styles.progressFill,
            {
              width: `${progressPercent}%`,
              backgroundColor: isUrgent ? RACING_COLORS.yellow : RACING_COLORS.textPrimary,
            },
          ]}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 12,
    left: 20,
    right: 20,
    zIndex: 50,
    borderRadius: 14,
    borderWidth: 3,
    paddingHorizontal: 20,
    paddingVertical: 14,
    elevation: 12,
  },
  urgentContainer: {
    backgroundColor: '#B91C1C',
    borderColor: RACING_COLORS.yellow,
  },
  normalContainer: {
    backgroundColor: '#1D4ED8',
    borderColor: RACING_COLORS.cyan,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  priorityBadge: {
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 1.2,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  urgentBadge: {
    backgroundColor: RACING_COLORS.yellow,
    color: '#09090B',
  },
  normalBadge: {
    backgroundColor: RACING_COLORS.textPrimary,
    color: '#09090B',
  },
  senderText: {
    color: RACING_COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  rightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  countdownText: {
    color: RACING_COLORS.textPrimary,
    fontSize: 20,
    fontWeight: '900',
  },
  ackButton: {
    backgroundColor: 'rgba(9, 9, 11, 0.72)',
    borderColor: RACING_COLORS.textPrimary,
    borderWidth: 2,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  ackButtonText: {
    color: RACING_COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  messageText: {
    color: RACING_COLORS.textPrimary,
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: 1,
    textAlign: 'center',
    marginVertical: 4,
  },
  progressTrack: {
    height: 6,
    backgroundColor: 'rgba(9, 9, 11, 0.45)',
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 8,
  },
  progressFill: {
    height: '100%',
  },
});
