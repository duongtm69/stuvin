import { prisma, withTenantContext } from '@stuvin/db'

export type ExportEntityType = 'students' | 'customers' | 'attendance' | 'invoices' | 'classes' | 'all'
export type ExportFormat = 'csv' | 'json'

export class TenantExportService {
  /**
   * Helper to format an array of objects into RFC 4180 compliant CSV string with UTF-8 BOM
   */
  static formatCsv(rows: Record<string, unknown>[]): string {
    if (rows.length === 0) return ''

    const headers = Object.keys(rows[0]!)
    const escapeField = (val: unknown): string => {
      if (val === null || val === undefined) return ''
      let str = typeof val === 'object' ? JSON.stringify(val) : String(val)
      str = str.replace(/"/g, '""')
      // Mitigate CSV Formula Injection (CWE-1236 / OWASP)
      if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`
      }
      if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r') || str.startsWith("'")) {
        return `"${str}"`
      }
      return str
    }

    const headerLine = headers.map(escapeField).join(',')
    const dataLines = rows.map((row) => headers.map((h) => escapeField(row[h])).join(','))

    // \uFEFF ensures Excel displays UTF-8 (Vietnamese characters) correctly
    return '\uFEFF' + [headerLine, ...dataLines].join('\r\n')
  }

  /**
   * Export students (redirects to customer profiles)
   */
  static async exportStudents(organizationId: string) {
    return this.exportCustomers(organizationId)
  }

  /**
   * Export customer CRM profiles
   */
  static async exportCustomers(organizationId: string) {
    return withTenantContext(organizationId, async (tx) => {
      const customers = await tx.customerProfile.findMany({
        where: { organizationId, deletedAt: null },
        orderBy: { createdAt: 'desc' },
      })

      return customers.map((c) => ({
        ID: c.id,
        'Mã khách hàng': c.code ?? '',
        'Họ và tên': c.fullName,
        Email: c.email ?? '',
        'Số điện thoại': c.phone ?? '',
        'Giới tính': c.gender ?? '',
        'Ngày sinh': c.dateOfBirth ? c.dateOfBirth.toISOString().split('T')[0] : '',
        'Trạng thái': c.status,
        'Ngày tạo': c.createdAt.toISOString(),
      }))
    })
  }

  /**
   * Export attendance records
   */
  static async exportAttendance(organizationId: string) {
    const records = await prisma.attendanceRecord.findMany({
      where: { organizationId, deletedAt: null },
      include: {
        classSession: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    })

    return records.map((r) => ({
      ID: r.id,
      'Mã học viên': (r as any).customerProfileId ?? (r as any).studentId ?? '',
      'Mã buổi học': r.classSessionId,
      'Trạng thái': r.status,
      'Thời gian điểm danh': r.createdAt.toISOString(),
      'Ghi chú': r.note ?? '',
    }))
  }

  /**
   * Export invoices & revenue transactions
   */
  static async exportInvoices(organizationId: string) {
    const invoices = await prisma.invoice.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    })

    return invoices.map((inv) => ({
      ID: inv.id,
      'Mã thanh toán': inv.paymentCode,
      'Mã khách hàng': inv.customerProfileId ?? '',
      'Tổng tiền': inv.amount.toString(),
      'Đơn vị tiền': inv.currency,
      'Mô tả': inv.description,
      'Trạng thái': inv.status,
      'Ngày thanh toán': inv.paidAt ? inv.paidAt.toISOString() : '',
      'Ngày tạo': inv.createdAt.toISOString(),
    }))
  }

  /**
   * Export class schedules
   */
  static async exportClasses(organizationId: string) {
    const classes = await prisma.classSchedule.findMany({
      where: { organizationId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
    })

    return classes.map((cls) => ({
      ID: cls.id,
      'Tên lớp học': cls.name,
      'Sức chứa tối đa': cls.maxCapacity,
      'Trạng thái': cls.status,
      'Mô tả': cls.description ?? '',
      'Ngày bắt đầu': cls.startAt.toISOString(),
      'Ngày kết thúc': cls.endAt.toISOString(),
      'Ngày tạo': cls.createdAt.toISOString(),
    }))
  }

  /**
   * Unified export runner
   */
  static async exportData(
    organizationId: string,
    entity: ExportEntityType,
    format: ExportFormat = 'csv',
  ): Promise<{ content: string; contentType: string; filename: string }> {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)

    if (entity === 'all' || format === 'json') {
      const [students, customers, attendance, invoices, classes] = await Promise.all([
        this.exportStudents(organizationId),
        this.exportCustomers(organizationId),
        this.exportAttendance(organizationId),
        this.exportInvoices(organizationId),
        this.exportClasses(organizationId),
      ])

      const fullData = {
        organizationId,
        exportedAt: new Date().toISOString(),
        data: {
          students,
          customers,
          attendance,
          invoices,
          classes,
        },
      }

      if (format === 'json') {
        return {
          content: JSON.stringify(fullData, null, 2),
          contentType: 'application/json',
          filename: `stuvin_export_${entity}_${timestamp}.json`,
        }
      }
    }

    let rows: Record<string, unknown>[] = []
    switch (entity) {
      case 'students':
        rows = await this.exportStudents(organizationId)
        break
      case 'customers':
        rows = await this.exportCustomers(organizationId)
        break
      case 'attendance':
        rows = await this.exportAttendance(organizationId)
        break
      case 'invoices':
        rows = await this.exportInvoices(organizationId)
        break
      case 'classes':
        rows = await this.exportClasses(organizationId)
        break
      default:
        rows = await this.exportStudents(organizationId)
        break
    }

    const csv = this.formatCsv(rows)
    return {
      content: csv,
      contentType: 'text/csv; charset=utf-8',
      filename: `stuvin_export_${entity}_${timestamp}.csv`,
    }
  }
}
