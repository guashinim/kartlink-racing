import React, { useState } from 'react';
import { SafeAreaView, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { SetupScreen } from './src/screens/SetupScreen';
import { RACING_COLORS } from './src/theme/colors';
import type { SessionLaunchConfig } from './src/types';

export default function App(): React.ReactElement {
  const [activeSessionConfig, setActiveSessionConfig] = useState<SessionLaunchConfig | null>(null);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      {activeSessionConfig ? (
        <DashboardScreen
          launchConfig={activeSessionConfig}
          onExitSession={() => setActiveSessionConfig(null)}
        />
      ) : (
        <SetupScreen onStartSession={setActiveSessionConfig} />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: RACING_COLORS.background,
  },
});
