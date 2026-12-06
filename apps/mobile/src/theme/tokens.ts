/**
 * STUVIN Design System Tokens for Mobile App
 *
 * Implements canonical STUVIN V3 Design System matching STUVIN mobile app aesthetic:
 * - Royal Indigo Primary (#4f46e5 / #4338ca)
 * - Mint/Teal Brand Accent (#06b6d4)
 * - Clean neutral surfaces with soft lavender accents
 * - Modern typography hierarchy & elevation
 */

export const colors = {
  light: {
    primary: '#4f46e5',
    primaryHover: '#4338ca',
    primaryLight: '#eef2ff',
    primarySurface: '#ede9fe',
    accent: '#06b6d4',
    accentLight: '#ecfeff',
    bgApp: '#f8fafc',
    bgSurface: '#ffffff',
    bgSurfaceElevated: '#ffffff',
    bgSurfaceMuted: '#f1f5f9',
    bgSurfaceSubtle: '#f8fafc',
    textPrimary: '#0f172a',
    textSecondary: '#475569',
    textMuted: '#94a3b8',
    textInverse: '#ffffff',
    borderDefault: '#e2e8f0',
    borderSubtle: '#f1f5f9',
    borderStrong: '#cbd5e1',
    successBg: '#ecfdf5',
    successText: '#059669',
    warningBg: '#fffbeb',
    warningText: '#d97706',
    dangerBg: '#fef2f2',
    dangerText: '#ef4444',
  },
  dark: {
    primary: '#6366f1',
    primaryHover: '#4f46e5',
    primaryLight: 'rgba(99, 102, 241, 0.15)',
    primarySurface: 'rgba(99, 102, 241, 0.25)',
    accent: '#22d3ee',
    accentLight: 'rgba(34, 211, 238, 0.15)',
    bgApp: '#0b0f19',
    bgSurface: '#131b2e',
    bgSurfaceElevated: '#1e293b',
    bgSurfaceMuted: '#1e293b',
    bgSurfaceSubtle: '#182234',
    textPrimary: '#f8fafc',
    textSecondary: '#cbd5e1',
    textMuted: '#64748b',
    textInverse: '#0f172a',
    borderDefault: 'rgba(255, 255, 255, 0.12)',
    borderSubtle: 'rgba(255, 255, 255, 0.06)',
    borderStrong: 'rgba(255, 255, 255, 0.24)',
    successBg: 'rgba(16, 185, 129, 0.15)',
    successText: '#34d399',
    warningBg: 'rgba(245, 158, 11, 0.15)',
    warningText: '#fbbf24',
    dangerBg: 'rgba(239, 68, 68, 0.15)',
    dangerText: '#f87171',
  },
} as const

export const radius = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  full: 9999,
} as const

export const shadows = {
  subtle: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  card: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  elevated: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 6,
  },
} as const
