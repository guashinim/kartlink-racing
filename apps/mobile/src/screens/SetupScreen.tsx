import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  RBC_RACING_TRACK,
  createGateFromCenterPoint,
  formatPairingCode,
  type CalibratedGate,
  type SessionDirection,
  type SessionMode,
  type TrackVariant,
} from '@kartlink/core';
import { captureCurrentGpsAnchor } from '../services/gps-service';
import { getThemeColors, RACING_COLORS, type ThemeMode } from '../theme/colors';
import type { SessionLaunchConfig } from '../types';

export interface SetupScreenProps {
  readonly onStartSession: (config: SessionLaunchConfig) => void;
  readonly themeMode?: ThemeMode;
  readonly onToggleTheme?: () => void;
}

/**
 * Tela de Setup Rápido de Sessão antes de ir para a pista:
 * - Escolha de modo (`PRACTICE_SPRINT` vs. `ENDURANCE`);
 * - Seleção de variante do RBC Racing + toggle explícito `CLOCKWISE` / `COUNTER_CLOCKWISE`;
 * - Pareamento opcional com Pit Wall (ou modo standalone offline);
 * - Assistente de Calibração Rápida de Pista usando `createGateFromCenterPoint` do `@kartlink/core`;
 * - Alternância de tema Noturno (`#09090B`) vs. Sol Forte (`#F4F4F5`) e Simulação RBC Racing.
 */
export const SetupScreen: React.FC<SetupScreenProps> = ({
  onStartSession,
  themeMode = 'dark',
  onToggleTheme,
}) => {
  const colors = getThemeColors(themeMode);
  const [variants, setVariants] = useState<readonly TrackVariant[]>(RBC_RACING_TRACK.variants);
  const [selectedVariantId, setSelectedVariantId] = useState<string>(
    RBC_RACING_TRACK.variants[0]!.id,
  );
  const [mode, setMode] = useState<SessionMode>('PRACTICE_SPRINT');
  const [direction, setDirection] = useState<SessionDirection>('CLOCKWISE');
  const [driverName, setDriverName] = useState('Piloto 1');
  const [coDriverName, setCoDriverName] = useState('Piloto 2');
  const [targetStintMinutes, setTargetStintMinutes] = useState('20');
  const [totalRaceMinutes, setTotalRaceMinutes] = useState('60');
  const [pairingCode, setPairingCode] = useState('');
  const [isStandaloneOffline, setIsStandaloneOffline] = useState(true);

  // Estado do assistente de Calibração Rápida de Pista por GPS
  const [showCalibrator, setShowCalibrator] = useState(false);
  const [customTrackName, setCustomTrackName] = useState('RBC - Traçado Custom');
  const [calibratedFinish, setCalibratedFinish] = useState<CalibratedGate | null>(null);
  const [calibratedSplit, setCalibratedSplit] = useState<CalibratedGate | null>(null);
  const [calibrationStatus, setCalibrationStatus] = useState<string | null>(null);

  const selectedVariant =
    variants.find((variant) => variant.id === selectedVariantId) ?? variants[0]!;

  const handleCaptureGate = async (role: 'FINISH_LINE' | 'SECTOR_1_SPLIT') => {
    setCalibrationStatus('Capturando GPS de alta precisão...');
    try {
      const anchor = await captureCurrentGpsAnchor();
      const gate = createGateFromCenterPoint(anchor.point, anchor.headingDeg, 8, {
        id: `custom-${role.toLowerCase()}-${Date.now()}`,
        role,
      });

      if (role === 'FINISH_LINE') {
        setCalibratedFinish(gate);
        setCalibrationStatus(
          `Chegada marcada (rumo ${Math.round(gate.headingDeg)}°, largura 16 m).`,
        );
      } else {
        setCalibratedSplit(gate);
        setCalibrationStatus(
          `Setor 1/2 marcado (rumo ${Math.round(gate.headingDeg)}°, largura 16 m).`,
        );
      }
    } catch (err) {
      setCalibrationStatus(err instanceof Error ? err.message : 'Falha ao capturar GPS.');
    }
  };

  const handleSaveCustomVariant = () => {
    if (!calibratedFinish || !calibratedSplit) {
      setCalibrationStatus('Marque primeiro a Linha de Chegada e a Divisão S1/S2.');
      return;
    }

    const lats = [
      calibratedFinish.p1.lat,
      calibratedFinish.p2.lat,
      calibratedSplit.p1.lat,
      calibratedSplit.p2.lat,
    ];
    const lons = [
      calibratedFinish.p1.lon,
      calibratedFinish.p2.lon,
      calibratedSplit.p1.lon,
      calibratedSplit.p2.lon,
    ];

    const newVariant: TrackVariant = {
      id: `custom-variant-${Date.now()}`,
      name: customTrackName.trim() || 'Traçado Calibrado GPS',
      venue: 'Calibração em Pista',
      layoutCode: 'CUSTOM',
      baseDirection: direction,
      origin: calibratedFinish.center,
      finishLine: calibratedFinish,
      sector1Split: calibratedSplit,
      boundingBox: {
        minLat: Math.min(...lats) - 0.003,
        maxLat: Math.max(...lats) + 0.003,
        minLon: Math.min(...lons) - 0.003,
        maxLon: Math.max(...lons) + 0.003,
      },
      gateToleranceMeters: 3,
      minSectorTimeMs: 6_000,
      minLapTimeMs: 20_000,
    };

    setVariants((prev) => [...prev, newVariant]);
    setSelectedVariantId(newVariant.id);
    setShowCalibrator(false);
    setCalibrationStatus(`Traçado "${newVariant.name}" salvo e selecionado!`);
  };

  const launch = (useSimulator: boolean) => {
    const parsedStint = Number.parseInt(targetStintMinutes, 10);
    const parsedRace = Number.parseInt(totalRaceMinutes, 10);

    onStartSession({
      sessionId: `sess-${Date.now()}`,
      mode,
      variant: selectedVariant,
      direction,
      primaryDriver: {
        id: 'drv-primary',
        name: driverName.trim() || 'Piloto 1',
      },
      secondaryDriver: {
        id: 'drv-secondary',
        name: coDriverName.trim() || 'Piloto 2',
      },
      ...(!isStandaloneOffline && pairingCode.trim()
        ? { pairingCode: pairingCode.trim().toUpperCase() }
        : {}),
      isStandaloneOffline,
      targetStintMinutes: Number.isFinite(parsedStint) && parsedStint > 0 ? parsedStint : 20,
      totalRaceMinutes: Number.isFinite(parsedRace) && parsedRace > 0 ? parsedRace : 60,
      useSimulator,
    });
  };

  return (
    <ScrollView
      testID="setup-screen-root"
      style={[styles.root, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.contentContainer}
      keyboardShouldPersistTaps="handled"
    >
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <View>
          <Text style={[styles.brandTitle, { color: colors.textPrimary }]}>KARTLINK RACING</Text>
          <Text style={[styles.brandSubtitle, { color: colors.textMuted }]}>
            Setup Rápido de Pista • RBC Racing &amp; Multi-Traçados
          </Text>
        </View>
        <View style={styles.headerActions}>
          {onToggleTheme ? (
            <Pressable
              testID="setup-theme-toggle"
              onPress={onToggleTheme}
              style={[
                styles.themeButton,
                {
                  backgroundColor: colors.surfaceElevated,
                  borderColor: colors.borderStrong,
                },
              ]}
            >
              <Text style={[styles.themeButtonText, { color: colors.textPrimary }]}>
                {themeMode === 'dark' ? '☀ SOL FORTE' : '☾ NOTURNO'}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            testID="setup-simulator-button"
            onPress={() => launch(true)}
            style={[
              styles.simButton,
              {
                backgroundColor: colors.surfaceElevated,
                borderColor: colors.borderStrong,
              },
            ]}
          >
            <Text style={[styles.simButtonText, { color: colors.cyan }]}>
              Rodar Simulação RBC Racing
            </Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.columns}>
        {/* Coluna Esquerda: Modo, Traçado e Sentido */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={styles.sectionLabel}>1. MODO DA SESSÃO</Text>
          <View style={styles.segmentedRow}>
            <Pressable
              testID="mode-sprint-button"
              onPress={() => setMode('PRACTICE_SPRINT')}
              style={[styles.toggleButton, mode === 'PRACTICE_SPRINT' && styles.toggleActiveCyan]}
            >
              <Text style={styles.toggleText}>PRACTICE / SPRINT</Text>
            </Pressable>
            <Pressable
              testID="mode-endurance-button"
              onPress={() => setMode('ENDURANCE')}
              style={[styles.toggleButton, mode === 'ENDURANCE' && styles.toggleActivePurple]}
            >
              <Text style={styles.toggleText}>ENDURANCE (STINTS)</Text>
            </Pressable>
          </View>

          <Text style={styles.sectionLabel}>2. TRAÇADO (RBC RACING)</Text>
          <View style={styles.variantList}>
            {variants.map((variant) => {
              const isSelected = variant.id === selectedVariant.id;
              return (
                <Pressable
                  key={variant.id}
                  testID={`variant-option-${variant.id}`}
                  onPress={() => setSelectedVariantId(variant.id)}
                  style={[styles.variantButton, isSelected && styles.variantButtonActive]}
                >
                  <Text style={styles.variantTitle}>{variant.name}</Text>
                  <Text style={styles.variantMeta}>{variant.layoutCode}</Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.sectionLabel}>3. SENTIDO DA PISTA</Text>
          <View style={styles.segmentedRow}>
            <Pressable
              testID="direction-cw-button"
              onPress={() => setDirection('CLOCKWISE')}
              style={[styles.toggleButton, direction === 'CLOCKWISE' && styles.toggleActiveGreen]}
            >
              <Text style={styles.toggleText}>HORÁRIO (CW)</Text>
            </Pressable>
            <Pressable
              testID="direction-ccw-button"
              onPress={() => setDirection('COUNTER_CLOCKWISE')}
              style={[
                styles.toggleButton,
                direction === 'COUNTER_CLOCKWISE' && styles.toggleActiveYellow,
              ]}
            >
              <Text style={styles.toggleText}>ANTI-HORÁRIO (CCW)</Text>
            </Pressable>
          </View>
        </View>

        {/* Coluna Direita: Piloto, Pareamento, Calibração e Botão Iniciar */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={styles.sectionLabel}>4. PILOTO E CONEXÃO PIT WALL</Text>
          <View style={styles.inputRow}>
            <View style={styles.inputCol}>
              <Text style={styles.fieldCaption}>Piloto Ativo</Text>
              <TextInput
                testID="input-driver-name"
                value={driverName}
                onChangeText={setDriverName}
                placeholder="Nome do piloto"
                placeholderTextColor={RACING_COLORS.textMuted}
                style={styles.input}
              />
            </View>
            {mode === 'ENDURANCE' ? (
              <View style={styles.inputCol}>
                <Text style={styles.fieldCaption}>Piloto Troca (Stint 2)</Text>
                <TextInput
                  testID="input-codriver-name"
                  value={coDriverName}
                  onChangeText={setCoDriverName}
                  placeholder="Segundo piloto"
                  placeholderTextColor={RACING_COLORS.textMuted}
                  style={styles.input}
                />
              </View>
            ) : null}
          </View>

          {mode === 'ENDURANCE' ? (
            <View style={styles.inputRow}>
              <View style={styles.inputCol}>
                <Text style={styles.fieldCaption}>Alvo Stint (min)</Text>
                <TextInput
                  value={targetStintMinutes}
                  onChangeText={setTargetStintMinutes}
                  keyboardType="numeric"
                  style={styles.input}
                />
              </View>
              <View style={styles.inputCol}>
                <Text style={styles.fieldCaption}>Corrida Total (min)</Text>
                <TextInput
                  value={totalRaceMinutes}
                  onChangeText={setTotalRaceMinutes}
                  keyboardType="numeric"
                  style={styles.input}
                />
              </View>
            </View>
          ) : null}

          <View style={styles.segmentedRow}>
            <Pressable
              onPress={() => setIsStandaloneOffline(true)}
              style={[styles.toggleButton, isStandaloneOffline && styles.toggleActiveGreen]}
            >
              <Text style={styles.toggleText}>OFFLINE LOCAL</Text>
            </Pressable>
            <Pressable
              onPress={() => setIsStandaloneOffline(false)}
              style={[styles.toggleButton, !isStandaloneOffline && styles.toggleActiveCyan]}
            >
              <Text style={styles.toggleText}>PAREAR PIT WALL</Text>
            </Pressable>
          </View>

          {!isStandaloneOffline ? (
            <TextInput
              testID="input-pairing-code"
              value={pairingCode}
              onChangeText={(text) => setPairingCode(formatPairingCode(text))}
              placeholder="Código curto (ex.: RBC-428)"
              placeholderTextColor={RACING_COLORS.textMuted}
              autoCapitalize="characters"
              style={[styles.input, { marginTop: 8 }]}
            />
          ) : null}

          <Pressable
            testID="toggle-calibrator-button"
            onPress={() => setShowCalibrator((prev) => !prev)}
            style={styles.calibratorToggle}
          >
            <Text style={styles.calibratorToggleText}>
              {showCalibrator ? 'Ocultar Calibração Rápida de Pista' : 'Calibração Rápida de Pista (GPS)'}
            </Text>
          </Pressable>

          {showCalibrator ? (
            <View testID="gate-calibrator-panel" style={styles.calibratorBox}>
              <TextInput
                value={customTrackName}
                onChangeText={setCustomTrackName}
                placeholder="Nome do novo traçado"
                placeholderTextColor={RACING_COLORS.textMuted}
                style={styles.input}
              />
              <View style={styles.segmentedRow}>
                <Pressable
                  onPress={() => void handleCaptureGate('FINISH_LINE')}
                  style={styles.calibrateActionBtn}
                >
                  <Text style={styles.calibrateActionText}>
                    {calibratedFinish ? '✓ Chegada Marcada' : 'Marcar Linha de Chegada'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleCaptureGate('SECTOR_1_SPLIT')}
                  style={styles.calibrateActionBtn}
                >
                  <Text style={styles.calibrateActionText}>
                    {calibratedSplit ? '✓ Setor 1/2 Marcado' : 'Marcar Setor 1/2'}
                  </Text>
                </Pressable>
              </View>
              <Pressable onPress={handleSaveCustomVariant} style={styles.saveVariantBtn}>
                <Text style={styles.saveVariantText}>SALVAR TRAÇADO CALIBRADO</Text>
              </Pressable>
              {calibrationStatus ? (
                <Text style={styles.calibrationStatusText}>{calibrationStatus}</Text>
              ) : null}
            </View>
          ) : null}

          <Pressable
            testID="start-live-session-button"
            onPress={() => launch(false)}
            style={styles.startButton}
          >
            <Text style={styles.startButtonText}>INICIAR TELEMETRIA AO VIVO</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: RACING_COLORS.background,
  },
  contentContainer: {
    padding: 16,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: RACING_COLORS.border,
    paddingBottom: 10,
  },
  brandTitle: {
    color: RACING_COLORS.textPrimary,
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  brandSubtitle: {
    color: RACING_COLORS.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  themeButton: {
    borderWidth: 2,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  themeButtonText: {
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  simButton: {
    backgroundColor: RACING_COLORS.surfaceElevated,
    borderColor: RACING_COLORS.borderStrong,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  simButtonText: {
    color: RACING_COLORS.cyan,
    fontSize: 12,
    fontWeight: '800',
  },
  columns: {
    flexDirection: 'row',
    gap: 14,
  },
  card: {
    flex: 1,
    backgroundColor: RACING_COLORS.surface,
    borderColor: RACING_COLORS.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 10,
  },
  sectionLabel: {
    color: RACING_COLORS.textMuted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
  },
  segmentedRow: {
    flexDirection: 'row',
    gap: 8,
  },
  toggleButton: {
    flex: 1,
    backgroundColor: RACING_COLORS.surfaceElevated,
    borderColor: RACING_COLORS.border,
    borderWidth: 2,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  toggleActiveCyan: {
    backgroundColor: RACING_COLORS.cyanBg,
    borderColor: RACING_COLORS.cyan,
  },
  toggleActivePurple: {
    backgroundColor: RACING_COLORS.purpleBg,
    borderColor: RACING_COLORS.purple,
  },
  toggleActiveGreen: {
    backgroundColor: RACING_COLORS.greenBg,
    borderColor: RACING_COLORS.green,
  },
  toggleActiveYellow: {
    backgroundColor: RACING_COLORS.yellowBg,
    borderColor: RACING_COLORS.yellow,
  },
  toggleText: {
    color: RACING_COLORS.textPrimary,
    fontSize: 12,
    fontWeight: '800',
  },
  variantList: {
    gap: 8,
  },
  variantButton: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: RACING_COLORS.surfaceElevated,
    borderColor: RACING_COLORS.border,
    borderWidth: 2,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  variantButtonActive: {
    backgroundColor: RACING_COLORS.greenBg,
    borderColor: RACING_COLORS.green,
  },
  variantTitle: {
    color: RACING_COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '800',
  },
  variantMeta: {
    color: RACING_COLORS.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
  inputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  inputCol: {
    flex: 1,
  },
  fieldCaption: {
    color: RACING_COLORS.textMuted,
    fontSize: 11,
    marginBottom: 4,
  },
  input: {
    backgroundColor: RACING_COLORS.background,
    borderColor: RACING_COLORS.borderStrong,
    borderWidth: 1,
    borderRadius: 8,
    color: RACING_COLORS.textPrimary,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    fontWeight: '600',
  },
  calibratorToggle: {
    borderColor: RACING_COLORS.borderStrong,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  calibratorToggleText: {
    color: RACING_COLORS.yellow,
    fontSize: 12,
    fontWeight: '800',
  },
  calibratorBox: {
    backgroundColor: RACING_COLORS.background,
    borderColor: RACING_COLORS.border,
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    gap: 8,
  },
  calibrateActionBtn: {
    flex: 1,
    backgroundColor: RACING_COLORS.surfaceElevated,
    borderColor: RACING_COLORS.yellow,
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  calibrateActionText: {
    color: RACING_COLORS.textPrimary,
    fontSize: 11,
    fontWeight: '800',
    textAlign: 'center',
  },
  saveVariantBtn: {
    backgroundColor: RACING_COLORS.greenBg,
    borderColor: RACING_COLORS.green,
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 8,
    alignItems: 'center',
  },
  saveVariantText: {
    color: RACING_COLORS.green,
    fontSize: 12,
    fontWeight: '900',
  },
  calibrationStatusText: {
    color: RACING_COLORS.textSecondary,
    fontSize: 11,
  },
  startButton: {
    backgroundColor: RACING_COLORS.green,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  startButtonText: {
    color: '#09090B',
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: 1,
  },
});
