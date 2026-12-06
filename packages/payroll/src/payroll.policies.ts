/**
 * packages/payroll/src/payroll.policies.ts
 *
 * Permission guards cho payroll domain.
 *
 * § 12 (ARCHITECTURE.md): Permission check nằm ở tầng gọi vào (caller).
 * Các hàm require* throw ForbiddenError — caller (service) gọi trước khi làm bất cứ gì.
 *
 * payroll.view    — xem kết quả lương (OWNER, ADMIN)
 * payroll.process — tính lương, duyệt kỳ, thêm phụ cấp (OWNER only trong Phase 1)
 */

import { ForbiddenError } from '@stuvin/auth'
import type { TenantContext } from './payroll.types'
import type { PayrollPeriod } from './payroll.types'
import { PayrollPeriodStatus } from './payroll.types'

export class PayrollPolicies {
  /**
   * requireRead — đọc bất kỳ dữ liệu payroll nào.
   * Không gọi ở internal service-to-service calls (SystemContext tự có quyền).
   */
  requireRead(ctx: TenantContext): void {
    if (!ctx.permissions.includes('payroll.view')) {
      throw new ForbiddenError(
        'payroll.view permission required to read payroll data.',
      )
    }
  }

  /**
   * requireProcess — tính lương, thêm phụ cấp, duyệt kỳ.
   * Phase 1: chỉ OWNER và payroll admin có quyền này.
   */
  requireProcess(ctx: TenantContext): void {
    if (!ctx.permissions.includes('payroll.process')) {
      throw new ForbiddenError(
        'payroll.process permission required to calculate or approve payroll.',
      )
    }
  }

  /**
   * canModifyPeriod — kiểm tra kỳ lương có được sửa không.
   *
   * Trả về object (không throw) để service tự format message phù hợp.
   * LOCKED = tài chính đã chốt, bất biến.
   * PROCESSING = concurrent lock, không phải lỗi — retry sau.
   */
  canModifyPeriod(period: PayrollPeriod):
    | { modifiable: true }
    | { modifiable: false; reason: 'LOCKED' | 'PROCESSING' } {
    if (period.status === PayrollPeriodStatus.LOCKED) {
      return { modifiable: false, reason: 'LOCKED' }
    }
    if (period.status === PayrollPeriodStatus.PROCESSING) {
      return { modifiable: false, reason: 'PROCESSING' }
    }
    return { modifiable: true }
  }

  /**
   * canApprovePeriod — kỳ phải ở PROCESSED mới duyệt được.
   * DRAFT = chưa tính. PROCESSING = đang chạy. LOCKED = đã duyệt rồi.
   */
  canApprovePeriod(period: PayrollPeriod):
    | { approvable: true }
    | { approvable: false; reason: 'NOT_PROCESSED' | 'ALREADY_LOCKED'; currentStatus: string } {
    if (period.status === PayrollPeriodStatus.LOCKED) {
      return { approvable: false, reason: 'ALREADY_LOCKED', currentStatus: period.status }
    }
    if (period.status !== PayrollPeriodStatus.PROCESSED) {
      return { approvable: false, reason: 'NOT_PROCESSED', currentStatus: period.status }
    }
    return { approvable: true }
  }
}
