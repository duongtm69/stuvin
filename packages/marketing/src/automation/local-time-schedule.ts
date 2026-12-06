import type { Prisma } from '@stuvin/db'
import { MarketingDomainError } from '../types.ts'

export function isAutomationTimeZone(value: string): boolean {
  if (!value || value.length > 100) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch { return false }
}

/**
 * Resolve a local wall clock using PostgreSQL's timezone database, independently
 * of the server/session timezone. DST gaps move forward by the transition;
 * repeated times use the offset after the transition (PostgreSQL's rule).
 * Store the resulting instant once; a later studio preference change must not
 * move an already scheduled execution.
 */
export async function nextAutomationLocalTime(
  tx: Prisma.TransactionClient,
  timeOfDay: string,
  timezone: string,
  referenceTime?: Date,
): Promise<Date> {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(timeOfDay)) {
    throw new MarketingDomainError('Automation time must be HH:mm', 'INVALID_AUTOMATION_TIME', 400)
  }
  if (!isAutomationTimeZone(timezone)) {
    throw new MarketingDomainError('Automation timezone is invalid', 'INVALID_AUTOMATION_TIMEZONE', 400)
  }
  const [zone] = await tx.$queryRaw<Array<{ name: string }>>`
    SELECT name FROM pg_timezone_names WHERE lower(name)=lower(${timezone}) LIMIT 1
  `
  if (!zone) throw new MarketingDomainError('Automation timezone is unavailable', 'INVALID_AUTOMATION_TIMEZONE', 400)
  const [result] = await tx.$queryRaw<Array<{ scheduledFor: Date }>>`
    WITH reference AS (
      SELECT COALESCE(${referenceTime ?? null}::timestamptz, clock_timestamp()) AS instant
    ), candidates AS (
      SELECT (((instant AT TIME ZONE ${zone.name})::date + days.day_offset)
        + ${timeOfDay}::time) AT TIME ZONE ${zone.name} AS scheduled, instant
      FROM reference CROSS JOIN generate_series(0, 2) AS days(day_offset)
    )
    SELECT scheduled AS "scheduledFor" FROM candidates
    WHERE scheduled > instant ORDER BY scheduled ASC LIMIT 1
  `
  if (!result) throw new MarketingDomainError('Automation time could not be scheduled', 'INVALID_AUTOMATION_TIME', 400)
  return result.scheduledFor
}
