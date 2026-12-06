/**
 * Root eslint.config.js — lints toàn bộ monorepo từ root
 *
 * Dùng @stuvin/eslint-config/domain để enforce boundary rules.
 * Chạy: eslint . (từ root)
 */

import { config as domainConfig } from '@stuvin/eslint-config/domain'
import { nextJsConfig } from '@stuvin/eslint-config/next-js'

const nextPluginConfig = nextJsConfig.find((config) => config.plugins?.['@next/next'])

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...domainConfig,
  {
    ...nextPluginConfig,
    files: ['apps/web/**/*.{js,jsx,ts,tsx}'],
    settings: { next: { rootDir: ['apps/web/'] } },
  },
  {
    files: ['scripts/**/*.{js,mjs,cjs}', 'apps/web/next.config.js'],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        Buffer: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
        fetch: 'readonly',
        Request: 'readonly',
        Response: 'readonly',
        Headers: 'readonly',
        AbortController: 'readonly',
        TextEncoder: 'readonly',
        TextDecoder: 'readonly',
      },
    },
  },
  {
    files: ['apps/web/public/**/*.js'],
    languageOptions: {
      globals: { document: 'readonly', URL: 'readonly', fetch: 'readonly' },
    },
  },
  {
    // Relax rules for test files — mocks legitimately need `any`
    files: ['**/*.test.ts', '**/*.spec.ts', '**/tests/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    // Allow _ prefix for intentionally unused parameters (standard TS convention)
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-non-null-asserted-optional-chain': 'warn',
      '@typescript-eslint/no-require-imports': 'warn',
      'no-empty': ['warn', { allowEmptyCatch: true }],
      'prefer-const': 'warn',
      'no-useless-escape': 'warn',
    },
  },
  {
    // Node preload hooks must use CommonJS before application modules load.
    files: ['scripts/**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/.next-qa-*/**',
      '**/.next-prod-*/**',
      '**/generated/**',
      '**/.turbo/**',
      '**/scratch/**',
      'scratch/**',
      '**/playwright-report/**',
      '**/test-results/**',
      '.playwright-cli/**',
      'output/**',
      'pnpm-lock.yaml',
    ],
  },
]
