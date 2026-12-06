import { describe, expect, it } from 'vitest'
import { appointmentStartAt, appointmentLocalTime, appointmentTimeIntent } from '../lib/appointment-time'

describe('Studio appointment time', () => {
  it('converts studio wall time while keeping a timezone-independent retry intent', () => {
    expect(appointmentStartAt('2031-04-12T09:00', 'Asia/Ho_Chi_Minh').toISOString()).toBe('2031-04-12T02:00:00.000Z')
    expect(appointmentTimeIntent('2031-04-12T09:00')).toBe(appointmentTimeIntent('2031-04-12T09:00:00.000'))
    expect(appointmentLocalTime(new Date('2031-04-12T02:00Z'), 'Asia/Ho_Chi_Minh')).toEqual({ date: '2031-04-12', time: '09:00' })
  })
  it('supports fractional offsets and milliseconds', () => {
    expect(appointmentStartAt('2027-01-05T09:30:12.123', 'Asia/Kathmandu').toISOString()).toBe('2027-01-05T03:45:12.123Z')
  })
  it('uses explicit offsets for ambiguous fall-back times', () => {
    expect(appointmentStartAt('2026-11-01T01:30:00-04:00', 'America/New_York').toISOString()).toBe('2026-11-01T05:30:00.000Z')
    expect(appointmentStartAt('2026-11-01T01:30:00-05:00', 'America/New_York').toISOString()).toBe('2026-11-01T06:30:00.000Z')
    expect(appointmentTimeIntent('2026-11-01T01:30:00-04:00')).toBe(appointmentTimeIntent('2026-11-01T05:30:00Z'))
  })
  it('rejects ambiguous fall-back wall time', () => {
    expect(() => appointmentStartAt('2026-11-01T01:30', 'America/New_York')).toThrow(expect.objectContaining({ code: 'APPOINTMENT_TIME_AMBIGUOUS' }))
  })
  it('rejects nonexistent spring-forward wall time', () => {
    expect(() => appointmentStartAt('2026-03-08T02:30', 'America/New_York')).toThrow(expect.objectContaining({ code: 'APPOINTMENT_TIME_NONEXISTENT' }))
  })
  it('uses the correct date across midnight', () => {
    expect(appointmentLocalTime(new Date('2026-10-28T20:45Z'), 'Asia/Ho_Chi_Minh')).toEqual({ date: '2026-10-29', time: '03:45' })
  })
  it('rejects calendar rollover, invalid clocks and invalid timezone configuration', () => {
    for (const value of ['2026-02-30T09:00', '2026-01-01T25:00', '2026-01-01T10:70', 'not-a-date']) {
      expect(() => appointmentTimeIntent(value)).toThrow(expect.objectContaining({ code: 'APPOINTMENT_TIME_INVALID' }))
    }
    expect(() => appointmentStartAt('2026-01-01T10:00', 'Not/A_Zone')).toThrow(expect.objectContaining({ code: 'APPOINTMENT_TIMEZONE_INVALID' }))
  })
})
