import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import {
  triggerHoldStartHaptic,
  triggerPitStopConfirmedHaptic,
} from '../services/haptics-service';

export const DEFAULT_HOLD_DURATION_MS = 1_500;
const PROGRESS_TICK_MS = 50;

export interface HoldToConfirmButtonProps {
  readonly label: string;
  readonly holdingLabel?: string;
  readonly holdDurationMs?: number;
  readonly onConfirm: () => void;
  readonly backgroundColor: string;
  readonly borderColor: string;
  readonly progressColor: string;
  readonly textColor: string;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

/**
 * Botão grande com proteção contra toque acidental (Press & Hold de 1,5 s por padrão):
 * exibe barra de progresso visual enquanto pressionado e dispara confirmação háptica
 * (`expo-haptics`) somente quando o piloto segura até completar 100%.
 */
export const HoldToConfirmButton: React.FC<HoldToConfirmButtonProps> = ({
  label,
  holdingLabel = 'SEGURE PARA CONFIRMAR...',
  holdDurationMs = DEFAULT_HOLD_DURATION_MS,
  onConfirm,
  backgroundColor,
  borderColor,
  progressColor,
  textColor,
  style,
  testID,
}) => {
  const [progress, setProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const elapsedRef = useRef(0);
  const confirmedRef = useRef(false);

  const cancelHold = () => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    elapsedRef.current = 0;
    setIsHolding(false);
    setProgress(0);
  };

  useEffect(() => {
    return () => {
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  const handlePressIn = () => {
    cancelHold();
    confirmedRef.current = false;
    setIsHolding(true);
    void triggerHoldStartHaptic();

    intervalRef.current = setInterval(() => {
      elapsedRef.current += PROGRESS_TICK_MS;
      const ratio = Math.min(1, elapsedRef.current / Math.max(1, holdDurationMs));
      setProgress(ratio);

      if (elapsedRef.current >= holdDurationMs && !confirmedRef.current) {
        confirmedRef.current = true;
        cancelHold();
        void triggerPitStopConfirmedHaptic();
        onConfirm();
      }
    }, PROGRESS_TICK_MS);
  };

  const handlePressOut = () => {
    if (!confirmedRef.current) {
      cancelHold();
    }
  };

  return (
    <Pressable
      testID={testID}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      accessibilityRole="button"
      style={[
        styles.button,
        { backgroundColor, borderColor },
        style,
      ]}
    >
      <View
        testID={testID ? `${testID}-progress` : undefined}
        style={[
          styles.progressFill,
          {
            width: `${Math.round(progress * 100)}%`,
            backgroundColor: progressColor,
          },
        ]}
      />
      <Text style={[styles.label, { color: textColor }]}>
        {isHolding ? holdingLabel : label}
      </Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  button: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  progressFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    opacity: 0.4,
  },
  label: {
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.8,
    textAlign: 'center',
  },
});
