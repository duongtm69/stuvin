import { describe, expect, it } from 'vitest'
import { computeSnapshotSchema, dateRangeSchema } from '../src/analytics.validator'

describe('Analytics period input contracts without external services', () => {
  it('preserves a calendar-day label for studio-timezone snapshot calculation', () => {
    expect(computeSnapshotSchema.parse({ date: '2026-03-08' }).date).toBe('2026-03-08')
  })
  it('accepts an explicit offset instant without silently using the machine timezone', () => {
    const result = computeSnapshotSchema.parse({ date: '2026-03-08T03:30:00-07:00' })
    expect(result.date).toBeInstanceOf(Date); expect((result.date as Date).toISOString()).toBe('2026-03-08T10:30:00.000Z')
  })
  it('rejects invalid calendar dates and ambiguous locale input', () => {
    for (const date of ['2026-02-30', '03/08/2026', '7', '', 'not-a-date']) expect(computeSnapshotSchema.safeParse({ date }).success).toBe(false)
  })
  it('rejects reversed, empty and unbounded report periods', () => {
    for (const [from, to] of [['2026-10-24', '2026-10-23'], ['2026-10-24', '2026-10-24'], ['2020-01-01', '2026-10-24']]) {
      expect(dateRangeSchema.safeParse({ from, to }).success).toBe(false)
    }
  })
  it('accepts a valid bounded interval and gives date defaults only when omitted', () => {
    const result = dateRangeSchema.parse({ from: '2026-10-01', to: '2026-10-24' })
    expect(result.from.toISOString()).toBe('2026-10-01T00:00:00.000Z')
    expect(dateRangeSchema.safeParse({ from: '' }).success).toBe(false)
    expect(computeSnapshotSchema.parse({}).date).toBeInstanceOf(Date)
    expect(dateRangeSchema.parse({}).from).toBeInstanceOf(Date)
  })
  it('does not present a future period as observed business activity', () => {
    expect(dateRangeSchema.safeParse({ from: new Date(Date.now() - 86400_000).toISOString(), to: new Date(Date.now() + 86400_000).toISOString() }).success).toBe(false)
  })
})
