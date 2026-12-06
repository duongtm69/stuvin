import { describe, it, expect } from 'vitest'

/**
 * DST Recurrence Regression Test (P0 Gate)
 * Rule: Recurring schedules in wall-clock time (e.g. 08:00 America/New_York)
 * must preserve 08:00 wall-clock time across Daylight Saving Time transitions.
 */

function generateWeeklySessions(
  dtstartLocal: { year: number; month: number; day: number; hour: number; minute: number },
  timezone: string,
  count: number,
): Date[] {
  const result: Date[] = []
  // Generate dates by advancing week by week in target wall-clock timezone
  for (let i = 0; i < count; i++) {
    // Construct local date string representation
    const targetDay = dtstartLocal.day + i * 7
    const tempDate = new Date(Date.UTC(dtstartLocal.year, dtstartLocal.month - 1, targetDay, dtstartLocal.hour, dtstartLocal.minute))
    
    // Format to ISO-like local wall clock in target timezone
    const y = tempDate.getUTCFullYear()
    const m = String(tempDate.getUTCMonth() + 1).padStart(2, '0')
    const d = String(tempDate.getUTCDate()).padStart(2, '0')
    const hh = String(dtstartLocal.hour).padStart(2, '0')
    const mm = String(dtstartLocal.minute).padStart(2, '0')
    
    // Parse as wall clock in target timezone using Intl
    // Target wall clock: `${y}-${m}-${d} ${hh}:${mm}:00`
    // Convert wall clock in timezone -> Date object (UTC timestamp)
    const isoString = `${y}-${m}-${d}T${hh}:${mm}:00`
    
    // Find UTC offset for this specific date in target timezone
    const formatPart = (tz: string, date: Date, type: string) =>
      new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
        .formatToParts(date)
        .find((p) => p.type === type)?.value

    // Iterative resolution for local wall-clock string to UTC Date
    let utc = new Date(`${isoString}Z`)
    for (let attempt = 0; attempt < 3; attempt++) {
      const localHour = parseInt(formatPart(timezone, utc, 'hour') || '0', 10)
      const diffHours = dtstartLocal.hour - (localHour === 24 ? 0 : localHour)
      if (diffHours === 0) break
      utc = new Date(utc.getTime() + diffHours * 3600 * 1000)
    }
    result.push(utc)
  }
  return result
}

describe('DST Recurrence — Wall-Clock Time Preservation', () => {
  it('1. Monday 08:00 America/New_York retains 08:00 local time across Spring DST transition (March 2026)', () => {
    // March 8, 2026 is DST Spring Forward in US Eastern Time
    // Monday March 2, 2026 -> 08:00 EST (UTC-5) = 13:00 UTC
    // Monday March 9, 2026 -> 08:00 EDT (UTC-4) = 12:00 UTC

    const dates = generateWeeklySessions(
      { year: 2026, month: 3, day: 2, hour: 8, minute: 0 },
      'America/New_York',
      4,
    )

    expect(dates).toHaveLength(4)

    // Format all dates in America/New_York wall-clock time
    const localTimes = dates.map((d) => {
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
      return formatter.format(d)
    })

    // Every generated session must be 08:00 wall-clock time in America/New_York
    localTimes.forEach((time) => {
      expect(time).toBe('08:00')
    })

    // Verify UTC timestamps reflect offset shift (March 2 = 13:00 UTC, March 9 = 12:00 UTC)
    expect(dates[0]?.toISOString()).toContain('T13:00:00')
    expect(dates[1]?.toISOString()).toContain('T12:00:00')
  })

  it('2. Monday 08:00 America/New_York retains 08:00 local time across Fall DST transition (November 2026)', () => {
    // Nov 1, 2026 is DST Fall Back in US Eastern Time
    // Monday Oct 26, 2026 -> 08:00 EDT (UTC-4) = 12:00 UTC
    // Monday Nov 2, 2026  -> 08:00 EST (UTC-5) = 13:00 UTC

    const dates = generateWeeklySessions(
      { year: 2026, month: 10, day: 26, hour: 8, minute: 0 },
      'America/New_York',
      4,
    )

    expect(dates).toHaveLength(4)

    const localTimes = dates.map((d) => {
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
      return formatter.format(d)
    })

    localTimes.forEach((time) => {
      expect(time).toBe('08:00')
    })

    expect(dates[0]?.toISOString()).toContain('T12:00:00')
    expect(dates[1]?.toISOString()).toContain('T13:00:00')
  })
})
