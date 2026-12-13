import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import * as ScreenOrientation from 'expo-screen-orientation';
import { StatusBar } from 'expo-status-bar';
import type {
  PitMessage,
  SessionSnapshot,
  SyncQueueStats,
  TrackConfiguration,
} from '@kartlink/core';
import { PitMessageOverlay } from '../components/PitMessageOverlay';
import { useRacingSession } from '../hooks/useRacingSession';
import { RACING_COLORS, TABULAR_NUMS_STYLE } from '../theme/colors';
import type { GpsSignalStatus, SessionLaunchConfig } from '../types';
import {
  formatDelta,
  formatLapTime,
  formatPaceTrendLabel,
  formatSectorTime,
  formatSpeedKmh,
  formatStintClock,
} from '../utils/formatters';

export interface DashboardViewProps {
  readonly trackConfig: TrackConfiguration;
  readonly snapshot: SessionSnapshot;
  readonly currentTimestampMs: number;
  readonly messages: readonly PitMessage[];
  readonly gpsStatus: GpsSignalStatus;
  readonly syncStats: SyncQueueStats;
  readonly currentSpeedMps: number;
  readonly maxLapSpeedMps: number;
  readonly onPitStopAction: () => void;
  readonly onAcknowledgeMessage: (messageId: string) => void;
  readonly onExitSession: () => void;
}

/**
 * Componente visual puro do Painel de Telemetria em 4 Quadrantes (Landscape 2x2).
 * Recebe apenas snapshots calculados pelo `@kartlink/core` — zero duplicação de lógica matemática.
 */
export const DashboardView: React.FC<DashboardViewProps> = ({
  trackConfig,
  snapshot,
  currentTimestampMs,
  messages,
  gpsStatus,
  syncStats,
  currentSpeedMps,
  maxLapSpeedMps,
  onPitStopAction,
  onAcknowledgeMessage,
  onExitSession,
}) => {
  const { timing, pace, endurance, laps } = snapshot;
  const lastLap = laps.length > 0 ? laps[laps.length - 1]! : null;

  // Cronômetro ao vivo da volta atual (mm:ss.ddd)
  const liveLapElapsedMs =
    timing.currentLapStartMs !== null
      ? Math.max(0, currentTimestampMs - timing.currentLapStartMs)
      : null;

  // Delta exibido no Quadrante 1 (usa delta da última volta concluída em relação à melhor da sessão)
  const displayedDeltaMs = lastLap?.deltaToPreviousBestMs ?? null;
  const deltaColor =
    displayedDeltaMs === null
      ? RACING_COLORS.textMuted
      : displayedDeltaMs <= 0
        ? RACING_COLORS.green
        : RACING_COLORS.red;

  const deltaBarPercent =
    displayedDeltaMs === null ? 0 : Math.min(100, Math.abs(displayedDeltaMs) / 15); // escala ±1.5s = 100%

  // Setores S1 e S2 exibidos no Quadrante 2 (mostra S1 da volta atual se já fechou, ou da última volta)
  const displayedS1Ms = timing.currentSector1Ms ?? lastLap?.sector1Ms ?? null;
  const displayedS2Ms = lastLap?.sector2Ms ?? null;

  const isBestS1 =
    displayedS1Ms !== null &&
    timing.bestSector1Ms !== null &&
    Math.abs(displayedS1Ms - timing.bestSector1Ms) < 1;
  const isBestS2 =
    displayedS2Ms !== null &&
    timing.bestSector2Ms !== null &&
    Math.abs(displayedS2Ms - timing.bestSector2Ms) < 1;

  const trendColor =
    pace?.trend === 'improving'
      ? RACING_COLORS.green
      : pace?.trend === 'degrading'
        ? RACING_COLORS.red
        : RACING_COLORS.yellow;

  const isInPit = snapshot.status === 'IN_PIT';
  const isPendingSync = syncStats.pending > 0 || syncStats.failed > 0;

  return (
    <View testID="dashboard-root" style={styles.root}>
      <StatusBar hidden />

      {/* Banner temporário de 7 segundos do Pit Wall */}
      <PitMessageOverlay
        messages={messages}
        currentTimestampMs={currentTimestampMs}
        onAcknowledge={onAcknowledgeMessage}
      />

      {/* Linha Superior: Quadrante 1 (Cronômetro & Delta) + Quadrante 2 (Setores & Best/Ideal) */}
      <View style={styles.gridRow}>
        {/* QUADRANTE 1 — Cronômetro ao Vivo & Delta */}
        <View testID="quadrant-1-timer" style={styles.quadrant}>
          <View style={styles.quadrantHeader}>
            <Text style={styles.quadrantLabel}>CRONÔMETRO & DELTA</Text>
            <Text style={styles.trackBadge}>
              {trackConfig.layoutCode} • {trackConfig.direction === 'CLOCKWISE' ? 'HORÁRIO' : 'ANTI-HORÁRIO'}
            </Text>
          </View>

          <Text testID="live-lap-timer" style={[styles.giantTimer, TABULAR_NUMS_STYLE]}>
            {formatLapTime(liveLapElapsedMs)}
          </Text>

          <View style={styles.deltaBox}>
            <View style={styles.deltaHeaderRow}>
              <Text style={styles.subLabel}>DELTA (ÚLTIMA VOLTA)</Text>
              <Text testID="live-delta-value" style={[styles.deltaValue, TABULAR_NUMS_STYLE, { color: deltaColor }]}>
                {formatDelta(displayedDeltaMs)}
              </Text>
            </View>
            <View style={styles.deltaBarTrack}>
              <View
                style={[
                  styles.deltaBarFill,
                  {
                    width: `${deltaBarPercent}%`,
                    backgroundColor: deltaColor,
                  },
                ]}
              />
            </View>
          </View>
        </View>

        {/* QUADRANTE 2 — Setores S1 / S2, Melhor Volta e Volta Teórica Ideal */}
        <View testID="quadrant-2-sectors" style={styles.quadrant}>
          <View style={styles.quadrantHeader}>
            <Text style={styles.quadrantLabel}>SETORES & RECORDES</Text>
            <Pressable testID="exit-session-button" onPress={onExitSession} style={styles.exitBtn}>
              <Text style={styles.exitBtnText}>ENCERRAR</Text>
            </Pressable>
          </View>

          <View style={styles.sectorsRow}>
            <View
              style={[
                styles.sectorCard,
                isBestS1 ? styles.sectorCardPurple : displayedS1Ms !== null ? styles.sectorCardGreen : null,
              ]}
            >
              <Text style={styles.subLabel}>SETOR 1 (S1)</Text>
              <Text
                testID="sector-1-value"
                style={[
                  styles.sectorValue,
                  TABULAR_NUMS_STYLE,
                  { color: isBestS1 ? RACING_COLORS.purple : RACING_COLORS.textPrimary },
                ]}
              >
                {formatSectorTime(displayedS1Ms)}
              </Text>
            </View>

            <View
              style={[
                styles.sectorCard,
                isBestS2 ? styles.sectorCardPurple : displayedS2Ms !== null ? styles.sectorCardGreen : null,
              ]}
            >
              <Text style={styles.subLabel}>SETOR 2 (S2)</Text>
              <Text
                testID="sector-2-value"
                style={[
                  styles.sectorValue,
                  TABULAR_NUMS_STYLE,
                  { color: isBestS2 ? RACING_COLORS.purple : RACING_COLORS.textPrimary },
                ]}
              >
                {formatSectorTime(displayedS2Ms)}
              </Text>
            </View>
          </View>

          <View style={styles.recordsRow}>
            <View style={styles.recordItem}>
              <Text style={styles.subLabel}>BEST LAP</Text>
              <Text testID="best-lap-value" style={[styles.bestLapValue, TABULAR_NUMS_STYLE]}>
                {formatLapTime(timing.bestLapMs)}
              </Text>
            </View>
            <View style={styles.recordItem}>
              <Text style={styles.subLabel}>IDEAL LAP (TEÓRICA)</Text>
              <Text testID="ideal-lap-value" style={[styles.idealLapValue, TABULAR_NUMS_STYLE]}>
                {formatLapTime(timing.theoreticalBestLapMs)}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* Linha Inferior: Quadrante 3 (Pace, Voltas, GPS, Sync) + Quadrante 4 (Sprint vs. Endurance) */}
      <View style={styles.gridRow}>
        {/* QUADRANTE 3 — Ritmo / Pace, Contagem de Voltas, GPS e Fila Offline */}
        <View testID="quadrant-3-pace" style={styles.quadrant}>
          <View style={styles.quadrantHeader}>
            <Text style={styles.quadrantLabel}>PACE & TELEMETRIA</Text>
            <Text testID="lap-counter-badge" style={[styles.lapCounterBadge, TABULAR_NUMS_STYLE]}>
              VOLTA {timing.currentLapNumber}
            </Text>
          </View>

          <View style={styles.paceMainRow}>
            <View>
              <Text style={styles.subLabel}>PACE MÉDIO (LIMPO)</Text>
              <Text testID="pace-mean-value" style={[styles.paceValue, TABULAR_NUMS_STYLE]}>
                {formatLapTime(pace?.meanLapTimeMs ?? null)}
              </Text>
            </View>
            <View style={[styles.trendBadge, { borderColor: trendColor }]}>
              <Text testID="pace-trend-label" style={[styles.trendText, { color: trendColor }]}>
                {formatPaceTrendLabel(pace?.trend)}
              </Text>
            </View>
          </View>

          <View style={styles.statusStrip}>
            <Text testID="gps-status-text" style={[styles.statusText, TABULAR_NUMS_STYLE]}>
              GPS {gpsStatus.isSimulated ? 'SIM' : 'LIVE'}: {gpsStatus.frequencyHz.toFixed(1)}Hz • ±
              {gpsStatus.accuracyMeters !== null ? `${gpsStatus.accuracyMeters.toFixed(1)}m` : '--'}
            </Text>
            <Text
              testID="sync-status-badge"
              style={[
                styles.syncBadge,
                { color: isPendingSync ? RACING_COLORS.yellow : RACING_COLORS.green },
              ]}
            >
              {isPendingSync ? `PENDING (${syncStats.pending})` : 'SYNCED'}
            </Text>
          </View>
        </View>

        {/* QUADRANTE 4 — Modo Dinâmico PRACTICE_SPRINT vs. ENDURANCE */}
        <View testID="quadrant-4-dynamic" style={styles.quadrant}>
          {snapshot.mode === 'PRACTICE_SPRINT' ? (
            <View testID="sprint-quadrant-content" style={styles.dynamicContainer}>
              <View style={styles.quadrantHeader}>
                <Text style={styles.quadrantLabel}>VELOCIDADE (SPRINT)</Text>
                <Text style={styles.modeTagCyan}>PRACTICE / SPRINT</Text>
              </View>

              <View style={styles.speedRow}>
                <View style={styles.speedPrimary}>
                  <Text testID="current-speed-value" style={[styles.giantSpeed, TABULAR_NUMS_STYLE]}>
                    {formatSpeedKmh(currentSpeedMps)}
                  </Text>
                  <Text style={styles.speedUnit}>km/h</Text>
                </View>

                <View style={styles.maxSpeedBox}>
                  <Text style={styles.subLabel}>MAX DA VOLTA</Text>
                  <Text testID="max-speed-value" style={[styles.maxSpeedValue, TABULAR_NUMS_STYLE]}>
                    {formatSpeedKmh(maxLapSpeedMps)} km/h
                  </Text>
                </View>
              </View>
            </View>
          ) : (
            <View testID="endurance-quadrant-content" style={styles.dynamicContainer}>
              <View style={styles.quadrantHeader}>
                <Text testID="endurance-driver-label" style={styles.quadrantLabel}>
                  STINT #{endurance.activeStint?.stintNumber ?? 1} •{' '}
                  {endurance.activeStint?.driver.name.toUpperCase() ?? 'PILOTO'}
                </Text>
                <Text
                  style={[
                    styles.modeTagPurple,
                    endurance.isPitWindowOpen && {
                      backgroundColor: RACING_COLORS.yellowBg,
                      color: RACING_COLORS.yellow,
                    },
                  ]}
                >
                  {endurance.isPitWindowOpen ? 'JANELA BOX ABERTA' : 'ENDURANCE'}
                </Text>
              </View>

              <View style={styles.stintClocksRow}>
                <View>
                  <Text style={styles.subLabel}>TEMPO STINT</Text>
                  <Text testID="stint-elapsed-value" style={[styles.stintClock, TABULAR_NUMS_STYLE]}>
                    {formatStintClock(endurance.currentStintElapsedMs)}
                  </Text>
                </View>
                <View>
                  <Text style={styles.subLabel}>JANELA PIT</Text>
                  <Text
                    testID="stint-remaining-value"
                    style={[
                      styles.stintClock,
                      TABULAR_NUMS_STYLE,
                      {
                        color: endurance.isPitWindowOpen
                          ? RACING_COLORS.yellow
                          : RACING_COLORS.textPrimary,
                      },
                    ]}
                  >
                    {formatStintClock(endurance.currentStintRemainingToTargetMs)}
                  </Text>
                </View>
              </View>

              <Pressable
                testID="pit-stop-action-button"
                onPress={onPitStopAction}
                style={[styles.pitButton, isInPit ? styles.pitButtonExit : styles.pitButtonEnter]}
              >
                <Text style={styles.pitButtonText}>
                  {isInPit ? 'SAIR DO BOX • TROCAR PILOTO' : 'PIT STOP / TROCA DE PILOTO'}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </View>
  );
};

export interface DashboardScreenProps {
  readonly launchConfig: SessionLaunchConfig;
  readonly onExitSession: () => void;
}

/**
 * Tela ativa de telemetria em corrida: mantém a tela acesa (`expo-keep-awake`),
 * trava orientação em Paisagem (`LANDSCAPE`) e alimenta o `DashboardView` com `@kartlink/core`.
 */
export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  launchConfig,
  onExitSession,
}) => {
  useKeepAwake();

  useEffect(() => {
    void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {
      // Ambientes sem controle nativo de orientação ignoram silenciosamente
    });
  }, []);

  const session = useRacingSession(launchConfig);

  return (
    <DashboardView
      trackConfig={session.trackConfig}
      snapshot={session.snapshot}
      currentTimestampMs={session.currentTimestampMs}
      messages={session.messages}
      gpsStatus={session.gpsStatus}
      syncStats={session.syncStats}
      currentSpeedMps={session.currentSpeedMps}
      maxLapSpeedMps={session.maxLapSpeedMps}
      onPitStopAction={session.handlePitStopAction}
      onAcknowledgeMessage={session.handleAcknowledgeMessage}
      onExitSession={onExitSession}
    />
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: RACING_COLORS.background,
    padding: 8,
    gap: 8,
  },
  gridRow: {
    flex: 1,
    flexDirection: 'row',
    gap: 8,
  },
  quadrant: {
    flex: 1,
    backgroundColor: RACING_COLORS.surface,
    borderColor: RACING_COLORS.border,
    borderWidth: 2,
    borderRadius: 12,
    padding: 12,
    justifyContent: 'space-between',
  },
  quadrantHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  quadrantLabel: {
    color: RACING_COLORS.textMuted,
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1,
  },
  trackBadge: {
    color: RACING_COLORS.cyan,
    fontSize: 11,
    fontWeight: '800',
  },
  giantTimer: {
    color: RACING_COLORS.textPrimary,
    fontSize: 54,
    fontWeight: '900',
    letterSpacing: 1,
    textAlign: 'center',
  },
  deltaBox: {
    gap: 6,
  },
  deltaHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  subLabel: {
    color: RACING_COLORS.textMuted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  deltaValue: {
    fontSize: 28,
    fontWeight: '900',
  },
  deltaBarTrack: {
    height: 10,
    backgroundColor: RACING_COLORS.background,
    borderRadius: 5,
    overflow: 'hidden',
  },
  deltaBarFill: {
    height: '100%',
    borderRadius: 5,
  },
  exitBtn: {
    backgroundColor: RACING_COLORS.surfaceElevated,
    borderColor: RACING_COLORS.borderStrong,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  exitBtnText: {
    color: RACING_COLORS.textMuted,
    fontSize: 10,
    fontWeight: '800',
  },
  sectorsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  sectorCard: {
    flex: 1,
    backgroundColor: RACING_COLORS.background,
    borderColor: RACING_COLORS.border,
    borderWidth: 2,
    borderRadius: 8,
    padding: 8,
    alignItems: 'center',
  },
  sectorCardPurple: {
    backgroundColor: RACING_COLORS.purpleBg,
    borderColor: RACING_COLORS.purple,
  },
  sectorCardGreen: {
    backgroundColor: RACING_COLORS.greenBg,
    borderColor: RACING_COLORS.green,
  },
  sectorValue: {
    fontSize: 28,
    fontWeight: '900',
    marginTop: 2,
  },
  recordsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  recordItem: {
    flex: 1,
  },
  bestLapValue: {
    color: RACING_COLORS.purple,
    fontSize: 22,
    fontWeight: '900',
  },
  idealLapValue: {
    color: RACING_COLORS.green,
    fontSize: 22,
    fontWeight: '900',
  },
  lapCounterBadge: {
    color: RACING_COLORS.textPrimary,
    backgroundColor: RACING_COLORS.surfaceElevated,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 6,
    fontSize: 13,
    fontWeight: '900',
    overflow: 'hidden',
  },
  paceMainRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  paceValue: {
    color: RACING_COLORS.textPrimary,
    fontSize: 34,
    fontWeight: '900',
  },
  trendBadge: {
    borderWidth: 2,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  trendText: {
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  statusStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: RACING_COLORS.border,
    paddingTop: 6,
  },
  statusText: {
    color: RACING_COLORS.textMuted,
    fontSize: 11,
    fontWeight: '700',
  },
  syncBadge: {
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  dynamicContainer: {
    flex: 1,
    justifyContent: 'space-between',
  },
  modeTagCyan: {
    backgroundColor: RACING_COLORS.cyanBg,
    color: RACING_COLORS.cyan,
    fontSize: 11,
    fontWeight: '900',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  modeTagPurple: {
    backgroundColor: RACING_COLORS.purpleBg,
    color: RACING_COLORS.purple,
    fontSize: 11,
    fontWeight: '900',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  speedRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    flex: 1,
  },
  speedPrimary: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  giantSpeed: {
    color: RACING_COLORS.cyan,
    fontSize: 64,
    fontWeight: '900',
  },
  speedUnit: {
    color: RACING_COLORS.textMuted,
    fontSize: 18,
    fontWeight: '800',
  },
  maxSpeedBox: {
    alignItems: 'flex-end',
    backgroundColor: RACING_COLORS.background,
    borderColor: RACING_COLORS.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  maxSpeedValue: {
    color: RACING_COLORS.textPrimary,
    fontSize: 22,
    fontWeight: '900',
  },
  stintClocksRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  stintClock: {
    color: RACING_COLORS.textPrimary,
    fontSize: 32,
    fontWeight: '900',
  },
  pitButton: {
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 12,
    alignItems: 'center',
    borderWidth: 2,
  },
  pitButtonEnter: {
    backgroundColor: RACING_COLORS.yellowBg,
    borderColor: RACING_COLORS.yellow,
  },
  pitButtonExit: {
    backgroundColor: RACING_COLORS.greenBg,
    borderColor: RACING_COLORS.green,
  },
  pitButtonText: {
    color: RACING_COLORS.textPrimary,
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
});
