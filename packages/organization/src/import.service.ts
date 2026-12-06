/**
 * packages/organization/src/import.service.ts
 *
 * STUVIN B1.7 — Pilot Studio Onboarding System & Multi-Entity CSV Data Import
 * Provides robust, tenant-isolated bulk data ingestion for Students, Customers,
 * Memberships/Packages, and Attendance history.
 */

import { prisma, withTenantContext, type Prisma, Gender, AttendanceStatus } from '@stuvin/db'
import { CustomerProfileService } from '@stuvin/customer'

export type ImportEntityType = 'students' | 'customers' | 'memberships' | 'attendance'

export interface ImportRowError {
  rowNumber: number
  field?: string
  message: string
}

export interface ImportResult {
  entity: ImportEntityType
  totalRows: number
  importedCount: number
  skippedCount: number
  errorCount: number
  errors: ImportRowError[]
}

export class TenantImportService {
  /**
   * Helper to parse CSV string into array of object records.
   * Handles UTF-8 BOM, quoted fields, and CRLF / LF line endings.
   */
  static parseCsv(csvContent: string): Record<string, string>[] {
    let content = csvContent.trim()
    // Strip UTF-8 BOM if present
    if (content.charCodeAt(0) === 0xfeff) {
      content = content.slice(1)
    }

    if (!content) return []

    const lines = this.splitCsvLines(content)
    if (lines.length < 2) return []

    const headerLine = lines[0]!
    const headers = this.parseCsvRow(headerLine).map((h) => h.trim().toLowerCase())

    const records: Record<string, string>[] = []

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i]!.trim()
      if (!line) continue

      const values = this.parseCsvRow(line)
      const record: Record<string, string> = {}

      headers.forEach((header, index) => {
        record[header] = (values[index] ?? '').trim()
      })

      records.push(record)
    }

    return records
  }

  private static splitCsvLines(content: string): string[] {
    const lines: string[] = []
    let currentLine = ''
    let inQuotes = false

    for (let i = 0; i < content.length; i++) {
      const char = content[i]
      if (char === '"') {
        inQuotes = !inQuotes
        currentLine += char
      } else if ((char === '\n' || char === '\r') && !inQuotes) {
        if (char === '\r' && content[i + 1] === '\n') {
          i++ // skip \n in \r\n
        }
        if (currentLine.trim()) {
          lines.push(currentLine)
        }
        currentLine = ''
      } else {
        currentLine += char
      }
    }

    if (currentLine.trim()) {
      lines.push(currentLine)
    }

    return lines
  }

  private static parseCsvRow(row: string): string[] {
    const values: string[] = []
    let currentValue = ''
    let inQuotes = false

    for (let i = 0; i < row.length; i++) {
      const char = row[i]
      if (char === '"') {
        if (inQuotes && row[i + 1] === '"') {
          currentValue += '"'
          i++ // skip escaped quote
        } else {
          inQuotes = !inQuotes
        }
      } else if (char === ',' && !inQuotes) {
        values.push(currentValue)
        currentValue = ''
      } else {
        currentValue += char
      }
    }

    values.push(currentValue)
    return values
  }

  /**
   * Main entry point to import data for a specific studio organization.
   */
  static async importData(
    organizationId: string,
    entity: ImportEntityType,
    csvContent: string,
  ): Promise<ImportResult> {
    const records = this.parseCsv(csvContent)

    return withTenantContext(organizationId, async (tx) => {
      switch (entity) {
        case 'students':
          return this.importStudents(organizationId, records)
        case 'customers':
          return this.importCustomers(organizationId, records)
        case 'attendance':
          return this.importAttendance(organizationId, records, tx)
        case 'memberships':
          return this.importMemberships(organizationId, records, tx)
        default:
          throw new Error(`Loại thực thể nhập dữ liệu không hỗ trợ: ${entity}`)
      }
    })
  }

  /**
   * Import Students
   */
  static async importStudents(
    organizationId: string,
    records: Record<string, string>[],
  ): Promise<ImportResult> {
    const errors: ImportRowError[] = []
    let importedCount = 0
    const skippedCount = 0

    for (let index = 0; index < records.length; index++) {
      const rowNumber = index + 2 // 1-indexed + header
      const row = records[index]!

      const fullName = row['họ và tên'] || row['fullname'] || row['name'] || row['tên học viên']
      if (!fullName) {
        errors.push({ rowNumber, field: 'fullName', message: 'Họ và tên học viên là bắt buộc' })
        continue
      }

      const phone = row['số điện thoại'] || row['phone'] || row['sđt'] || null
      const email = row['email'] || null

      let dateOfBirth: Date | null = null
      const dobRaw = row['ngày sinh'] || row['dateofbirth'] || row['dob']
      if (dobRaw) {
        const parsed = new Date(dobRaw)
        if (!isNaN(parsed.getTime())) {
          dateOfBirth = parsed
        }
      }

      let gender: Gender | null = null
      const genderRaw = (row['giới tính'] || row['gender'] || '').toUpperCase()
      if (genderRaw === 'MALE' || genderRaw === 'NAM') gender = 'MALE'
      else if (genderRaw === 'FEMALE' || genderRaw === 'NỮ') gender = 'FEMALE'
      else if (genderRaw === 'OTHER' || genderRaw === 'KHÁC') gender = 'OTHER'

      try {
        await CustomerProfileService.createProfile({
          organizationId,
          fullName,
          phone: phone || undefined,
          email: email || undefined,
          dateOfBirth: dateOfBirth || undefined,
          gender: gender || undefined,
        })
        importedCount++
      } catch (err: unknown) {
        errors.push({
          rowNumber,
          message: err instanceof Error ? err.message : 'Lỗi khi tạo bản ghi học viên',
        })
      }
    }

    return {
      entity: 'students',
      totalRows: records.length,
      importedCount,
      skippedCount,
      errorCount: errors.length,
      errors,
    }
  }

  /**
   * Import Customer CRM Profiles
   */
  static async importCustomers(
    organizationId: string,
    records: Record<string, string>[],
  ): Promise<ImportResult> {
    const errors: ImportRowError[] = []
    let importedCount = 0
    const skippedCount = 0

    for (let index = 0; index < records.length; index++) {
      const rowNumber = index + 2
      const row = records[index]!

      const fullName = row['họ và tên'] || row['fullname'] || row['name'] || row['tên khách hàng']
      if (!fullName) {
        errors.push({ rowNumber, field: 'fullName', message: 'Họ và tên khách hàng là bắt buộc' })
        continue
      }

      const phone = row['số điện thoại'] || row['phone'] || row['sđt'] || null
      const email = row['email'] || null
      const code = row['mã khách hàng'] || row['code'] || null

      let dateOfBirth: Date | null = null
      const dobRaw = row['ngày sinh'] || row['dateofbirth'] || row['dob']
      if (dobRaw) {
        const parsed = new Date(dobRaw)
        if (!isNaN(parsed.getTime())) {
          dateOfBirth = parsed
        }
      }

      let gender: Gender | null = null
      const genderRaw = (row['giới tính'] || row['gender'] || '').toUpperCase()
      if (genderRaw === 'MALE' || genderRaw === 'NAM') gender = 'MALE'
      else if (genderRaw === 'FEMALE' || genderRaw === 'NỮ') gender = 'FEMALE'
      else if (genderRaw === 'OTHER' || genderRaw === 'KHÁC') gender = 'OTHER'

      try {
        await CustomerProfileService.createProfile({
          organizationId,
          fullName,
          phone: phone || undefined,
          email: email || undefined,
          code: code || undefined,
          dateOfBirth: dateOfBirth || undefined,
          gender: gender || undefined,
        })
        importedCount++
      } catch (err: unknown) {
        errors.push({
          rowNumber,
          message: err instanceof Error ? err.message : 'Lỗi khi tạo hồ sơ khách hàng',
        })
      }
    }

    return {
      entity: 'customers',
      totalRows: records.length,
      importedCount,
      skippedCount,
      errorCount: errors.length,
      errors,
    }
  }

  /**
   * Import Attendance History
   */
  static async importAttendance(
    organizationId: string,
    records: Record<string, string>[],
    tx?: Prisma.TransactionClient,
  ): Promise<ImportResult> {
    const errors: ImportRowError[] = []
    let importedCount = 0
    const skippedCount = 0

    for (let index = 0; index < records.length; index++) {
      const rowNumber = index + 2
      const row = records[index]!

      const customerProfileId = row['mã khách hàng'] || row['mã học viên'] || row['customerprofileid'] || row['studentid'] || row['student_id']
      const classSessionId = row['mã buổi học'] || row['classsessionid'] || row['session_id']

      if (!customerProfileId || !classSessionId) {
        errors.push({
          rowNumber,
          message: 'Cả Mã khách hàng/học viên và Mã buổi học đều bắt buộc',
        })
        continue
      }

      const statusRaw = (row['trạng thái'] || row['status'] || 'PRESENT').toUpperCase()
      let status: AttendanceStatus = 'PRESENT'
      if (statusRaw === 'ABSENT' || statusRaw === 'VẮNG') status = 'ABSENT'
      else if (statusRaw === 'EXCUSED' || statusRaw === 'NGHỈ CÓ PHÉP') status = 'EXCUSED'
      else if (statusRaw === 'LATE' || statusRaw === 'MUỘN') status = 'LATE'
      else if (statusRaw === 'PENDING' || statusRaw === 'CHỜ') status = 'PENDING'

      const note = row['ghi chú'] || row['note'] || null

      try {
        await (tx ?? prisma).attendanceRecord.create({
          data: {
            organizationId,
            customerProfileId,
            classSessionId,
            status,
            recordedBy: 'csv_import',
            note,
          },
        })
        importedCount++
      } catch (err: unknown) {
        errors.push({
          rowNumber,
          message: err instanceof Error ? err.message : 'Lỗi khi ghi nhận điểm danh',
        })
      }
    }

    return {
      entity: 'attendance',
      totalRows: records.length,
      importedCount,
      skippedCount,
      errorCount: errors.length,
      errors,
    }
  }

  /**
   * Import Memberships / Offerings
   */
  static async importMemberships(
    organizationId: string,
    records: Record<string, string>[],
    tx?: Prisma.TransactionClient,
  ): Promise<ImportResult> {
    const errors: ImportRowError[] = []
    let importedCount = 0
    const skippedCount = 0

    for (let index = 0; index < records.length; index++) {
      const rowNumber = index + 2
      const row = records[index]!

      const name = row['tên gói'] || row['name'] || row['tên thẻ'] || row['tiêu đề']
      if (!name) {
        errors.push({ rowNumber, field: 'name', message: 'Tên gói tập/thẻ tập là bắt buộc' })
        continue
      }

      const priceRaw = row['giá'] || row['price'] || row['đơn giá'] || '0'
      const price = parseFloat(priceRaw.replace(/[^0-9.]/g, '')) || 0
      const description = row['mô tả'] || row['description'] || null

      try {
        await (tx ?? prisma).offering.create({
          data: {
            organizationId,
            name,
            description,
            type: 'MEMBERSHIP',
            status: 'ACTIVE',
            prices: {
              create: {
                organizationId,
                amount: price,
                currency: 'VND',
                pricingModel: 'FLAT_FEE',
                effectiveFrom: new Date(),
              },
            },
          },
        })
        importedCount++
      } catch (err: unknown) {
        errors.push({
          rowNumber,
          message: err instanceof Error ? err.message : 'Lỗi khi tạo gói tập',
        })
      }
    }

    return {
      entity: 'memberships',
      totalRows: records.length,
      importedCount,
      skippedCount,
      errorCount: errors.length,
      errors,
    }
  }
}
