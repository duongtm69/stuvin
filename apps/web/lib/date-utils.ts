/**
 * date-utils.ts
 */

export function getLocalMidnightUTCBoundaries(timezone: string, now: Date = new Date()): { todayStart: Date, todayEnd: Date } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const parts = formatter.formatToParts(now)
  
  const month = parts.find(p => p.type === 'month')?.value ?? '1'
  const day = parts.find(p => p.type === 'day')?.value ?? '1'
  const year = parts.find(p => p.type === 'year')?.value ?? '1970'
  const y = parseInt(year, 10)
  const m = parseInt(month, 10)
  const d = parseInt(day, 10)
  
  const getOffsetMs = (targetTz: string) => {
    // Determine the offset for the given exact moment
    const utcDate = new Date(now.toLocaleString('en-US', { timeZone: 'UTC' }))
    const tzDate = new Date(now.toLocaleString('en-US', { timeZone: targetTz }))
    return tzDate.getTime() - utcDate.getTime()
  }
  
  const offsetMs = getOffsetMs(timezone)
  
  // Convert local midnight to UTC
  const todayStart = new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - offsetMs)
  const todayEnd = new Date(Date.UTC(y, m - 1, d + 1, 0, 0, 0) - offsetMs)
  
  return { todayStart, todayEnd }
}
