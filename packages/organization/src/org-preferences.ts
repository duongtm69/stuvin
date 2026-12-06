/**
 * packages/organization/src/org-preferences.ts
 * Formatting & terminology helpers consuming OrganizationPreferences.
 */

import { DEFAULT_ORG_PREFERENCES, type OrganizationPreferences, type TerminologyPreset, type TerminologyConfig } from './organization.types'

export const TERMINOLOGY_PRESETS: Record<TerminologyPreset, TerminologyConfig> = {
  fitness_studio: {
    preset: 'fitness_studio',
    classLabel: 'Class',
    classPlural: 'Classes',
    teacherLabel: 'Teacher',
    teacherPlural: 'Teachers',
    studentLabel: 'Student',
    studentPlural: 'Students',
  },
  yoga_center: {
    preset: 'yoga_center',
    classLabel: 'Session',
    classPlural: 'Sessions',
    teacherLabel: 'Instructor',
    teacherPlural: 'Instructors',
    studentLabel: 'Practitioner',
    studentPlural: 'Practitioners',
  },
  dance_academy: {
    preset: 'dance_academy',
    classLabel: 'Class',
    classPlural: 'Classes',
    teacherLabel: 'Instructor',
    teacherPlural: 'Instructors',
    studentLabel: 'Dancer',
    studentPlural: 'Dancers',
  },
  tutoring: {
    preset: 'tutoring',
    classLabel: 'Lesson',
    classPlural: 'Lessons',
    teacherLabel: 'Tutor',
    teacherPlural: 'Tutors',
    studentLabel: 'Student',
    studentPlural: 'Students',
  },
}

/**
 * Format currency dynamically using tenant preferences.
 */
export function formatCurrencyAmount(
  amount: number,
  preferences: Partial<OrganizationPreferences> = {},
): string {
  const currency = preferences.currency || DEFAULT_ORG_PREFERENCES.currency
  const locale = preferences.locale || DEFAULT_ORG_PREFERENCES.locale

  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: currency === 'VND' || currency === 'JPY' ? 0 : 2,
    }).format(amount)
  } catch {
    return `${amount} ${currency}`
  }
}

/**
 * Format date dynamically using tenant preferences and timezone.
 */
export function formatDateWithPreferences(
  date: Date | string | number,
  preferences: Partial<OrganizationPreferences> = {},
): string {
  const d = new Date(date)
  if (isNaN(d.getTime())) return '—'

  const timezone = preferences.timezone || DEFAULT_ORG_PREFERENCES.timezone
  const locale = preferences.locale || DEFAULT_ORG_PREFERENCES.locale

  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d)
  } catch {
    return d.toISOString().split('T')[0] ?? ''
  }
}

/**
 * Resolve terminology config for tenant.
 */
export function getTerminologyConfig(
  preset?: TerminologyPreset,
): TerminologyConfig {
  if (!preset || !TERMINOLOGY_PRESETS[preset]) {
    return TERMINOLOGY_PRESETS.fitness_studio
  }
  return TERMINOLOGY_PRESETS[preset]
}
