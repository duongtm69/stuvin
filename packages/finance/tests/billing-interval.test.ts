/**
 * packages/finance/tests/billing-interval.test.ts
 *
 * Unit tests for billing interval calculation and calendar math (R4A-6).
 */

import { describe, it, expect } from 'vitest'
import {
  calculateNextBillingDate,
  calculatePeriodBounds,
  addMonthsClamped,
  addYearsClamped,
} from '../src/subscription/billing-interval.ts'

describe('Billing Interval & Calendar Math (R4A-6)', () => {
  describe('Day and Week Calculations', () => {
    it('calculates 1 DAY interval correctly', () => {
      const start = new Date('2026-03-10T00:00:00.000Z')
      const next = calculateNextBillingDate(start, 'DAY', 1)
      expect(next.toISOString()).toBe('2026-03-11T00:00:00.000Z')
    })

    it('calculates 2 WEEK interval correctly', () => {
      const start = new Date('2026-03-01T00:00:00.000Z')
      const next = calculateNextBillingDate(start, 'WEEK', 2)
      expect(next.toISOString()).toBe('2026-03-15T00:00:00.000Z')
    })
  })

  describe('Month-End Clamping (Edge Cases)', () => {
    it('clamps January 31 + 1 month to February 28 on a standard non-leap year', () => {
      const start = new Date('2026-01-31T12:00:00.000Z')
      const next = calculateNextBillingDate(start, 'MONTH', 1)
      expect(next.getUTCFullYear()).toBe(2026)
      expect(next.getUTCMonth()).toBe(1) // February (0-indexed)
      expect(next.getUTCDate()).toBe(28)
    })

    it('clamps January 31 + 1 month to February 29 on a leap year', () => {
      const start = new Date('2024-01-31T12:00:00.000Z')
      const next = calculateNextBillingDate(start, 'MONTH', 1)
      expect(next.getUTCFullYear()).toBe(2024)
      expect(next.getUTCMonth()).toBe(1) // February (0-indexed)
      expect(next.getUTCDate()).toBe(29)
    })

    it('clamps March 31 + 1 month to April 30', () => {
      const start = new Date('2026-03-31T00:00:00.000Z')
      const next = calculateNextBillingDate(start, 'MONTH', 1)
      expect(next.getUTCFullYear()).toBe(2026)
      expect(next.getUTCMonth()).toBe(3) // April
      expect(next.getUTCDate()).toBe(30)
    })

    it('clamps August 31 + 1 month to September 30', () => {
      const start = new Date('2026-08-31T00:00:00.000Z')
      const next = calculateNextBillingDate(start, 'MONTH', 1)
      expect(next.getUTCFullYear()).toBe(2026)
      expect(next.getUTCMonth()).toBe(8) // September
      expect(next.getUTCDate()).toBe(30)
    })

    it('calculates 3 MONTH quarterly interval with clamping', () => {
      const start = new Date('2026-08-31T00:00:00.000Z')
      const next = calculateNextBillingDate(start, 'MONTH', 3)
      expect(next.getUTCFullYear()).toBe(2026)
      expect(next.getUTCMonth()).toBe(10) // November (30 days)
      expect(next.getUTCDate()).toBe(30)
    })
  })

  describe('Year and Leap-Year Calculations', () => {
    it('clamps leap year Feb 29 + 1 year to Feb 28 on a non-leap year', () => {
      const start = new Date('2024-02-29T00:00:00.000Z')
      const next = calculateNextBillingDate(start, 'YEAR', 1)
      expect(next.getUTCFullYear()).toBe(2025)
      expect(next.getUTCMonth()).toBe(1) // February
      expect(next.getUTCDate()).toBe(28)
    })

    it('preserves Feb 29 when adding 4 years to next leap year', () => {
      const start = new Date('2024-02-29T00:00:00.000Z')
      const next = calculateNextBillingDate(start, 'YEAR', 4)
      expect(next.getUTCFullYear()).toBe(2028)
      expect(next.getUTCMonth()).toBe(1) // February
      expect(next.getUTCDate()).toBe(29)
    })
  })

  describe('calculatePeriodBounds helper', () => {
    it('returns exact start and end dates', () => {
      const start = new Date('2026-06-01T00:00:00.000Z')
      const bounds = calculatePeriodBounds(start, 'MONTH', 1)
      expect(bounds.periodStart.toISOString()).toBe('2026-06-01T00:00:00.000Z')
      expect(bounds.periodEnd.toISOString()).toBe('2026-07-01T00:00:00.000Z')
    })
  })

  describe('direct clamp helpers', () => {
    it('clamps month addition properly', () => {
      const date = new Date('2026-01-31T00:00:00.000Z')
      const clamped = addMonthsClamped(date, 1)
      expect(clamped.getUTCDate()).toBe(28)
    })

    it('clamps leap year addition properly', () => {
      const date = new Date('2024-02-29T00:00:00.000Z')
      const clamped = addYearsClamped(date, 1)
      expect(clamped.getUTCDate()).toBe(28)
    })
  })
})
