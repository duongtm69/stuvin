/**
 * Typed Presentation Configuration (Phase 1 P1.8)
 *
 * Centralizes UI presentation rules, navigation structures, status presentation maps,
 * theme options, and supported locales without duplicating domain DB enums or inserting
 * arbitrary presentation constants into the database.
 */

export const SUPPORTED_LOCALES = ['vi', 'en'] as const
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number]
export const DEFAULT_LOCALE: SupportedLocale = 'vi'

export const SUPPORTED_THEMES = ['light', 'dark', 'system'] as const
export type SupportedTheme = (typeof SUPPORTED_THEMES)[number]
export const DEFAULT_THEME: SupportedTheme = 'system'

/**
 * Schedule & Session Status Presentation Map
 * Consumes canonical domain enum values
 */
export type ScheduleStatus = 'SCHEDULED' | 'ONGOING' | 'COMPLETED' | 'CANCELLED'

export interface StatusPresentation {
  bgVar: string
  borderVar: string
  textVar: string
  translationKey: string
}

export const SCHEDULE_STATUS_MAP: Record<ScheduleStatus, StatusPresentation> = {
  ONGOING: {
    bgVar: 'var(--accent-light)',
    borderVar: 'var(--accent)',
    textVar: 'var(--color-brand-mint-600)',
    translationKey: 'attendance.status.ongoing',
  },
  SCHEDULED: {
    bgVar: 'var(--primary-light)',
    borderVar: 'var(--primary)',
    textVar: 'var(--primary)',
    translationKey: 'attendance.status.scheduled',
  },
  COMPLETED: {
    bgVar: 'var(--bg-surface-raised)',
    borderVar: 'var(--border-default)',
    textVar: 'var(--text-muted)',
    translationKey: 'attendance.status.completed',
  },
  CANCELLED: {
    bgVar: 'var(--danger-bg)',
    borderVar: 'var(--danger)',
    textVar: 'var(--danger)',
    translationKey: 'attendance.status.cancelled',
  },
}
