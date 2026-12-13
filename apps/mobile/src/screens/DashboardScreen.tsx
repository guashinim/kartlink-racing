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
import { HoldToConfirmButton } from '../components/HoldToConfirmButton';
import { PitMessageOverlay } from '../components/PitMessageOverlay';
import { useRacingSession } from '../hooks/useRacingSession';
import { getThemeColors, TABULAR_NUMS_STYLE, type ThemeMode } from '../theme/colors';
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
  readonly themeMode?: ThemeMode;
  readonly onToggleTheme?: () => void;
  readonly onPitStopAction: () => void;
  readonly onAcknowledgeMessage: (messageId: string) => void;
  readonly onExitSession: () => void;
}

/**
 * Componente visual puro do Painel de Telemetria em 4 Quadrantes (Landscape 2x2).
 * Suporta alternância instantânea entre Modo Noturno (`#09090B`) e Modo Sol Forte (`#F4F4F5`)
 * e exige Press & Hold de 1,5 s para ações de Pit Stop / Troca de Piloto.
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
  themeMode = 'dark',
  onToggleTheme,
  onPitStopAction,
  onAcknowledgeMessage,
  onExitSession,
}) => {
  const colors = getThemeColors(themeMode);
  const isSunlight = themeMode === 'sunlight';
  const quadrantBorderWidth = isSunlight ? 3 : 2;

  const { timing, pace, endurance, laps } = snapshot;
  const lastLap = laps.length > 0 ? laps[laps.length - 1]! : null;

  const liveLapElapsedMs =
    timing.currentLapStartMs !== null
      ? Math.max(0, currentTimestampMs - timing.currentLapStartMs)
      : null;

  const displayedDeltaMs = lastLap?.deltaToPreviousBestMs ?? null;
  const deltaColor =
    displayedDeltaMs === null
      ? colors.textMuted
      : displayedDeltaMs <= 0
        ? colors.green
        : colors.red;

  const deltaBarPercent =
    displayedDeltaMs === null ? 0 : Math.min(100, Math.abs(displayedDeltaMs) / 15);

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
      ? colors.green
      : pace?.trend === 'degrading'
        ? colors.red
        : colors.yellow;

  const isInPit = snapshot.status === 'IN_PIT';
  const isPendingSync = syncStats.pending > 0 || syncStats.failed > 0;

  return (
    <View
      testID="dashboard-root"
      style={[styles.root, { backgroundColor: colors.background }]}
    >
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
        <View
          testID="quadrant-1-timer"
          style={[
            styles.quadrant,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderWidth: quadrantBorderWidth,
            },
          ]}
        >
          <View style={styles.quadrantHeader}>
            <Text style={[styles.quadrantLabel, { color: colors.textMuted }]}>
              CRONÔMETRO &amp; DELTA
            </Text>
            <Text style={[styles.trackBadge, { color: colors.cyan }]}>
              {trackConfig.layoutCode} •{' '}
              {trackConfig.direction === 'CLOCKWISE' ? 'HORÁRIO' : 'ANTI-HORÁRIO'}
            </Text>
          </View>

          <Text
            testID="live-lap-timer"
            style={[styles.giantTimer, TABULAR_NUMS_STYLE, { color: colors.textPrimary }]}
          >
            {formatLapTime(liveLapElapsedMs)}
          </Text>

          <View style={styles.deltaBox}>
            <View style={styles.deltaHeaderRow}>
              <Text style={[styles.subLabel, { color: colors.textMuted }]}>
                DELTA (ÚLTIMA VOLTA)
              </Text>
              <Text
                testID="live-delta-value"
                style={[styles.deltaValue, TABULAR_NUMS_STYLE, { color: deltaColor }]}
              >
                {formatDelta(displayedDeltaMs)}
              </Text>
            </View>
            <View style={[styles.deltaBarTrack, { backgroundColor: colors.surfaceElevated }]}>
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
        <View
          testID="quadrant-2-sectors"
          style={[
            styles.quadrant,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderWidth: quadrantBorderWidth,
            },
          ]}
        >
          <View style={styles.quadrantHeader}>
            <Text style={[styles.quadrantLabel, { color: colors.textMuted }]}>
              SETORES &amp; RECORDES
            </Text>
            <View style={styles.topControls}>
              {onToggleTheme ? (
                <Pressable
                  testID="dashboard-theme-toggle"
                  onPress={onToggleTheme}
                  style={[
                    styles.exitBtn,
                    {
                      backgroundColor: colors.surfaceElevated,
                      borderColor: colors.borderStrong,
                    },
                  ]}
                >
                  <Text style={[styles.exitBtnText, { color: colors.textPrimary }]}>
                    {isSunlight ? '☾ NOTURNO' : '☀ SOL FORTE'}
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                testID="exit-session-button"
                onPress={onExitSession}
                style={[
                  styles.exitBtn,
                  {
                    backgroundColor: colors.surfaceElevated,
                    borderColor: colors.borderStrong,
                  },
                ]}
              >
                <Text style={[styles.exitBtnText, { color: colors.textMuted }]}>ENCERRAR</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.sectorsRow}>
            <View
              style={[
                styles.sectorCard,
                {
                  backgroundColor: isBestS1
                    ? colors.purpleBg
                    : displayedS1Ms !== null
                      ? colors.greenBg
                      : colors.background,
                  borderColor: isBestS1
                    ? colors.purple
                    : displayedS1Ms !== null
                      ? colors.green
                      : colors.border,
                },
              ]}
            >
              <Text style={[styles.subLabel, { color: colors.textMuted }]}>SETOR 1 (S1)</Text>
              <Text
                testID="sector-1-value"
                style={[
                  styles.sectorValue,
                  TABULAR_NUMS_STYLE,
                  { color: isBestS1 ? colors.purple : colors.textPrimary },
                ]}
              >
                {formatSectorTime(displayedS1Ms)}
              </Text>
            </View>

            <View
              style={[
                styles.sectorCard,
                {
                  backgroundColor: isBestS2
                    ? colors.purpleBg
                    : displayedS2Ms !== null
                      ? colors.greenBg
                      : colors.background,
                  borderColor: isBestS2
                    ? colors.purple
                    : displayedS2Ms !== null
                      ? colors.green
                      : colors.border,
                },
              ]}
            >
              <Text style={[styles.subLabel, { color: colors.textMuted }]}>SETOR 2 (S2)</Text>
              <Text
                testID="sector-2-value"
                style={[
                  styles.sectorValue,
                  TABULAR_NUMS_STYLE,
                  { color: isBestS2 ? colors.purple : colors.textPrimary },
                ]}
              >
                {formatSectorTime(displayedS2Ms)}
              </Text>
            </View>
          </View>

          <View style={styles.recordsRow}>
            <View style={styles.recordItem}>
              <Text style={[styles.subLabel, { color: colors.textMuted }]}>BEST LAP</Text>
              <Text
                testID="best-lap-value"
                style={[styles.bestLapValue, TABULAR_NUMS_STYLE, { color: colors.purple }]}
              >
                {formatLapTime(timing.bestLapMs)}
              </Text>
            </View>
            <View style={styles.recordItem}>
              <Text style={[styles.subLabel, { color: colors.textMuted }]}>IDEAL LAP (TEÓRICA)</Text>
              <Text
                testID="ideal-lap-value"
                style={[styles.idealLapValue, TABULAR_NUMS_STYLE, { color: colors.green }]}
              >
                {formatLapTime(timing.theoreticalBestLapMs)}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* Linha Inferior: Quadrante 3 (Pace, Voltas, GPS, Sync) + Quadrante 4 (Sprint vs. Endurance) */}
      <View style={styles.gridRow}>
        {/* QUADRANTE 3 — Ritmo / Pace, Contagem de Voltas, GPS e Fila Offline */}
        <View
          testID="quadrant-3-pace"
          style={[
            styles.quadrant,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderWidth: quadrantBorderWidth,
            },
          ]}
        >
          <View style={styles.quadrantHeader}>
            <Text style={[styles.quadrantLabel, { color: colors.textMuted }]}>
              PACE &amp; TELEMETRIA
            </Text>
            <Text
              testID="lap-counter-badge"
              style={[
                styles.lapCounterBadge,
                TABULAR_NUMS_STYLE,
                {
                  color: colors.textPrimary,
                  backgroundColor: colors.surfaceElevated,
                },
              ]}
            >
              VOLTA {timing.currentLapNumber}
            </Text>
          </View>

          <View style={styles.paceMainRow}>
            <View>
              <Text style={[styles.subLabel, { color: colors.textMuted }]}>PACE MÉDIO (LIMPO)</Text>
              <Text
                testID="pace-mean-value"
                style={[styles.paceValue, TABULAR_NUMS_STYLE, { color: colors.textPrimary }]}
              >
                {formatLapTime(pace?.meanLapTimeMs ?? null)}
              </Text>
            </View>
            <View style={[styles.trendBadge, { borderColor: trendColor }]}>
              <Text testID="pace-trend-label" style={[styles.trendText, { color: trendColor }]}>
                {formatPaceTrendLabel(pace?.trend)}
              </Text>
            </View>
          </View>

          <View style={[styles.statusStrip, { borderTopColor: colors.border }]}>
            <Text
              testID="gps-status-text"
              style={[styles.statusText, TABULAR_NUMS_STYLE, { color: colors.textMuted }]}
            >
              GPS {gpsStatus.isSimulated ? 'SIM' : 'LIVE'}: {gpsStatus.frequencyHz.toFixed(1)}Hz • ±
              {gpsStatus.accuracyMeters !== null ? `${gpsStatus.accuracyMeters.toFixed(1)}m` : '--'}
            </Text>
            <Text
              testID="sync-status-badge"
              style={[
                styles.syncBadge,
                { color: isPendingSync ? colors.yellow : colors.green },
              ]}
            >
              {isPendingSync ? `PENDING (${syncStats.pending})` : 'SYNCED'}
            </Text>
          </View>
        </View>

        {/* QUADRANTE 4 — Modo Dinâmico PRACTICE_SPRINT vs. ENDURANCE */}
        <View
          testID="quadrant-4-dynamic"
          style={[
            styles.quadrant,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderWidth: quadrantBorderWidth,
            },
          ]}
        >
          {snapshot.mode === 'PRACTICE_SPRINT' ? (
            <View testID="sprint-quadrant-content" style={styles.dynamicContainer}>
              <View style={styles.quadrantHeader}>
                <Text style={[styles.quadrantLabel, { color: colors.textMuted }]}>
                  VELOCIDADE (SPRINT)
                </Text>
                <Text
                  style={[
                    styles.modeTag,
                    { backgroundColor: colors.cyanBg, color: colors.cyan },
                  ]}
                >
                  PRACTICE / SPRINT
                </Text>
              </View>

              <View style={styles.speedRow}>
                <View style={styles.speedPrimary}>
                  <Text
                    testID="current-speed-value"
                    style={[styles.giantSpeed, TABULAR_NUMS_STYLE, { color: colors.cyan }]}
                  >
                    {formatSpeedKmh(currentSpeedMps)}
                  </Text>
                  <Text style={[styles.speedUnit, { color: colors.textMuted }]}>km/h</Text>
                </View>

                <View
                  style={[
                    styles.maxSpeedBox,
                    { backgroundColor: colors.background, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>MAX DA VOLTA</Text>
                  <Text
                    testID="max-speed-value"
                    style={[
                      styles.maxSpeedValue,
                      TABULAR_NUMS_STYLE,
                      { color: colors.textPrimary },
                    ]}
                  >
                    {formatSpeedKmh(maxLapSpeedMps)} km/h
                  </Text>
                </View>
              </View>
            </View>
          ) : (
            <View testID="endurance-quadrant-content" style={styles.dynamicContainer}>
              <View style={styles.quadrantHeader}>
                <Text
                  testID="endurance-driver-label"
                  style={[styles.quadrantLabel, { color: colors.textMuted }]}
                >
                  STINT #{endurance.activeStint?.stintNumber ?? 1} •{' '}
                  {endurance.activeStint?.driver.name.toUpperCase() ?? 'PILOTO'}
                </Text>
                <Text
                  style={[
                    styles.modeTag,
                    endurance.isPitWindowOpen
                      ? { backgroundColor: colors.yellowBg, color: colors.yellow }
                      : { backgroundColor: colors.purpleBg, color: colors.purple },
                  ]}
                >
                  {endurance.isPitWindowOpen ? 'JANELA BOX ABERTA' : 'ENDURANCE'}
                </Text>
              </View>

              <View style={styles.stintClocksRow}>
                <View>
                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>TEMPO STINT</Text>
                  <Text
                    testID="stint-elapsed-value"
                    style={[styles.stintClock, TABULAR_NUMS_STYLE, { color: colors.textPrimary }]}
                  >
                    {formatStintClock(endurance.currentStintElapsedMs)}
                  </Text>
                </View>
                <View>
                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>JANELA PIT</Text>
                  <Text
                    testID="stint-remaining-value"
                    style={[
                      styles.stintClock,
                      TABULAR_NUMS_STYLE,
                      {
                        color: endurance.isPitWindowOpen ? colors.yellow : colors.textPrimary,
                      },
                    ]}
                  >
                    {formatStintClock(endurance.currentStintRemainingToTargetMs)}
                  </Text>
                </View>
              </View>

              <HoldToConfirmButton
                testID="pit-stop-action-button"
                holdDurationMs={1_500}
                label={
                  isInPit
                    ? 'SEGURE 1,5s • SAIR DO BOX (TROCAR PILOTO)'
                    : 'SEGURE 1,5s • PIT STOP / TROCA DE PILOTO'
                }
                holdingLabel={isInPit ? 'CONFIRMANDO SAÍDA DO BOX...' : 'CONFIRMANDO ENTRADA NO BOX...'}
                onConfirm={onPitStopAction}
                backgroundColor={isInPit ? colors.greenBg : colors.yellowBg}
                borderColor={isInPit ? colors.green : colors.yellow}
                progressColor={isInPit ? colors.green : colors.yellow}
                textColor={colors.textPrimary}
              />
            </View>
          )}
        </View>
      </View>
    </View>
  );
};

export interface DashboardScreenProps {
  readonly launchConfig: SessionLaunchConfig;
  readonly themeMode?: ThemeMode;
  readonly onToggleTheme?: () => void;
  readonly onExitSession: () => void;
}

/**
 * Tela ativa de telemetria em corrida: mantém a tela acesa (`expo-keep-awake`),
 * trava orientação em Paisagem (`LANDSCAPE`) e alimenta o `DashboardView` com `@kartlink/core`.
 */
export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  launchConfig,
  themeMode = 'dark',
  onToggleTheme,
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
      themeMode={themeMode}
      onToggleTheme={onToggleTheme}
      onPitStopAction={session.handlePitStopAction}
      onAcknowledgeMessage={session.handleAcknowledgeMessage}
      onExitSession={onExitSession}
    />
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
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
    borderRadius: 12,
    padding: 12,
    justifyContent: 'space-between',
  },
  quadrantHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  topControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  quadrantLabel: {
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1,
  },
  trackBadge: {
    fontSize: 11,
    fontWeight: '800',
  },
  giantTimer: {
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
    borderRadius: 5,
    overflow: 'hidden',
  },
  deltaBarFill: {
    height: '100%',
    borderRadius: 5,
  },
  exitBtn: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  exitBtnText: {
    fontSize: 10,
    fontWeight: '900',
  },
  sectorsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  sectorCard: {
    flex: 1,
    borderWidth: 2,
    borderRadius: 8,
    padding: 8,
    alignItems: 'center',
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
    fontSize: 22,
    fontWeight: '900',
  },
  idealLapValue: {
    fontSize: 22,
    fontWeight: '900',
  },
  lapCounterBadge: {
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
    paddingTop: 6,
  },
  statusText: {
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
  modeTag: {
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
    fontSize: 64,
    fontWeight: '900',
  },
  speedUnit: {
    fontSize: 18,
    fontWeight: '800',
  },
  maxSpeedBox: {
    alignItems: 'flex-end',
    borderWidth: 2,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  maxSpeedValue: {
    fontSize: 22,
    fontWeight: '900',
  },
  stintClocksRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  stintClock: {
    fontSize: 32,
    fontWeight: '900',
  },
});
