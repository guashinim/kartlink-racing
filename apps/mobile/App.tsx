import React, { useState } from 'react';
import { SafeAreaView, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { SetupScreen } from './src/screens/SetupScreen';
import { getThemeColors, type ThemeMode } from './src/theme/colors';
import type { SessionLaunchConfig } from './src/types';

export default function App(): React.ReactElement {
  const [activeSessionConfig, setActiveSessionConfig] = useState<SessionLaunchConfig | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>('dark');

  const colors = getThemeColors(themeMode);
  const toggleTheme = () => setThemeMode((prev) => (prev === 'dark' ? 'sunlight' : 'dark'));

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar style={themeMode === 'sunlight' ? 'dark' : 'light'} />
      {activeSessionConfig ? (
        <DashboardScreen
          launchConfig={activeSessionConfig}
          themeMode={themeMode}
          onToggleTheme={toggleTheme}
          onExitSession={() => setActiveSessionConfig(null)}
        />
      ) : (
        <SetupScreen
          themeMode={themeMode}
          onToggleTheme={toggleTheme}
          onStartSession={setActiveSessionConfig}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
