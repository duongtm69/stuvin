import { describe, it, expect } from 'vitest'
import { Prisma } from '@stuvin/db'
import {
  getCurrencyDecimals,
  fromGatewayMinorUnits,
  toGatewayMinorUnits,
} from '../src/money.ts'

describe('Money & Currency Utilities (ISO 4217)', () => {
  describe('getCurrencyDecimals', () => {
    it('returns 0 for zero-decimal currencies (VND, JPY, KRW, CLP)', () => {
      expect(getCurrencyDecimals('VND')).toBe(0)
      expect(getCurrencyDecimals('vnd')).toBe(0)
      expect(getCurrencyDecimals('JPY')).toBe(0)
      expect(getCurrencyDecimals('KRW')).toBe(0)
      expect(getCurrencyDecimals('CLP')).toBe(0)
    })

    it('returns 3 for three-decimal currencies (BHD, KWD, OMR, JOD, TND)', () => {
      expect(getCurrencyDecimals('BHD')).toBe(3)
      expect(getCurrencyDecimals('kwd')).toBe(3)
      expect(getCurrencyDecimals('OMR')).toBe(3)
    })

    it('returns 2 for standard fiat currencies (USD, EUR, GBP, AUD, SGD)', () => {
      expect(getCurrencyDecimals('USD')).toBe(2)
      expect(getCurrencyDecimals('usd')).toBe(2)
      expect(getCurrencyDecimals('EUR')).toBe(2)
      expect(getCurrencyDecimals('GBP')).toBe(2)
      expect(getCurrencyDecimals('AUD')).toBe(2)
      expect(getCurrencyDecimals('SGD')).toBe(2)
    })
  })

  describe('fromGatewayMinorUnits', () => {
    it('preserves zero-decimal amounts without dividing by 100', () => {
      const vnd = fromGatewayMinorUnits(500000, 'VND')
      expect(vnd.toString()).toBe('500000')

      const jpy = fromGatewayMinorUnits(1500, 'JPY')
      expect(jpy.toString()).toBe('1500')
    })

    it('divides standard currencies by 100', () => {
      const usd = fromGatewayMinorUnits(1050, 'USD')
      expect(usd.toString()).toBe('10.5')

      const eur = fromGatewayMinorUnits(999, 'EUR')
      expect(eur.toString()).toBe('9.99')
    })

    it('divides three-decimal currencies by 1000', () => {
      const kwd = fromGatewayMinorUnits(1234, 'KWD')
      expect(kwd.toString()).toBe('1.234')
    })

    it('handles BigInt and string representations', () => {
      const bigVnd = fromGatewayMinorUnits(BigInt(1000000), 'VND')
      expect(bigVnd.toString()).toBe('1000000')

      const strUsd = fromGatewayMinorUnits('2550', 'USD')
      expect(strUsd.toString()).toBe('25.5')
    })
  })

  describe('toGatewayMinorUnits', () => {
    it('returns integer minor unit without scaling for zero-decimal currencies', () => {
      expect(toGatewayMinorUnits(500000, 'VND')).toBe(500000)
      expect(toGatewayMinorUnits(new Prisma.Decimal('799000'), 'VND')).toBe(799000)
      expect(toGatewayMinorUnits(1200, 'JPY')).toBe(1200)
    })

    it('scales standard currencies by 100', () => {
      expect(toGatewayMinorUnits(10.5, 'USD')).toBe(1050)
      expect(toGatewayMinorUnits(new Prisma.Decimal('19.99'), 'USD')).toBe(1999)
      expect(toGatewayMinorUnits('5.00', 'EUR')).toBe(500)
    })

    it('scales three-decimal currencies by 1000', () => {
      expect(toGatewayMinorUnits(1.234, 'KWD')).toBe(1234)
      expect(toGatewayMinorUnits(new Prisma.Decimal('2.5'), 'BHD')).toBe(2500)
    })
  })
})
