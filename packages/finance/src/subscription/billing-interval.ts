/**
 * packages/finance/src/subscription/billing-interval.ts
 *
 * Provider-neutral interval semantics and calendar math (R4A-6).
 * Handles month-end clamping and leap-year edge cases deterministically.
 */

import { type BillingIntervalUnit } from './member-subscription.types.ts'

/**
 * Adds an integer number of months to a Date, clamping to the last valid day of the resulting month.
 * Examples:
 * - 2026-01-31 + 1 MONTH -> 2026-02-28
 * - 2024-01-31 + 1 MONTH -> 2024-02-29 (Leap Year)
 * - 2026-03-31 + 1 MONTH -> 2026-04-30
 */
export function addMonthsClamped(date: Date, months: number): Date {
  const result = new Date(date.getTime())
  const originalDay = result.getUTCDate()
  
  // Set to 1st of month to avoid overflow during month change
  result.setUTCDate(1)
  result.setUTCMonth(result.getUTCMonth() + months)

  // Find max days in the target month
  const targetYear = result.getUTCFullYear()
  const targetMonth = result.getUTCMonth() // 0-indexed
  // Day 0 of next month gives the last day of targetMonth
  const maxDaysInMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()

  result.setUTCDate(Math.min(originalDay, maxDaysInMonth))
  return result
}

/**
 * Adds an integer number of years to a Date, clamping Feb 29 to Feb 28 on non-leap years.
 */
export function addYearsClamped(date: Date, years: number): Date {
  return addMonthsClamped(date, years * 12)
}

/**
 * Calculates deterministic period end from a start date given unit and count.
 */
export function calculateNextBillingDate(
  startDate: Date,
  unit: BillingIntervalUnit,
  count = 1,
): Date {
  if (count < 1) {
    throw new Error('Interval count must be at least 1')
  }

  const result = new Date(startDate.getTime())

  switch (unit) {
    case 'DAY':
      result.setUTCDate(result.getUTCDate() + count)
      return result
    case 'WEEK':
      result.setUTCDate(result.getUTCDate() + count * 7)
      return result
    case 'MONTH':
      return addMonthsClamped(startDate, count)
    case 'YEAR':
      return addYearsClamped(startDate, count)
    default: {
      const _exhaustive: never = unit
      throw new Error(`Unsupported interval unit: ${_exhaustive}`)
    }
  }
}

/**
 * Produces clean [periodStart, periodEnd] bounds.
 */
export function calculatePeriodBounds(
  startDate: Date,
  unit: BillingIntervalUnit = 'MONTH',
  count = 1,
): { periodStart: Date; periodEnd: Date } {
  const periodStart = new Date(startDate.getTime())
  const periodEnd = calculateNextBillingDate(periodStart, unit, count)
  return { periodStart, periodEnd }
}
