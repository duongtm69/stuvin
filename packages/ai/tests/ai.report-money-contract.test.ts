/** Declared provider response fixture; validates the actual serialized request, not AI delivery. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AiService, type ReportInsightRequest } from '../src/index'

describe('AI report money provider boundary', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  const data = { period: '7 ngày gần nhất', currency: 'USD', totalAttendance: 2, newCustomers: 1,
    activeMemberships: 1, revenueGrowthPct: null, attendanceGrowthPct: null }
  function fixture() {
    vi.stubEnv('GEMINI_API_KEY', 'declared-provider-fixture-key')
    const request = vi.fn(async () => ({ ok: true, status: 200,
      json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({
        summary: 'STUVIN provider contract fixture', highlights: [], warnings: [], recommendations: [],
      }) }] } }] }),
    }))
    vi.stubGlobal('fetch', request)
    return { request, service: new AiService() }
  }
  for (const amount of ['0', '60', '1000000000000059.99', '-1234.0001', '9999999999999999999999999999999999.9999']) {
    it(`serializes ${amount} without Number conversion`, async () => {
      const { request, service } = fixture()
      await service.generateReportInsights('studio_money_contract', { ...data, totalRevenue: amount })
      expect(request).toHaveBeenCalledTimes(1)
      const [, options] = vi.mocked(fetch).mock.calls[0]!
      const body = JSON.parse(String(options?.body))
      expect(body.contents[0].parts[0].text).toContain(`Doanh thu thực nhận: ${amount} USD`)
    })
  }
  for (const [name, amount] of [
    ['number', 1000000000000060], ['nonfinite number', Infinity], ['empty', ''], ['nonfinite string', 'NaN'],
    ['exponent', '1e15'], ['whitespace', '60 USD'], ['oversized', '1'.repeat(1001)],
  ] as const) {
    it(`rejects ${name} before a provider request`, async () => {
      const { request, service } = fixture()
      await expect(service.generateReportInsights('studio_money_contract', {
        ...data, totalRevenue: amount as unknown as ReportInsightRequest['totalRevenue'],
      })).rejects.toThrow()
      expect(request).not.toHaveBeenCalled()
    })
  }
})
