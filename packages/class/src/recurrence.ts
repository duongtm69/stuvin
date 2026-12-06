import { rrulestr } from 'rrule'

export interface OccurrenceSlot {
  startsAt: Date
  endsAt: Date
}

export interface ComputeOccurrencesOptions {
  startAt: Date
  endAt: Date
  recurringRule?: string | null
  timezone?: string
  horizonDays?: number
  maxOccurrences?: number
}

/**
 * Computes canonical occurrence instants for a ClassSchedule.
 * - For one-off classes (recurringRule is null/empty), returns a single occurrence [startAt, endAt).
 * - For recurring classes, uses rrule with explicit tzid to preserve exact local wall-clock time across DST transitions.
 * - Caps horizon to prevent unbounded multi-day recurring series materialization memory exhaustion (D03-FIND-05).
 */
export function computeScheduleOccurrences(options: ComputeOccurrencesOptions): OccurrenceSlot[] {
  const {
    startAt,
    endAt,
    recurringRule,
    timezone = 'Asia/Ho_Chi_Minh',
    horizonDays = 90,
    maxOccurrences = 180,
  } = options

  const durationMs = Math.max(15 * 60 * 1000, endAt.getTime() - startAt.getTime())

  if (!recurringRule || !recurringRule.trim()) {
    return [{ startsAt: new Date(startAt), endsAt: new Date(startAt.getTime() + durationMs) }]
  }

  const cleanRule = recurringRule.trim().startsWith('RRULE:')
    ? recurringRule.trim()
    : `RRULE:${recurringRule.trim()}`

  try {
    const rule = rrulestr(cleanRule, {
      dtstart: startAt,
      tzid: timezone,
    })

    const now = new Date()
    const windowStart = startAt
    const windowEnd = new Date(Math.max(now.getTime(), startAt.getTime()) + horizonDays * 86400000)

    const dates = rule.between(windowStart, windowEnd, true)
    if (dates.length === 0) {
      const error = new Error('Recurring rule produces no occurrences within the schedule horizon')
      ;(error as any).code = 'RECURRENCE_NO_OCCURRENCES'
      throw error
    }
    if (dates.length > maxOccurrences) {
      const error = new Error(
        `Schedule exceeds maximum occurrences limit (${maxOccurrences}). Found ${dates.length} occurrences. Please shorten the schedule horizon or adjust recurrence frequency.`,
      )
      ;(error as any).code = 'RECURRENCE_EXCEEDS_LIMIT'
      throw error
    }

    return dates.map((dt) => {
      const adjustedStart = preserveWallClockTime(dt, startAt, timezone)
      return {
        startsAt: adjustedStart,
        endsAt: new Date(adjustedStart.getTime() + durationMs),
      }
    })
  } catch (err: any) {
    if (err?.code === 'RECURRENCE_EXCEEDS_LIMIT' || err?.code === 'RECURRENCE_NO_OCCURRENCES') {
      throw err
    }
    throw new Error(`Invalid recurring rule: ${recurringRule}`, { cause: err })
  }
}

function preserveWallClockTime(dt: Date, originalStart: Date, timezone: string): Date {
  try {
    const formatPart = (date: Date, type: string) =>
      new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
        .formatToParts(date)
        .find((p) => p.type === type)?.value

    const targetHour = parseInt(formatPart(originalStart, 'hour') || '0', 10) % 24
    const targetMinute = parseInt(formatPart(originalStart, 'minute') || '0', 10)

    const currentHour = parseInt(formatPart(dt, 'hour') || '0', 10) % 24
    const currentMinute = parseInt(formatPart(dt, 'minute') || '0', 10)

    const diffMinutes = targetHour * 60 + targetMinute - (currentHour * 60 + currentMinute)
    if (diffMinutes === 0) return dt

    return new Date(dt.getTime() + diffMinutes * 60 * 1000)
  } catch {
    return dt
  }
}
