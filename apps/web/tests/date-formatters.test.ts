import { describe, it, expect } from 'vitest'
import { formatDate, formatTime, formatDateTime } from '../lib/date-formatters'

describe('Centralized Date & Time Formatters (Strict P0 Contract)', () => {
  const utcDate = new Date('2026-08-10T01:30:00Z') // 01:30 UTC = 08:30 GMT+7

  it('1. formatTime respects explicit timezone Asia/Ho_Chi_Minh', () => {
    const formatted = formatTime(utcDate, 'Asia/Ho_Chi_Minh', 'vi-VN')
    expect(formatted).toContain('08:30')
  })

  it('2. formatTime respects explicit timezone America/New_York', () => {
    const formatted = formatTime(utcDate, 'America/New_York', 'en-US')
    expect(formatted).toContain('21:30')
  })

  it('3. formatDate formats date according to operational timezone', () => {
    const formattedVn = formatDate(utcDate, 'Asia/Ho_Chi_Minh', 'vi-VN')
    expect(formattedVn).toContain('10')
  })

  it('4. formatDateTime combines time and date with bullet separator', () => {
    const formatted = formatDateTime(utcDate, 'Asia/Ho_Chi_Minh', 'vi-VN')
    expect(formatted).toContain('08:30')
    expect(formatted).toContain('10')
  })

  it('5. Mandatory Contract: throws if timezone or locale is missing', () => {
    // @ts-expect-error - testing runtime contract enforcement
    expect(() => formatDate(utcDate)).toThrowError(/formatDate requires an explicit timezone/)
    // @ts-expect-error - testing runtime contract enforcement
    expect(() => formatDate(utcDate, 'Asia/Ho_Chi_Minh')).toThrowError(/formatDate requires an explicit locale/)

    // @ts-expect-error - testing runtime contract enforcement
    expect(() => formatTime(utcDate)).toThrowError(/formatTime requires an explicit timezone/)
    // @ts-expect-error - testing runtime contract enforcement
    expect(() => formatTime(utcDate, 'Asia/Ho_Chi_Minh')).toThrowError(/formatTime requires an explicit locale/)

    // @ts-expect-error - testing runtime contract enforcement
    expect(() => formatDateTime(utcDate)).toThrowError(/formatDateTime requires an explicit timezone/)
    // @ts-expect-error - testing runtime contract enforcement
    expect(() => formatDateTime(utcDate, 'Asia/Ho_Chi_Minh')).toThrowError(/formatDateTime requires an explicit locale/)
  })
})
