import { describe, expect, it } from 'vitest'
import { formatClassReviewAmount } from '../lib/class-checkout-review-contract'

describe('Exact financial values on the staff review screen', () => {
  it('preserves all database decimal digits beyond Number precision', () => {
    expect(formatClassReviewAmount('999999999999999.9999', 'VND', 'en')).toBe('999,999,999,999,999.9999 VND')
    expect(formatClassReviewAmount('999999999999999.9999', 'USD', 'vi')).toBe('999.999.999.999.999,9999 USD')
  })
  it('keeps fractional VND, negative adjustments and the explicit currency without rounding', () => {
    expect(formatClassReviewAmount('0.0001', 'VND', 'vi')).toBe('0,0001 VND')
    expect(formatClassReviewAmount('-0.0001', 'USD', 'en')).toBe('-0.0001 USD')
    expect(formatClassReviewAmount('1234.50', 'USD', 'en')).toBe('1,234.50 USD')
  })
  it('rejects invalid money rather than displaying a fabricated zero', () => {
    for (const amount of ['NaN', 'Infinity', '1e12', '12.12345', '']) expect(() => formatClassReviewAmount(amount, 'VND', 'vi')).toThrow()
    expect(() => formatClassReviewAmount('100', '', 'en')).toThrow()
  })
})
