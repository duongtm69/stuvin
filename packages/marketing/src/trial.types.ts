/**
 * packages/marketing/src/trial.types.ts
 *
 * DTOs and Domain Errors for Trial Booking & CRM Conversion.
 */

import { MarketingDomainError } from './types.ts'

export interface BookTrialPayload {
  fullName: string
  phoneNumber: string
  classSessionId: string
  trialSource?: string | undefined
  note?: string | undefined
}

export interface BookTrialResult {
  success: boolean
  leadId: string
  studentId: string
  customerProfileId?: string
  enrollmentId: string
  staffTaskId?: string
  isNewLead: boolean
  isNewStudent: boolean
}

export { LeadAlreadyConvertedError } from './types.ts'

export class ClassFullError extends MarketingDomainError {
  constructor(message = 'Lớp học đã đủ số lượng học viên, không thể đăng ký tập thử.') {
    super(message, 'CLASS_FULL', 400)
  }
}

export class ClassSessionNotFoundError extends MarketingDomainError {
  constructor(message = 'Ca học không tồn tại hoặc đã bị xóa.') {
    super(message, 'CLASS_SESSION_NOT_FOUND', 404)
  }
}

export class ClassSessionNotAvailableError extends MarketingDomainError {
  constructor(message = 'Ca học không ở trạng thái mở đăng ký (SCHEDULED).') {
    super(message, 'CLASS_SESSION_NOT_AVAILABLE', 400)
  }
}
