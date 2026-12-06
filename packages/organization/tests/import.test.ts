import { describe, it, expect, vi, beforeEach } from 'vitest'
import { TenantImportService } from '../src/import.service'
import { prisma } from '@stuvin/db'

const { prismaMock } = vi.hoisted(() => {
  const mock = {
    student: { create: vi.fn() },
    customerProfile: {
      create: vi.fn(),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    attendanceRecord: { create: vi.fn() },
    offering: { create: vi.fn() },
  }
  return { prismaMock: mock }
})

vi.mock('@stuvin/db', () => ({
  prisma: prismaMock,
  withTenantContext: vi.fn(async (_orgId, fn) => fn(prismaMock)),
}))

describe('TenantImportService Unit Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('parses CSV with UTF-8 BOM, quoted commas, and line endings', () => {
    const csvWithBom = '\uFEFFHọ và tên,Email,Số điện thoại\n"Nguyễn, Văn A",a@example.com,0901234567\nTrần Thị B,b@example.com,0987654321'
    const records = TenantImportService.parseCsv(csvWithBom)

    expect(records.length).toBe(2)
    expect(records[0]!['họ và tên']).toBe('Nguyễn, Văn A')
    expect(records[0]!['email']).toBe('a@example.com')
    expect(records[1]!['họ và tên']).toBe('Trần Thị B')
  })

  it('imports students and handles validation errors', async () => {
    const csv = `Họ và tên,Số điện thoại,Email,Giới tính,Ngày sinh
Lê Văn C,0911222333,c@example.com,NAM,1998-05-12
,0900000000,d@example.com,NỮ,2000-01-01`

    vi.mocked(prisma.customerProfile.create).mockResolvedValueOnce({
      id: 'stu_new_1',
      organizationId: 'org_test',
      fullName: 'Lê Văn C',
    } as any)

    const result = await TenantImportService.importData('org_test', 'students', csv)

    expect(result.totalRows).toBe(2)
    expect(result.importedCount).toBe(1)
    expect(result.errorCount).toBe(1)
    expect(result.errors[0]?.field).toBe('fullName')
    expect(prisma.customerProfile.create).toHaveBeenCalledTimes(1)
  })

  it('imports customers CRM profiles successfully', async () => {
    const csv = `Mã khách hàng,Họ và tên,Số điện thoại,Email
KH001,Phạm Minh Tuấn,0933444555,tuan@example.com`

    vi.mocked(prisma.customerProfile.create).mockResolvedValueOnce({
      id: 'cust_1',
      organizationId: 'org_test',
      fullName: 'Phạm Minh Tuấn',
    } as any)

    const result = await TenantImportService.importData('org_test', 'customers', csv)

    expect(result.totalRows).toBe(1)
    expect(result.importedCount).toBe(1)
    expect(result.errorCount).toBe(0)
    expect(prisma.customerProfile.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org_test',
        fullName: 'Phạm Minh Tuấn',
        code: 'KH001',
        phone: '0933444555',
      }),
    })
  })

  it('imports attendance history records', async () => {
    const csv = `Mã học viên,Mã buổi học,Trạng thái,Ghi chú
stu_1,session_1,PRESENT,Đến đúng giờ
stu_2,session_1,VẮNG,Nghỉ có phép`

    vi.mocked(prisma.attendanceRecord.create).mockResolvedValue({ id: 'att_1' } as any)

    const result = await TenantImportService.importData('org_test', 'attendance', csv)

    expect(result.totalRows).toBe(2)
    expect(result.importedCount).toBe(2)
    expect(prisma.attendanceRecord.create).toHaveBeenCalledTimes(2)
  })

  it('imports memberships/offerings packages', async () => {
    const csv = `Tên gói,Giá,Mô tả
Thẻ Yoga 10 Buổi,1500000,Hạn dùng 3 tháng`

    vi.mocked(prisma.offering.create).mockResolvedValueOnce({ id: 'off_1' } as any)

    const result = await TenantImportService.importData('org_test', 'memberships', csv)

    expect(result.totalRows).toBe(1)
    expect(result.importedCount).toBe(1)
    expect(prisma.offering.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org_test',
        name: 'Thẻ Yoga 10 Buổi',
        type: 'MEMBERSHIP',
      }),
    })
  })
})
