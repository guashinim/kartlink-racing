import path from 'node:path';
import { defineConfig } from 'vitest/config';

const mocksDir = path.resolve(__dirname, 'src/test/mocks');

export default defineConfig({
  esbuild: {
    jsx: 'automatic',
  },
  resolve: {
    alias: {
      '@kartlink/core': path.resolve(__dirname, '../../packages/core/src/index.ts'),
      'react-native': path.resolve(mocksDir, 'react-native.tsx'),
      'expo-location': path.resolve(mocksDir, 'expo-location.ts'),
      'expo-keep-awake': path.resolve(mocksDir, 'expo-keep-awake.ts'),
      'expo-haptics': path.resolve(mocksDir, 'expo-haptics.ts'),
      'expo-screen-orientation': path.resolve(mocksDir, 'expo-screen-orientation.ts'),
      'expo-sqlite': path.resolve(mocksDir, 'expo-sqlite.ts'),
      'expo-status-bar': path.resolve(mocksDir, 'expo-status-bar.tsx'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    reporters: ['verbose'],
  },
});
