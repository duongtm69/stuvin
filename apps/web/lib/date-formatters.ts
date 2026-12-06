/**
 * Centralized Date & Time Formatters for STUVIN Platform.
 *
 * Rules (P0 Formatter Contract):
 * - Mandatory `timezone` parameter (e.g., Organization.timezone).
 * - Mandatory `locale` parameter (e.g., Organization.locale).
 * - NO default parameter values. Callers MUST explicitly supply timezone and locale.
 * - Business UI must never rely implicitly on browser timezone or browser locale.
 */

export function formatDate(
  date: Date | string | number,
  timezone: string,
  locale: string,
): string {
  if (!timezone || typeof timezone !== 'string') {
    throw new Error('formatDate requires an explicit timezone (e.g., Organization.timezone).')
  }
  if (!locale || typeof locale !== 'string') {
    throw new Error('formatDate requires an explicit locale (e.g., Organization.locale).')
  }

  const d = new Date(date)
  if (isNaN(d.getTime())) return ''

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

export function formatTime(
  date: Date | string | number,
  timezone: string,
  locale: string,
): string {
  if (!timezone || typeof timezone !== 'string') {
    throw new Error('formatTime requires an explicit timezone (e.g., Organization.timezone).')
  }
  if (!locale || typeof locale !== 'string') {
    throw new Error('formatTime requires an explicit locale (e.g., Organization.locale).')
  }

  const d = new Date(date)
  if (isNaN(d.getTime())) return ''

  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d)
  } catch {
    return d.toTimeString().slice(0, 5)
  }
}

export function formatDateTime(
  date: Date | string | number,
  timezone: string,
  locale: string,
): string {
  if (!timezone || typeof timezone !== 'string') {
    throw new Error('formatDateTime requires an explicit timezone (e.g., Organization.timezone).')
  }
  if (!locale || typeof locale !== 'string') {
    throw new Error('formatDateTime requires an explicit locale (e.g., Organization.locale).')
  }

  const dateStr = formatDate(date, timezone, locale)
  const timeStr = formatTime(date, timezone, locale)
  if (!dateStr) return ''
  return `${timeStr} · ${dateStr}`
}
