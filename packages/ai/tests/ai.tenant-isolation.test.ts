import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { AiService } from '../src/index'

describe('AI provider request separation', () => {
  const tenantA = 'tenant_iso_ai_a'
  const tenantB = 'tenant_iso_ai_b'
  let aiService: AiService

  beforeEach(() => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key')
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ summary: '100,000,000', highlights: [], warnings: [], recommendations: [] }) }] } }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ summary: '5,000,000', highlights: [], warnings: [], recommendations: [] }) }] } }] }) }))
    aiService = new AiService()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('sends each report its own metrics without reusing prior request data', async () => {
    const resultA = await aiService.generateReportInsights(tenantA, {
      period: 'Tuần này',
      currency: 'VND',
      totalRevenue: '100000000',
      totalAttendance: 300,
      newCustomers: 50,
      activeMemberships: 200,
      revenueGrowthPct: 30,
      attendanceGrowthPct: 25,
    })

    const resultB = await aiService.generateReportInsights(tenantB, {
      period: 'Tuần này',
      currency: 'VND',
      totalRevenue: '5000000',
      totalAttendance: 10,
      newCustomers: 1,
      activeMemberships: 5,
      revenueGrowthPct: -40,
      attendanceGrowthPct: -30,
    })

    expect(resultA.summary).toContain((100000000).toLocaleString())
    expect(resultB.summary).toContain((5000000).toLocaleString())
    const prompts = vi.mocked(fetch).mock.calls.map((call) => JSON.parse(String((call[1] as RequestInit).body)).contents[0].parts[0].text as string)
    expect(prompts[0]).toContain('Doanh thu thực nhận: 100000000 VND')
    expect(prompts[1]).toContain('Doanh thu thực nhận: 5000000 VND')
  })
})
