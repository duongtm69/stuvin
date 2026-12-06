/**
 * apps/web/tests/money-formatter.test.ts
 *
 * Unit tests for Money Formatter (Gate 8):
 * - 300,000 VND -> correct VND display
 * - 120 USD -> correct USD display
 * - 120 SGD -> correct SGD display
 * - Missing currency -> explicit Error thrown, zero silent VND fallback.
 */

import { describe, it, expect } from 'vitest'
import { formatMoney } from '../lib/money'

describe('Gate 8: Money Formatter Unit Tests', () => {
  it('formats 300,000 VND correctly', () => {
    const result = formatMoney(300000, 'VND')
    expect(result).toMatch(/300\.000/)
    expect(result).toMatch(/₫/)
  })

  it('formats 120 USD correctly', () => {
    const result = formatMoney(120, 'USD')
    expect(result).toMatch(/120/)
  })

  it('formats 120 SGD correctly', () => {
    const result = formatMoney(120, 'SGD')
    expect(result).toMatch(/120/)
  })

  it('throws an explicit error when currency parameter is missing or empty', () => {
    expect(() => formatMoney(300000, '')).toThrowError(/formatMoney requires an explicit currency code/)
    expect(() => Reflect.apply(formatMoney, null, [300000, undefined])).toThrowError(/formatMoney requires an explicit currency code/)
  })
  it('keeps the three minor-unit digits of KWD', () => {
    expect(formatMoney('1.234', 'KWD', 'en')).toContain('1.234')
  })
  it('uses currency precision for JPY and CLF rather than a two-digit cap', () => {
    expect(formatMoney('1234.5', 'JPY', 'en')).toContain('1,235')
    expect(formatMoney('1.2345', 'CLF', 'en')).toContain('1.2345')
  })
  it('keeps exact decimal strings beyond binary-number precision', () => {
    expect(formatMoney('9007199254740991.11', 'USD', 'en')).toBe('$9,007,199,254,740,991.11')
    expect(formatMoney('9999999999999999.99', 'USD', 'en')).toBe('$9,999,999,999,999,999.99')
  })
  it('rounds exact decimal ties away from zero and carries into the integer part', () => {
    expect(formatMoney('999.995', 'USD', 'en')).toBe('$1,000.00')
    expect(formatMoney('-0.005', 'USD', 'en')).toBe('-$0.01')
    expect(formatMoney('1.2345', 'KWD', 'en')).toContain('1.235')
  })
  it('does not pretend missing or invalid amounts are recorded zero', () => {
    for (const amount of [null, undefined, '', ' ', 'not-an-amount', '12USD', '0x10', NaN, Infinity, -Infinity]) expect(formatMoney(amount, 'USD', 'en')).toBe('—')
    expect(formatMoney(0, 'USD', 'en')).toBe('$0.00')
  })
  it('handles signed fractional and scientific decimal strings', () => {
    expect(formatMoney('-.5', 'USD', 'en')).toBe('-$0.50')
    expect(formatMoney('6e-3', 'USD', 'en')).toBe('$0.01')
    expect(formatMoney('1.25e3', 'USD', 'en')).toBe('$1,250.00')
    expect(formatMoney('1e9999999', 'USD', 'en')).toBe('—')
  })
  it('preserves locale and currency affixes against Intl exact-string formatting', () => {
    for (const currency of ['USD', 'VND', 'JPY', 'KWD', 'SGD', 'CLF']) for (const locale of ['vi', 'en']) {
      const formatter = new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'vi-VN', { style: 'currency', currency })
      for (const amount of ['0', '-0', '.5', '1.005', '-1.2345', '1234567.8912', '9.99995e2']) {
        expect(formatMoney(amount, currency, locale)).toBe(Reflect.apply(formatter.format, formatter, [amount]))
      }
    }
  })
})
