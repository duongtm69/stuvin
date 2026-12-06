import { describe, it, expect } from 'vitest'
import { formatMoney } from '../lib/money'
import { formatStudioDate, formatStudioTime } from '../lib/formatters/date'

describe('Phase 1 Item 5: Formatter Correctness Tests', () => {
  const sampleUtcDate = new Date('2026-08-10T01:30:00Z') // 01:30 UTC = 08:30 GMT+7 (Asia/Ho_Chi_Minh) = 21:30 GMT-4 (America/New_York on 2026-08-09)

  it('Scenario A: UI locale EN, Org timezone Asia/Ho_Chi_Minh, Currency VND', () => {
    // Money formatted with EN locale for 500,000 VND
    const formattedMoney = formatMoney(500000, 'VND', 'en')
    expect(formattedMoney).toMatch(/500,000/)
    expect(formattedMoney).toMatch(/VND|₫/)

    // Time formatted with EN locale but studio timezone Asia/Ho_Chi_Minh (08:30)
    const formattedTime = formatStudioTime(sampleUtcDate, 'Asia/Ho_Chi_Minh', 'en')
    expect(formattedTime).toContain('08:30')
  })

  it('Scenario B: UI locale VI, historical invoice currency USD', () => {
    // Money formatted with VI locale for historical USD invoice ($150.00)
    const formattedMoney = formatMoney(150, 'USD', 'vi')
    expect(formattedMoney).toMatch(/150/)
  })

  it('Scenario C: Browser timezone differs from Organization.timezone', () => {
    // Force studio timezone Asia/Ho_Chi_Minh regardless of runner/browser environment
    const vnTime = formatStudioTime(sampleUtcDate, 'Asia/Ho_Chi_Minh', 'en')
    const nyTime = formatStudioTime(sampleUtcDate, 'America/New_York', 'en')

    // Studio local time in VN is 08:30, NY time is 21:30
    expect(vnTime).toContain('08:30')
    expect(nyTime).toContain('21:30')
    expect(vnTime).not.toEqual(nyTime)
  })

  it('Throws error when currency or timezone is missing', () => {
    expect(() => formatMoney(100, '')).toThrowError(/formatMoney requires an explicit currency code/)
    expect(() => formatStudioDate(sampleUtcDate, '')).toThrowError(/formatStudioDate requires an explicit organizationTimezone argument/)
  })
})
