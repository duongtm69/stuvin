import { describe, it, expect } from 'vitest'
import { Prisma } from '@stuvin/db'
import {
  Money,
  CurrencyMismatchError,
  InvalidCurrencyPrecisionError,
  UnsupportedCurrencyError,
} from '../src/money.ts'

describe('Canonical Money Value Object (R1-1 & R1-16)', () => {
  describe('Construction & Precision Validation', () => {
    it('creates Money for zero-decimal currencies (VND, JPY, KRW)', () => {
      const m1 = new Money(500000, 'VND')
      expect(m1.amount.toString()).toBe('500000')
      expect(m1.currency).toBe('VND')

      const m2 = new Money('1500', 'JPY')
      expect(m2.amount.toString()).toBe('1500')
      expect(m2.currency).toBe('JPY')

      const m3 = new Money(new Prisma.Decimal(25000), 'KRW')
      expect(m3.amount.toString()).toBe('25000')
      expect(m3.currency).toBe('KRW')
    })

    it('rejects fractional amounts for zero-decimal currencies', () => {
      expect(() => new Money(500000.5, 'VND')).toThrow(InvalidCurrencyPrecisionError)
      expect(() => new Money('1500.1', 'JPY')).toThrow(InvalidCurrencyPrecisionError)
      expect(() => new Money(new Prisma.Decimal('25000.01'), 'KRW')).toThrow(InvalidCurrencyPrecisionError)
    })

    it('allows trailing zeros for zero-decimal currencies if mathematically integer', () => {
      const m = new Money('500000.00', 'VND')
      expect(m.amount.toString()).toBe('500000')
    })

    it('creates Money for two-decimal currencies (USD, AUD, EUR)', () => {
      const m1 = new Money('79.90', 'AUD')
      expect(m1.amount.toString()).toBe('79.9')
      expect(m1.currency).toBe('AUD')

      const m2 = new Money(69.99, 'USD')
      expect(m2.amount.toString()).toBe('69.99')

      const m3 = new Money(new Prisma.Decimal('100.5'), 'EUR')
      expect(m3.amount.toString()).toBe('100.5')
    })

    it('rejects excess precision for two-decimal currencies', () => {
      expect(() => new Money(79.995, 'AUD')).toThrow(InvalidCurrencyPrecisionError)
      expect(() => new Money('10.123', 'USD')).toThrow(InvalidCurrencyPrecisionError)
    })

    it('creates Money for three-decimal currencies (BHD, KWD)', () => {
      const m1 = new Money('1.234', 'KWD')
      expect(m1.amount.toString()).toBe('1.234')
      expect(m1.currency).toBe('KWD')

      const m2 = new Money('2.500', 'BHD')
      expect(m2.amount.toString()).toBe('2.5')
    })

    it('rejects excess precision for three-decimal currencies', () => {
      expect(() => new Money('1.2345', 'KWD')).toThrow(InvalidCurrencyPrecisionError)
      expect(() => new Money('2.5555', 'BHD')).toThrow(InvalidCurrencyPrecisionError)
    })

    it('rejects invalid currency code format', () => {
      expect(() => new Money(100, '')).toThrow(UnsupportedCurrencyError)
      expect(() => new Money(100, 'US')).toThrow(UnsupportedCurrencyError)
      expect(() => new Money(100, 'USDAUD')).toThrow(UnsupportedCurrencyError)
    })
  })

  describe('Arithmetic Invariants & Currency Safety', () => {
    it('adds amounts of the same currency', () => {
      const m1 = new Money('50.25', 'USD')
      const m2 = new Money('10.50', 'USD')
      const sum = m1.add(m2)
      expect(sum.amount.toString()).toBe('60.75')
      expect(sum.currency).toBe('USD')
    })

    it('rejects addition of different currencies (throws CurrencyMismatchError)', () => {
      const m1 = new Money('50.00', 'USD')
      const m2 = new Money('50.00', 'AUD')
      expect(() => m1.add(m2)).toThrow(CurrencyMismatchError)
      expect(() => m1.add(new Money(500000, 'VND'))).toThrow(CurrencyMismatchError)
    })

    it('subtracts amounts of the same currency', () => {
      const m1 = new Money('100.00', 'AUD')
      const m2 = new Money('20.10', 'AUD')
      const result = m1.subtract(m2)
      expect(result.amount.toString()).toBe('79.9')
    })

    it('rejects subtraction of different currencies (throws CurrencyMismatchError)', () => {
      const m1 = new Money('100.00', 'AUD')
      const m2 = new Money('20.10', 'USD')
      expect(() => m1.subtract(m2)).toThrow(CurrencyMismatchError)
    })

    it('multiplies and deterministically rounds according to currency decimals', () => {
      const price = new Money('99.00', 'AUD')
      // 10% discount -> 99 * 0.90 = 89.10
      const discounted = price.multiply('0.90')
      expect(discounted.amount.toString()).toBe('89.1')

      // 3 items of 33.33 -> 99.99
      const item = new Money('33.33', 'USD')
      expect(item.multiply(3).amount.toString()).toBe('99.99')

      // VND multiply rounds to integer
      const vnd = new Money(1490000, 'VND')
      const halfVnd = vnd.multiply('0.5')
      expect(halfVnd.amount.toString()).toBe('745000')
    })

    it('compares amounts within the same currency', () => {
      const m1 = new Money('50.00', 'USD')
      const m2 = new Money('75.00', 'USD')
      const m3 = new Money('50.00', 'USD')

      expect(m1.lessThan(m2)).toBe(true)
      expect(m2.greaterThan(m1)).toBe(true)
      expect(m1.equals(m3)).toBe(true)
      expect(m1.greaterThanOrEqual(m3)).toBe(true)
      expect(m1.lessThanOrEqual(m3)).toBe(true)
      expect(m1.compare(m2)).toBe(-1)
      expect(m2.compare(m1)).toBe(1)
      expect(m1.compare(m3)).toBe(0)
    })

    it('rejects comparison of different currencies', () => {
      const m1 = new Money('50.00', 'USD')
      const m2 = new Money('50.00', 'EUR')
      expect(() => m1.compare(m2)).toThrow(CurrencyMismatchError)
      expect(() => m1.greaterThan(m2)).toThrow(CurrencyMismatchError)
      expect(() => m1.lessThan(m2)).toThrow(CurrencyMismatchError)
      expect(m1.equals(m2)).toBe(false)
    })

    it('checks zero, positive, negative', () => {
      expect(Money.zero('AUD').isZero()).toBe(true)
      expect(new Money('10.00', 'AUD').isPositive()).toBe(true)
      expect(new Money('-10.00', 'AUD').isNegative()).toBe(true)
      expect(Money.zero('AUD').isPositive()).toBe(false)
      expect(Money.zero('AUD').isNegative()).toBe(false)
    })
  })

  describe('Gateway Minor-Unit Round Trips (Lossless)', () => {
    it('round-trips zero-decimal currencies (VND, JPY, KRW)', () => {
      const vnd = new Money(500000, 'VND')
      const minor = vnd.toGatewayMinorUnits()
      expect(minor).toBe(500000)
      const reconstructed = Money.fromGatewayMinorUnits(minor, 'VND')
      expect(reconstructed.equals(vnd)).toBe(true)
    })

    it('round-trips two-decimal currencies (AUD, USD, EUR)', () => {
      const aud = new Money('79.90', 'AUD')
      const minor = aud.toGatewayMinorUnits()
      expect(minor).toBe(7990)
      const reconstructed = Money.fromGatewayMinorUnits(minor, 'AUD')
      expect(reconstructed.equals(aud)).toBe(true)

      const usd = new Money('69.00', 'USD')
      expect(usd.toGatewayMinorUnits()).toBe(6900)
      expect(Money.fromGatewayMinorUnits(6900, 'USD').equals(usd)).toBe(true)
    })

    it('round-trips three-decimal currencies (KWD, BHD)', () => {
      const kwd = new Money('1.234', 'KWD')
      const minor = kwd.toGatewayMinorUnits()
      expect(minor).toBe(1234)
      const reconstructed = Money.fromGatewayMinorUnits(minor, 'KWD')
      expect(reconstructed.equals(kwd)).toBe(true)
    })
  })

  describe('Static Helpers & Aggregations', () => {
    it('calculates sum of list of Money', () => {
      const items = [
        new Money('10.00', 'USD'),
        new Money('25.50', 'USD'),
        new Money('14.50', 'USD'),
      ]
      const total = Money.sum(items)
      expect(total.amount.toString()).toBe('50')
      expect(total.currency).toBe('USD')
    })

    it('calculates min and max', () => {
      const m1 = new Money('10.00', 'USD')
      const m2 = new Money('25.50', 'USD')
      const m3 = new Money('5.00', 'USD')

      expect(Money.min(m1, m2, m3).equals(m3)).toBe(true)
      expect(Money.max(m1, m2, m3).equals(m2)).toBe(true)
    })

    it('serializes to JSON and formatted string', () => {
      const m = new Money('79.90', 'AUD')
      expect(m.toJSON()).toEqual({ amount: '79.9', currency: 'AUD' })
      expect(m.format()).toBe('AUD 79.90')
      expect(m.toString()).toBe('AUD 79.9')

      const vnd = new Money(1490000, 'VND')
      expect(vnd.format()).toBe('VND 1490000')
    })
  })
})
