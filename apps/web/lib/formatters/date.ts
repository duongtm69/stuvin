/**
 * Canonical Studio Date & Time Formatters (Phase 1 Formatting Contract)
 *
 * Rules:
 * - Requires explicit organizationTimezone (e.g. 'Asia/Ho_Chi_Minh', 'UTC'). No silent browser timezone inference.
 * - Requires explicit uiLocale (e.g. 'vi', 'en', 'vi-VN', 'en-US'). No silent locale guessing.
 */

function resolveLocale(uiLocale: string = 'vi'): string {
  if (uiLocale === 'en' || uiLocale === 'en-US') return 'en-US'
  return 'vi-VN'
}

export function formatStudioDate(
  dateInput: string | Date | number | null | undefined,
  organizationTimezone: string,
  uiLocale: string = 'vi',
  options?: Intl.DateTimeFormatOptions,
): string {
  if (!dateInput) return '—'
  if (!organizationTimezone) {
    throw new Error('formatStudioDate requires an explicit organizationTimezone argument.')
  }

  const date = new Date(dateInput)
  if (isNaN(date.getTime())) return '—'

  const locale = resolveLocale(uiLocale)
  const defaultOptions: Intl.DateTimeFormatOptions = {
    timeZone: organizationTimezone,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...options,
  }

  try {
    return new Intl.DateTimeFormat(locale, defaultOptions).format(date)
  } catch {
    return date.toISOString().split('T')[0] ?? '—'
  }
}

export function formatStudioTime(
  dateInput: string | Date | number | null | undefined,
  organizationTimezone: string,
  uiLocale: string = 'vi',
  options?: Intl.DateTimeFormatOptions,
): string {
  if (!dateInput) return '—'
  if (!organizationTimezone) {
    throw new Error('formatStudioTime requires an explicit organizationTimezone argument.')
  }

  const date = new Date(dateInput)
  if (isNaN(date.getTime())) return '—'

  const locale = resolveLocale(uiLocale)
  const defaultOptions: Intl.DateTimeFormatOptions = {
    timeZone: organizationTimezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    ...options,
  }

  try {
    return new Intl.DateTimeFormat(locale, defaultOptions).format(date)
  } catch {
    return '—'
  }
}

export function formatStudioDateTime(
  dateInput: string | Date | number | null | undefined,
  organizationTimezone: string,
  uiLocale: string = 'vi',
): string {
  if (!dateInput) return '—'
  const dateStr = formatStudioDate(dateInput, organizationTimezone, uiLocale)
  const timeStr = formatStudioTime(dateInput, organizationTimezone, uiLocale)
  return `${dateStr} ${timeStr}`
}
