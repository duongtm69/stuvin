/** React SSR over declared query responses, with no browser or provider delivery claim. */
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RevenueIntelligenceDashboard } from '../app/(dashboard)/marketing/revenue-client'

const state = vi.hoisted(() => ({ locale: 'vi', amount: '1000000000000059.99' as string | null }))
vi.mock('next-intl', () => ({ useLocale: () => state.locale }))
vi.mock('@tanstack/react-query', () => ({ useQuery: ({ queryKey }: { queryKey: string[] }) => ({
  isLoading: false, isError: false,
  data: queryKey[0] === 'revenue-intelligence'
    ? { currency: 'USD', mrr: state.amount, arr: state.amount, totalRevenueLast30Days: state.amount,
      topCustomers: state.amount === null ? [] : [{ customerId: 'declared_customer', name: 'STUVIN exact customer fixture', totalSpent: state.amount,
        activePlan: null, attendanceCount: 1, healthScore: null, segment: null }],
      activeMembersCount: 1, newCustomersLast30DaysCount: 1 }
    : { executiveHeadline: 'STUVIN declared briefing fixture', salesOpportunities: [] },
}) }))

describe('Revenue money rendering preserves every minor unit', () => {
  beforeEach(() => { state.amount = '1000000000000059.99'; state.locale = 'vi' })
  for (const [locale, exact, rounded] of [
    ['vi', '1.000.000.000.000.059,99', '1.000.000.000.000.060'],
    ['en', '1,000,000,000,000,059.99', '1,000,000,000,000,060'],
  ] as const) {
    it(`renders precise API money in ${locale}`, () => {
      state.locale = locale
      const html = renderToStaticMarkup(React.createElement(RevenueIntelligenceDashboard))
      expect(html.split(exact)).toHaveLength(5)
      expect(html).not.toContain(rounded)
    })
    it(`keeps unknown money unavailable in ${locale}`, () => {
      state.locale = locale; state.amount = null
      const html = renderToStaticMarkup(React.createElement(RevenueIntelligenceDashboard))
      expect(html).toContain('—'); expect(html).not.toContain('NaN'); expect(html).not.toContain(exact)
    })
  }
})
