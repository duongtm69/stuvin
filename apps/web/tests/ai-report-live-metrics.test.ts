import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: 'studio_ai_report' })) }))
vi.mock('@stuvin/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'staff_ai_report' } })) } },
  requirePermission: vi.fn(async () => undefined),
  ForbiddenError: class ForbiddenError extends Error {},
}))
vi.mock('@stuvin/db', async original => ({ Prisma: (await original<typeof import('@stuvin/db')>()).Prisma, withTenantContext: vi.fn() }))
const cashReport = vi.hoisted(() => vi.fn())
vi.mock('@stuvin/finance', () => ({ readRecordedCashReport: cashReport }))
vi.mock('@/lib/service-factory', () => ({ createAiService: vi.fn() }))

import { withTenantContext, Prisma } from '@stuvin/db'
import { createAiService } from '@/lib/service-factory'
import { POST } from '../app/api/ai/report-insights/route'

describe('AI prompt metrics and route contract over declared cash adapter fixtures', () => {
  const generateReportInsights = vi.fn(async () => ({ summary: 'Số liệu đã phân tích.' }))
  const attendanceCount = vi.fn()
  const customerCount = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    cashReport.mockReset()
    cashReport.mockResolvedValueOnce({ net: new Prisma.Decimal(1_000_000), reviewCount: 0 }).mockResolvedValueOnce({ net: new Prisma.Decimal(500_000), reviewCount: 0 })
    attendanceCount.mockResolvedValueOnce(20).mockResolvedValueOnce(10)
    customerCount.mockResolvedValueOnce(3).mockResolvedValueOnce(8)
    const tx = {
      organization: { findUniqueOrThrow: vi.fn(async () => ({ currency: 'VND' })) },
      attendanceRecord: { count: attendanceCount },
      customerProfile: { count: customerCount },
    }
    vi.mocked(withTenantContext).mockImplementation(async (_id, callback) => callback(tx as never))
    vi.mocked(createAiService).mockReturnValue({ generateReportInsights } as never)
  })

  it('derives current and previous period metrics from the tenant database', async () => {
    const response = await POST(new NextRequest('http://localhost/api/ai/report-insights', {
      method: 'POST', body: JSON.stringify({ days: 7 }),
    }))
    expect(response.status).toBe(200)
    expect(withTenantContext).toHaveBeenCalledWith('studio_ai_report', expect.any(Function), undefined, { isolationLevel: 'RepeatableRead' })
    expect(generateReportInsights).toHaveBeenCalledWith('studio_ai_report', {
      period: '7 ngày gần nhất', currency: 'VND', totalRevenue: '1000000',
      totalAttendance: 20, newCustomers: 3, activeMemberships: 8,
      revenueGrowthPct: 100, attendanceGrowthPct: 100,
    })
    for (const query of [...attendanceCount.mock.calls, ...customerCount.mock.calls]) {
      expect(query[0].where.organizationId).toBe('studio_ai_report')
    }
    expect(cashReport).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ organizationId: 'studio_ai_report', currency: 'VND', toExclusive: true }))
    expect(attendanceCount.mock.calls[0]?.[0].where.classSession.startsAt).toBeDefined()
  })

  it('marks growth unavailable when the comparison period has no recorded activity', async () => {
    cashReport.mockReset()
    attendanceCount.mockReset()
    cashReport.mockResolvedValueOnce({ net: new Prisma.Decimal(1_000_000), reviewCount: 0 }).mockResolvedValueOnce({ net: new Prisma.Decimal(0), reviewCount: 0 })
    attendanceCount.mockResolvedValueOnce(20).mockResolvedValueOnce(0)
    const response = await POST(new NextRequest('http://localhost/api/ai/report-insights', {
      method: 'POST', body: JSON.stringify({ days: 7 }),
    }))
    expect(response.status).toBe(200)
    expect(generateReportInsights).toHaveBeenCalledWith('studio_ai_report', expect.objectContaining({
      revenueGrowthPct: null, attendanceGrowthPct: null,
    }))
  })

  it('rejects client metrics rather than passing them into the AI prompt', async () => {
    const response = await POST(new NextRequest('http://localhost/api/ai/report-insights', {
      method: 'POST', body: JSON.stringify({ days: 7, totalRevenue: 9_999_999_999 }),
    }))
    expect(response.status).toBe(400)
    expect(withTenantContext).not.toHaveBeenCalled()
    expect(generateReportInsights).not.toHaveBeenCalled()
  })
  it('never creates an AI provider request with incomplete cash metrics', async () => {
    cashReport.mockReset()
    cashReport.mockResolvedValueOnce({ net: null, reviewCount: 1 }).mockResolvedValueOnce({ net: new Prisma.Decimal(0), reviewCount: 0 })
    const response = await POST(new NextRequest('http://localhost/api/ai/report-insights', { method: 'POST', body: JSON.stringify({ days: 7 }) }))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'CASH_REPORT_RECONCILIATION_REQUIRED', currentReviewCount: 1 })
    expect(createAiService).not.toHaveBeenCalled()
    expect(generateReportInsights).not.toHaveBeenCalled()
  })

})
