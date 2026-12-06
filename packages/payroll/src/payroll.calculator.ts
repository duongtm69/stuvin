/**
 * packages/payroll/src/payroll.calculator.ts
 *
 * Pure functions — không có side effects, không có DB access, không có DI.
 * Nhận data vào → trả ra ComponentDraft[]. Testable mà không cần mock bất cứ gì.
 *
 * Đây là điểm khác biệt so với teacher/class/attendance:
 * Logic tài chính (nhân rate, cộng amount, snapshot config) cần testable độc lập.
 */

import type { ComponentDraft, PayConfigSnapshot, SessionForPayroll } from './payroll.types'

// ================================================================
// resolveEffectiveTeacher
// ================================================================

/**
 * resolveEffectiveTeacher — giáo viên nào thực sự dạy buổi này?
 *
 * Ưu tiên overrideTeacherId (giáo viên thay thế) trước,
 * fallback về scheduleTeacherId (giáo viên gốc theo lịch).
 *
 * Đây là điểm duy nhất quyết định "PER_SESSION của buổi này thuộc về ai".
 */
export function resolveEffectiveTeacher(session: SessionForPayroll): string {
  return (
    session.overrideInstructorProfileId ??
    session.scheduleInstructorProfileId ??
    session.overrideTeacherId ??
    session.scheduleTeacherId ??
    ''
  )
}

export const resolveEffectiveInstructor = resolveEffectiveTeacher

// ================================================================
// findRateForPeriod
// ================================================================

/**
 * findRateForPeriod — tìm config hiệu lực tại đầu kỳ lương.
 *
 * Lý do dùng periodStart thay vì NOW():
 * → Deterministic: chạy payroll 8h sáng hay 11h đêm ra cùng kết quả.
 * → Nếu rate đổi giữa tháng, toàn bộ tháng dùng rate tại đầu kỳ (Phase 1 tradeoff đã chốt).
 *
 * @param configs - Danh sách config của giáo viên, sắp xếp từ mới nhất đến cũ nhất
 * @param periodStart - Ngày đầu tiên của kỳ lương (UTC)
 */
export function findRateForPeriod(
  configs: Array<{
    baseSalary: number | null
    ratePerSession: number | null
    currency: string
    effectiveFrom: Date
    effectiveTo: Date | null
  }>,
  periodStart: Date,
): PayConfigSnapshot {
  // Lấy config mới nhất có effectiveFrom <= periodStart
  const validConfigs = configs
    .filter((c) => c.effectiveFrom <= periodStart)
    .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())

  const config = validConfigs[0]

  if (!config) {
    throw new Error(
      `No TeacherPayConfig found effective at period start ${periodStart.toISOString()}. ` +
      `Ensure effectiveFrom is set to a date on or before the start of the payroll period.`,
    )
  }

  return {
    baseSalary: config.baseSalary != null ? Number(config.baseSalary) : null,
    ratePerSession: config.ratePerSession != null ? Number(config.ratePerSession) : null,
    currency: config.currency,
  }
}

// ================================================================
// calculateBaseSalary
// ================================================================

/**
 * calculateBaseSalary — tạo dòng BASE_SALARY component.
 *
 * Trả về null nếu giáo viên không có lương cứng (ratePerSession only).
 * Caller quyết định có skip null components không.
 */
export function calculateBaseSalary(
  config: PayConfigSnapshot,
  periodLabel: string, // VD: "8/2026"
): ComponentDraft | null {
  if (config.baseSalary == null || config.baseSalary <= 0) {
    return null
  }

  return {
    type: 'BASE_SALARY',
    amount: config.baseSalary,
    description: `Lương cứng tháng ${periodLabel}`,
  }
}

// ================================================================
// calculatePerSession
// ================================================================

/**
 * calculatePerSession — tạo dòng PER_SESSION component.
 *
 * Đếm tất cả sessions có effective teacher = teacherId.
 * Sessions phải có status = COMPLETED (đã được lọc trước khi gọi hàm này).
 *
 * Rate được SNAPSHOT tại periodStart — không phải NOW(), không phải per-session rate.
 *
 * Trả về null nếu giáo viên không có rate/buổi hoặc không có buổi nào.
 */
export function calculatePerSession(
  sessions: SessionForPayroll[],
  teacherId: string,
  config: PayConfigSnapshot,
  periodLabel: string, // VD: "8/2026"
): ComponentDraft | null {
  if (config.ratePerSession == null || config.ratePerSession <= 0) {
    return null
  }

  // Đếm buổi effective teacher = teacherId
  const taughtSessions = sessions.filter(
    (s) => resolveEffectiveTeacher(s) === teacherId,
  )

  if (taughtSessions.length === 0) {
    return null
  }

  const sessionCount = taughtSessions.length
  const amount = sessionCount * config.ratePerSession

  return {
    type: 'PER_SESSION',
    amount,
    sessionCount,
    ratePerSession: config.ratePerSession,
    description: `${sessionCount} buổi × ${config.ratePerSession.toLocaleString('vi-VN')}đ (tháng ${periodLabel})`,
  }
}

// ================================================================
// sumComponents
// ================================================================

/**
 * sumComponents — tính tổng amount từ danh sách components.
 *
 * Làm việc với number (không phải Decimal) vì calculator là pure JS.
 * Prisma Decimal được convert sang number trước khi vào đây.
 *
 * Làm tròn về 0 decimal (VND không có xu lẻ).
 */
export function sumComponents(components: ComponentDraft[]): number {
  const total = components.reduce((sum, c) => sum + c.amount, 0)
  return Math.round(total) // VND — làm tròn, không có xu lẻ
}

// ================================================================
// buildPeriodLabel
// ================================================================

/**
 * buildPeriodLabel — "2026-08" → "8/2026"
 * Dùng trong description của components.
 */
export function buildPeriodLabel(period: string): string {
  const [year, month] = period.split('-')
  return `${parseInt(month!, 10)}/${year}`
}
