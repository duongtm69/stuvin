import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['node_modules/**'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      'react-native': path.resolve(__dirname, './tests/mocks/react-native.ts'),
      'expo-secure-store': path.resolve(__dirname, './tests/mocks/expo-secure-store.ts'),
      'expo-linking': path.resolve(__dirname, './tests/mocks/expo-linking.ts'),
      'expo-status-bar': path.resolve(__dirname, './tests/mocks/expo-status-bar.ts'),
      'expo-constants': path.resolve(__dirname, './tests/mocks/expo-constants.ts'),
      'expo-network': path.resolve(__dirname, './tests/mocks/expo-network.ts'),
      'expo-image': path.resolve(__dirname, './tests/mocks/expo-image.ts'),
    },
  },
})
