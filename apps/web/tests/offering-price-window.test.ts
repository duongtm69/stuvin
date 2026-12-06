import { describe, expect, it } from 'vitest'
import { currentOfferingPrice } from '../lib/offering-price'
import { formatMoney } from '../lib/money'

describe('Catalog price displayed at the actual effective boundary', () => {
  const prices = [
    { id: 'next', status: 'ACTIVE', effectiveFrom: '2026-10-29T00:00:00Z', effectiveTo: null, amount: '999999999999999.99', currency: 'USD' },
    { id: 'current', status: 'ACTIVE', effectiveFrom: '2026-10-01T00:00:00Z', effectiveTo: '2026-10-29T00:00:00Z', amount: '100.02', currency: 'USD' },
  ]
  it('retains the finite current range and switches exactly when the scheduled range begins', () => {
    expect(currentOfferingPrice(prices, new Date('2026-10-28T23:59:59Z'))?.id).toBe('current')
    const next = currentOfferingPrice(prices, new Date('2026-10-29T00:00:00Z'))!
    expect(next.id).toBe('next'); expect(formatMoney(next.amount, next.currency, 'en')).toBe('$999,999,999,999,999.99')
    expect(prices[0]!.id).toBe('next')
  })
  it('does not turn a future-only, expired or archived price into a payable current price', () => {
    const now = new Date('2026-10-28T23:59:59Z')
    expect(currentOfferingPrice([prices[0]!], now)).toBeUndefined()
    expect(currentOfferingPrice([{ ...prices[1]!, effectiveTo: '2026-10-28T00:00:00Z' }], now)).toBeUndefined()
    expect(currentOfferingPrice([{ ...prices[1]!, status: 'ARCHIVED' }], now)).toBeUndefined()
  })
})
