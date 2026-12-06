import { describe, it, expect, vi, beforeEach } from 'vitest'
import { TenantExportService } from '../src/export.service'
import { prisma } from '@stuvin/db'

vi.mock('@stuvin/db', () => {
  const mockPrisma = {
    student: { findMany: vi.fn() },
    customerProfile: { findMany: vi.fn() },
    attendanceRecord: { findMany: vi.fn() },
    invoice: { findMany: vi.fn() },
    classSchedule: { findMany: vi.fn() },
  }
  return {
    prisma: mockPrisma,
    withTenantContext: vi.fn(async (_orgId: string, fn: any) => fn(mockPrisma)),
  }
})

describe('TenantExportService Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('formats CSV properly with escaping and UTF-8 BOM', () => {
    const rows = [
      { Name: 'Nguyễn Văn A', Note: 'Test, with comma', Desc: 'Line 1\nLine 2' },
      { Name: 'Trần Thị "B"', Note: '', Desc: 'Simple' },
    ]

    const csv = TenantExportService.formatCsv(rows)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('"Test, with comma"')
    expect(csv).toContain('"Trần Thị ""B"""')
  })

  it('sanitizes dangerous formula injection prefixes (=, +, -, @, \\t, \\r)', () => {
    const rows = [
      { Name: '=1+1', Payload: '@SUM(A1:A10)', Minus: '-5+2', Plus: '+cmd|calc' },
    ]

    const csv = TenantExportService.formatCsv(rows)
    expect(csv).toContain("\"'=1+1\"")
    expect(csv).toContain("\"'@SUM(A1:A10)\"")
    expect(csv).toContain("\"'-5+2\"")
    expect(csv).toContain("\"'+cmd|calc\"")
  })

  it('exports students strictly for the given organization', async () => {
    const mockStudents = [
      {
        id: 'stu_1',
        fullName: 'Lê Hoàng C',
        email: 'c@example.com',
        phone: '0901234567',
        dateOfBirth: new Date('2000-01-01'),
        gender: 'MALE',
        guardianName: null,
        guardianPhone: null,
        status: 'ACTIVE',
        createdAt: new Date('2026-01-01'),
      },
    ]

    vi.mocked(prisma.customerProfile.findMany).mockResolvedValueOnce(mockStudents as any)

    const res = await TenantExportService.exportData('org_abc', 'students', 'csv')
    expect(prisma.customerProfile.findMany).toHaveBeenCalledWith({
      where: { organizationId: 'org_abc', deletedAt: null },
      orderBy: { createdAt: 'desc' },
    })

    expect(res.contentType).toContain('text/csv')
    expect(res.content).toContain('Lê Hoàng C')
  })
})
