/**
 * apps/web/lib/fonts.ts
 *
 * Self-hosted fonts via next/font/local.
 * Configured with genuine Manrope and Inter font files supporting full Vietnamese diacritics.
 * Keeps builds deterministic and avoids external requests during CI or production compilation.
 *
 * Manrope  → headings, KPI values, logo, brand text
 * Inter    → body text, labels, table data, UI controls
 */

import localFont from 'next/font/local'

export const manrope = localFont({
  src: [
    {
      path: '../app/fonts/Manrope-Regular.ttf',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../app/fonts/Manrope-Medium.ttf',
      weight: '500',
      style: 'normal',
    },
    {
      path: '../app/fonts/Manrope-SemiBold.ttf',
      weight: '600',
      style: 'normal',
    },
    {
      path: '../app/fonts/Manrope-Bold.ttf',
      weight: '700',
      style: 'normal',
    },
    {
      path: '../app/fonts/Manrope-ExtraBold.ttf',
      weight: '800',
      style: 'normal',
    },
  ],
  variable: '--font-manrope',
  display: 'swap',
  preload: true,
})

export const inter = localFont({
  src: [
    {
      path: '../app/fonts/Inter-Regular.ttf',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../app/fonts/Inter-Medium.ttf',
      weight: '500',
      style: 'normal',
    },
    {
      path: '../app/fonts/Inter-SemiBold.ttf',
      weight: '600',
      style: 'normal',
    },
    {
      path: '../app/fonts/Inter-Bold.ttf',
      weight: '700',
      style: 'normal',
    },
    {
      path: '../app/fonts/Inter-ExtraBold.ttf',
      weight: '800',
      style: 'normal',
    },
  ],
  variable: '--font-inter',
  display: 'swap',
  preload: true,
})
