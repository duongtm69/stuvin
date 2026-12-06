import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  // Match Next.js's automatic JSX runtime when exercising actual page functions.
  esbuild: { jsx: 'automatic' },
  cacheDir: './node_modules/.vite-cache',
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['e2e/**', 'node_modules/**'],
    fileParallelism: false,
  },
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(__dirname, './') },
      { find: /^@stuvin\/organization$/, replacement: path.resolve(__dirname, '../../packages/organization/src/index.ts') },
      { find: /^@stuvin\/team$/, replacement: path.resolve(__dirname, '../../packages/team/src/index.ts') },
    ],
  },
})

