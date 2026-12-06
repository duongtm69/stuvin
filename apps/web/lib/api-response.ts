/**
 * api-response.ts — Shared response helpers for Route Handlers
 *
 * All route handlers use handleApiError(err) in their catch blocks.
 * This centralizes error mapping and keeps route handlers thin.
 */

import { ZodError } from 'zod'
import { ForbiddenError } from '@stuvin/auth'

// ----------------------------------------------------------------
// Domain error types (lightweight, no imports from domain packages)
// ----------------------------------------------------------------

function isNotFoundError(err: unknown): boolean {
  if (!(err instanceof Error)) return false
  return (
    err.constructor.name.includes('NotFound') ||
    err.message.toLowerCase().includes('not found') ||
    err.message.includes('DOMAIN_NOT_FOUND') ||
    err.message.includes('INVOICE_NOT_FOUND') ||
    err.message.includes('ORGANIZATION_NOT_FOUND') ||
    err.message.includes('TASK_NOT_FOUND') ||
    ('code' in err && (
      (err as { code: string }).code === 'NOT_FOUND' ||
      (err as { code: string }).code === 'DOMAIN_NOT_FOUND' ||
      (err as { code: string }).code === 'INVOICE_NOT_FOUND' ||
      (err as { code: string }).code === 'ORGANIZATION_NOT_FOUND' ||
      (err as { code: string }).code === 'TASK_NOT_FOUND'
    ))
  )
}

function isPrismaUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Error &&
    err.constructor.name === 'PrismaClientKnownRequestError' &&
    'code' in err &&
    (err as { code: string }).code === 'P2002'
  )
}

// ----------------------------------------------------------------
// Error handler
// ----------------------------------------------------------------

export function handleApiError(err: unknown): Response {
  if (err instanceof Error && err.constructor.name === 'OfferingCatalogError' && 'code' in err) {
    const code = String(err.code)
    const status = code === 'CONCURRENCY_CONFLICT' ? 409 : code === 'NOT_FOUND' ? 404 : 400
    return Response.json({ error: err.message, code }, { status, headers: { 'Cache-Control': 'private, no-store' } })
  }

  const marketingStatuses: Record<string, number> = {
    MARKETING_PROVIDER_UNAVAILABLE: 503, MARKETING_DELIVERY_NOT_REGISTERED: 503,
    MARKETING_DELIVERY_CONFLICT: 409, MARKETING_WEBHOOK_CONFLICT: 409,
    PROVIDER_EVIDENCE_REQUIRED: 409, UNSAFE_DELIVERY_RETRY: 409,
    INVALID_DELIVERY_RECONCILIATION: 409, INVALID_WEBHOOK: 400,
  }
  if (err instanceof Error && 'code' in err && typeof err.code === 'string' && marketingStatuses[err.code]) {
    return Response.json({ error: err.message, code: err.code }, { status: marketingStatuses[err.code]!, ...(err.code === 'MARKETING_DELIVERY_NOT_REGISTERED' ? { headers: { 'retry-after': '5' } } : {}) })
  }
  if (
    err instanceof Error && (
      err.name === 'UnauthorizedError' ||
      err.message === 'Unauthorized' ||
      ('statusCode' in err && (err as { statusCode: number }).statusCode === 401) ||
      ('code' in err && (err as { code: string }).code === 'UNAUTHORIZED')
    )
  ) {
    return Response.json(
      { error: 'Unauthorized', code: 'UNAUTHORIZED' },
      { status: 401 },
    )
  }

  if (err instanceof Error && err.name === 'PaymentAmountMismatchError') {
    return Response.json({ error: err.message, code: 'PAYMENT_AMOUNT_MISMATCH' }, { status: 409 })
  }

  if (err instanceof ForbiddenError) {
    return Response.json(
      { error: 'Forbidden', code: 'FORBIDDEN' },
      { status: 403 },
    )
  }

  if (err instanceof Error && (
    err.name === 'DependentUnauthorizedError' ||
    err.name === 'PortalAccessDeniedError' ||
    err.name === 'MarketingPermissionDeniedError' ||
    err.name === 'AutomationPermissionDeniedError' ||
    err.name === 'InboxPermissionDeniedError' ||
    err.name === 'FeatureInboxDisabledError' ||
    ('code' in err && (
      (err as { code: string }).code === 'DEPENDENT_UNAUTHORIZED' ||
      (err as { code: string }).code === 'PORTAL_ACCESS_DENIED' ||
      (err as { code: string }).code === 'PORTAL_ACCESS_INACTIVE' ||
      (err as { code: string }).code === 'FEATURE_DISABLED' ||
      (err as { code: string }).code === 'AUTOMATION_PERMISSION_DENIED' ||
      (err as { code: string }).code === 'INBOX_PERMISSION_DENIED' ||
      (err as { code: string }).code === 'FEATURE_INBOX_DISABLED' ||
      (err as { code: string }).code === 'PERMISSION_DENIED'
    ))
  )) {
    return Response.json(
      { error: err.message, code: ('code' in err && (err as { code: string }).code) || 'FORBIDDEN' },
      { status: 403 },
    )
  }

  if (
    err instanceof Error && (
      err.name === 'QuotaExceededError' ||
      err.message.startsWith('Quota exceeded')
    )
  ) {
    const resourceKey = 'resourceKey' in err ? (err as { resourceKey: string }).resourceKey : undefined
    const limit = 'limit' in err ? (err as { limit: number }).limit : undefined
    return Response.json(
      {
        error: err.message,
        code: 'QUOTA_EXCEEDED',
        resourceKey,
        limit,
      },
      { status: 403 },
    )
  }

  if (err instanceof Error && (
    err.name === 'RateLimitExceededError' ||
    ('code' in err && (
      (err as { code: string }).code === 'RATE_LIMIT_EXCEEDED' ||
      (err as { code: string }).code === 'MEDIA_QUOTA_EXCEEDED'
    ))
  )) {
    return Response.json(
      { error: err.message, code: ('code' in err && (err as { code: string }).code) || 'RATE_LIMIT_EXCEEDED' },
      { status: 429 },
    )
  }

  if (err instanceof Error && (
    err.name === 'IdempotencyConflictError' ||
    err.name === 'PortalConcurrencyError' ||
    err.name === 'MarketingConcurrencyError' ||
    err.name === 'AutomationConcurrencyError' ||
    err.name === 'AutomationIdempotencyConflictError' ||
    err.name === 'JourneyImmutableError' ||
    err.name === 'AssetObjectReplacementForbiddenError' ||
    ('code' in err && (
      (err as { code: string }).code === 'IDEMPOTENCY_CONFLICT' ||
      (err as { code: string }).code === 'CONCURRENCY_CONFLICT' ||
      (err as { code: string }).code === 'CONCURRENCY_ERROR' ||
      (err as { code: string }).code === 'AUTOMATION_CONCURRENCY_ERROR' ||
      (err as { code: string }).code === 'AUTOMATION_IDEMPOTENCY_CONFLICT' ||
      (err as { code: string }).code === 'JOURNEY_IMMUTABLE' ||
      (err as { code: string }).code === 'ASSET_REPLACEMENT_FORBIDDEN'
    ))
  )) {
    return Response.json(
      { error: err.message, code: ('code' in err && (err as { code: string }).code) || 'CONFLICT' },
      { status: 409 },
    )
  }

  if (err instanceof ZodError || (err instanceof Error && err.name === 'ZodError')) {
    return Response.json(
      { error: 'Validation error', code: 'VALIDATION_ERROR', issues: (err as ZodError).issues },
      { status: 400 },
    )
  }

  if (err instanceof Error && (
    err.name === 'InvalidTriggerError' ||
    err.name === 'InvalidStepError' ||
    err.name === 'InvalidJourneyStateError' ||
    err.name === 'RecursionDetectedError' ||
    err.name === 'ConversationClosedError' ||
    err.name === 'ConversationArchivedError' ||
    err.name === 'InvalidCommunicationPurposeError' ||
    err.name === 'InvalidCursorProgressionError' ||
    err.name === 'PostArchivedError' ||
    err.name === 'TierArchivedError' ||
    err.name === 'RevisionImmutableError' ||
    err.name === 'InvalidReplyDepthError' ||
    err.name === 'InvalidParentCommentError' ||
    err.name === 'XSSValidationError' ||
    err.name === 'InvalidMimeTypeError' ||
    err.name === 'FileSizeBytesExceededError' ||
    err.name === 'ChecksumMismatchError' ||
    err.name === 'AssetNotReadyError' ||
    err.name === 'AssetArchivedError' ||
    err.name === 'AssetQuarantinedError' ||
    err.name === 'UploadSessionExpiredError' ||
    ('code' in err && (
      (err as { code: string }).code === 'INVALID_TRIGGER' ||
      (err as { code: string }).code === 'INVALID_STEP' ||
      (err as { code: string }).code === 'INVALID_JOURNEY_STATE' ||
      (err as { code: string }).code === 'RECURSION_DETECTED' ||
      (err as { code: string }).code === 'CONVERSATION_CLOSED' ||
      (err as { code: string }).code === 'CONVERSATION_ARCHIVED' ||
      (err as { code: string }).code === 'INVALID_COMMUNICATION_PURPOSE' ||
      (err as { code: string }).code === 'INVALID_CURSOR_PROGRESSION' ||
      (err as { code: string }).code === 'POST_ARCHIVED' ||
      (err as { code: string }).code === 'TIER_ARCHIVED' ||
      (err as { code: string }).code === 'REVISION_IMMUTABLE' ||
      (err as { code: string }).code === 'INVALID_REPLY_DEPTH' ||
      (err as { code: string }).code === 'INVALID_PARENT_COMMENT' ||
      (err as { code: string }).code === 'XSS_VALIDATION_ERROR' ||
      (err as { code: string }).code === 'INVALID_MIME_TYPE' ||
      (err as { code: string }).code === 'FILE_SIZE_EXCEEDED' ||
      (err as { code: string }).code === 'CHECKSUM_MISMATCH' ||
      (err as { code: string }).code === 'ASSET_NOT_READY' ||
      (err as { code: string }).code === 'ASSET_ARCHIVED' ||
      (err as { code: string }).code === 'ASSET_QUARANTINED' ||
      (err as { code: string }).code === 'UPLOAD_SESSION_EXPIRED'
    ))
  )) {
    return Response.json(
      { error: err.message, code: ('code' in err && (err as { code: string }).code) || 'BAD_REQUEST' },
      { status: 400 },
    )
  }

  if (err instanceof Error && (
    err.name === 'WebhookSignatureError' ||
    err.name === 'WebhookTimestampExpiredError' ||
    err.name === 'WebhookTimestampFutureError' ||
    ('code' in err && (
      (err as { code: string }).code === 'WEBHOOK_SIGNATURE_INVALID' ||
      (err as { code: string }).code === 'WEBHOOK_TIMESTAMP_EXPIRED' ||
      (err as { code: string }).code === 'WEBHOOK_TIMESTAMP_FUTURE'
    ))
  )) {
    return Response.json(
      { error: err.message, code: ('code' in err && (err as { code: string }).code) || 'UNAUTHORIZED' },
      { status: 401 },
    )
  }

  if (
    isNotFoundError(err) ||
    (err instanceof Error && (
      err.name === 'PortalNotFoundError' ||
      err.name === 'SegmentNotFoundError' ||
      err.name === 'TemplateNotFoundError' ||
      err.name === 'CampaignNotFoundError' ||
      err.name === 'JourneyNotFoundError' ||
      err.name === 'JourneyVersionNotFoundError' ||
      err.name === 'EnrollmentNotFoundError' ||
      err.name === 'StepExecutionNotFoundError' ||
      err.name === 'CrossTenantAssigneeError' ||
      err.name === 'ConversationNotFoundError' ||
      err.name === 'MessageNotFoundError' ||
      err.name === 'DeliveryNotFoundError' ||
      err.name === 'CrossTenantSubjectError' ||
      err.name === 'UnauthorizedMailboxError' ||
      err.name === 'ThreadHijackAttemptError' ||
      err.name === 'CommunityAccessDeniedError' ||
      err.name === 'PostNotFoundError' ||
      err.name === 'TierNotFoundError' ||
      err.name === 'CrossTenantReferenceError' ||
      err.name === 'MediaAssetNotFoundError' ||
      err.name === 'MediaCollectionNotFoundError' ||
      err.name === 'MediaAccessDeniedError' ||
      ('code' in err && (
        (err as { code: string }).code === 'PORTAL_NOT_FOUND' ||
        (err as { code: string }).code === 'SEGMENT_NOT_FOUND' ||
        (err as { code: string }).code === 'TEMPLATE_NOT_FOUND' ||
        (err as { code: string }).code === 'CAMPAIGN_NOT_FOUND' ||
        (err as { code: string }).code === 'JOURNEY_NOT_FOUND' ||
        (err as { code: string }).code === 'JOURNEY_VERSION_NOT_FOUND' ||
        (err as { code: string }).code === 'ENROLLMENT_NOT_FOUND' ||
        (err as { code: string }).code === 'STEP_EXECUTION_NOT_FOUND' ||
        (err as { code: string }).code === 'STAFF_NOT_FOUND' ||
        (err as { code: string }).code === 'CONVERSATION_NOT_FOUND' ||
        (err as { code: string }).code === 'MESSAGE_NOT_FOUND' ||
        (err as { code: string }).code === 'DELIVERY_NOT_FOUND' ||
        (err as { code: string }).code === 'SUBJECT_NOT_FOUND' ||
        (err as { code: string }).code === 'UNAUTHORIZED_MAILBOX' ||
        (err as { code: string }).code === 'COMMUNITY_ACCESS_DENIED' ||
        (err as { code: string }).code === 'POST_NOT_FOUND' ||
        (err as { code: string }).code === 'TIER_NOT_FOUND' ||
        (err as { code: string }).code === 'CROSS_TENANT_REFERENCE' ||
        (err as { code: string }).code === 'MEDIA_ASSET_NOT_FOUND' ||
        (err as { code: string }).code === 'MEDIA_COLLECTION_NOT_FOUND' ||
        (err as { code: string }).code === 'NOT_FOUND'
      ))
    ))
  ) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'Not found', code: 'NOT_FOUND' },
      { status: 404 },
    )
  }

  if (
    (err instanceof Error && (
      err.name === 'EnrollmentAlreadyActiveError' ||
      err.message.includes('Học viên đang tham gia') ||
      ('code' in err && (err as { code: string }).code === 'ENROLLMENT_ALREADY_ACTIVE')
    ))
  ) {
    return Response.json(
      { error: 'Học viên đang tham gia hoặc đang trong danh sách chờ của lớp này.', code: 'ENROLLMENT_ALREADY_ACTIVE' },
      { status: 409 },
    )
  }

  if (err instanceof Error && (
    err.message.includes('Cannot cancel enrollment') || 
    err.message.includes('already CANCELLED') || 
    err.message.includes('full capacity') || 
    err.message.includes('Cannot promote') ||
    err.message.includes('Archived offerings') ||
    err.message.includes('CANNOT_MARK_ATTENDANCE') ||
    err.message.includes('INVALID_STATUS') ||
    err.message.includes('CANNOT_CHECK_IN') ||
    err.message.includes('ENROLLMENT_NOT_ACTIVE') ||
    err.message.includes('INVALID_ENROLLMENT_STATUS') ||
    err.message.includes('SESSION_CANCELLED') ||
    err.message.includes('SESSION_COMPLETED')
  )) {
    return Response.json(
      { error: err.message, code: 'BAD_REQUEST' },
      { status: 400 },
    )
  }


  if (isPrismaUniqueConstraintError(err)) {
    const errMessage = err instanceof Error ? err.message : ''
    const isEnrollmentConflict =
      errMessage.includes('enrollment') ||
      errMessage.includes('enrollments_active_waitlisted_unique')
    const message = isEnrollmentConflict
      ? 'Học viên đang tham gia hoặc đang trong danh sách chờ của lớp này.'
      : 'Conflict — resource already exists'
    const code = isEnrollmentConflict ? 'ENROLLMENT_ALREADY_ACTIVE' : 'CONFLICT'
    return Response.json(
      { error: message, code },
      { status: 409 },
    )
  }



  if (err instanceof Error && err.message.includes('Tenant context required')) {
    return Response.json(
      { error: 'Unauthorized — no tenant context', code: 'UNAUTHORIZED' },
      { status: 401 },
    )
  }

  if (
    (err instanceof Error && err.constructor.name === 'PrismaClientKnownRequestError' && ('code' in err && (err as { code: string }).code === 'P2025')) ||
    (err instanceof Error && (
      err.message.includes('Concurrency Error') ||
      err.message.includes('CONCURRENCY_CONFLICT') ||
      err.message.includes('OCC Conflict') ||
      ('code' in err && (err as { code: string }).code === 'OCC_CONFLICT')
    ))
  ) {
    const msg = err instanceof Error ? err.message : 'Concurrency conflict — record was updated or deleted concurrently'
    return Response.json(
      { error: msg, code: 'CONCURRENCY_CONFLICT' },
      { status: 409 },
    )
  }

  if (
    err instanceof Error && (
      err.message.includes('Hold has expired') ||
      ('code' in err && (err as { code: string }).code === 'HOLD_EXPIRED')
    )
  ) {
    return Response.json(
      { error: err.message, code: 'HOLD_EXPIRED' },
      { status: 400 },
    )
  }

  if (
    err instanceof Error && (
      err.message.includes('Schedule Conflict') ||
      err.message.includes('Overlap Conflict') ||
      ('code' in err && (err as { code: string }).code === 'SCHEDULE_CONFLICT') ||
      ('code' in err && (err as { code: string }).code === 'OVERLAP_CONFLICT')
    )
  ) {
    return Response.json(
      { error: err.message, code: 'SCHEDULE_CONFLICT' },
      { status: 409 },
    )
  }

  if (
    err instanceof Error && (
      err.name === 'ClassFullError' ||
      err.message.includes('CLASS_FULL') ||
      ('code' in err && (err as { code: string }).code === 'CLASS_FULL') ||
      err.message.includes('ALREADY_ENROLLED') ||
      ('code' in err && (err as { code: string }).code === 'ALREADY_ENROLLED') ||
      err.message.includes('RECORD_LOCKED') ||
      ('code' in err && (err as { code: string }).code === 'RECORD_LOCKED') ||
      err.name === 'LeadAlreadyConvertedError' ||
      err.message.includes('LEAD_ALREADY_CONVERTED') ||
      ('code' in err && (err as { code: string }).code === 'LEAD_ALREADY_CONVERTED') ||
      err.message.includes('Cannot cancel enrollment') ||
      err.message.includes('CANNOT_CANCEL_ENROLLMENT') ||
      ('code' in err && (err as { code: string }).code === 'CANNOT_CANCEL_ENROLLMENT')
    )
  ) {
    let msg = err.message
    let code = 'CONFLICT'
    if (err.name === 'LeadAlreadyConvertedError' || err.message.includes('LEAD_ALREADY_CONVERTED')) {
      msg = 'Số điện thoại này đã là học viên chính thức. Vui lòng đăng nhập hoặc liên hệ lễ tân'
      code = 'LEAD_ALREADY_CONVERTED'
    } else if (err.name === 'ClassFullError' || err.message.includes('CLASS_FULL')) {
      code = 'CLASS_FULL'
    } else if (err.message.includes('RECORD_LOCKED')) {
      code = 'RECORD_LOCKED'
    } else if (err.message.includes('CANNOT_CANCEL_ENROLLMENT') || err.message.includes('Cannot cancel enrollment')) {
      code = 'CANNOT_CANCEL_ENROLLMENT'
    }
    return Response.json(
      { error: msg, code },
      { status: 409 },
    )
  }

  if (
    err instanceof Error && (
      err.name === 'ClassSessionNotAvailableError' ||
      err.message.includes('CLASS_SESSION_NOT_AVAILABLE') ||
      ('code' in err && (err as { code: string }).code === 'CLASS_SESSION_NOT_AVAILABLE') ||
      err.message.includes('NO_VALID_ENTITLEMENT') ||
      ('code' in err && (err as { code: string }).code === 'NO_VALID_ENTITLEMENT') ||
      err.message.includes('CANNOT_CALCULATE_PAYROLL') ||
      ('code' in err && (err as { code: string }).code === 'CANNOT_CALCULATE_PAYROLL') ||
      err.message.includes('NO_TEACHER_ASSIGNED') ||
      ('code' in err && (err as { code: string }).code === 'NO_TEACHER_ASSIGNED') ||
      err.message.includes('ITEM_ARCHIVED') ||
      ('code' in err && (err as { code: string }).code === 'ITEM_ARCHIVED') ||
      err.message.includes('CUSTOMER_NOT_OPERATIONAL') ||
      ('code' in err && (err as { code: string }).code === 'CUSTOMER_NOT_OPERATIONAL') ||
      ('statusCode' in err && (err as { statusCode: number }).statusCode === 422)
    )
  ) {
    let msg = err.message
    let code = 'UNPROCESSABLE_ENTITY'
    if (err.message.includes('NO_VALID_ENTITLEMENT')) {
      msg = 'Học viên không có thẻ tập hợp lệ'
      code = 'NO_VALID_ENTITLEMENT'
    } else if (err.message.includes('CUSTOMER_NOT_OPERATIONAL')) {
      code = 'CUSTOMER_NOT_OPERATIONAL'
    } else if ('code' in err && typeof (err as { code?: unknown }).code === 'string') {
      code = (err as { code: string }).code
    }
    return Response.json(
      { error: msg, code },
      { status: 422 },
    )
  }

  if (
    err instanceof Error && (
      err.name === 'InsufficientStockError' ||
      err.message.includes('Insufficient stock') ||
      ('code' in err && (err as { code: string }).code === 'INSUFFICIENT_STOCK') ||
      err.message.includes('already exists') ||
      ('code' in err && (err as { code: string }).code === 'DUPLICATE_SKU') ||
      ('code' in err && (err as { code: string }).code === 'DUPLICATE_CODE')
    )
  ) {
    const code = 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : 'INSUFFICIENT_STOCK'
    return Response.json(
      { error: err.message, code },
      { status: 422 },
    )
  }

  if (
    err instanceof Error && (
      err.name === 'GiftCardInsufficientBalanceError' ||
      err.name === 'GiftCardPolicyError' ||
      err.name === 'PosStatusError' ||
      err.name === 'PosDomainError' ||
      err.message.includes('EMPTY_CART') ||
      ('statusCode' in err && (err as { statusCode: number }).statusCode === 400)
    )
  ) {
    const code = 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : 'BAD_REQUEST'
    return Response.json(
      { error: err.message, code },
      { status: 400 },
    )
  }

  if (
    err instanceof Error && (
      err.message === 'PLATFORM_VIETQR_ACCOUNT_NOT_CONFIGURED' ||
      err.message === 'PLATFORM_PAYMENT_GATEWAY_NOT_CONFIGURED' ||
      err.message === 'PLATFORM_PAYPAL_NOT_CONFIGURED' ||
      err.message === 'PLATFORM_POLAR_NOT_CONFIGURED' ||
      err.message === 'PLATFORM_VNPAY_NOT_CONFIGURED' ||
      err.message === 'PLATFORM_MANUAL_INVOICE_NOT_CONFIGURED'
    )
  ) {
    return Response.json(
      {
        error: 'Cổng thanh toán đã chọn chưa được cấu hình đầy đủ trên máy chủ. Vui lòng chọn phương thức khác hoặc cấu hình tại Admin Platform.',
        code: 'PAYMENT_GATEWAY_NOT_CONFIGURED',
      },
      { status: 503 },
    )
  }

  console.error('[api-error]', err)
  return Response.json(
    { error: 'Internal server error', code: 'INTERNAL_ERROR' },
    { status: 500 },
  )
}

// ----------------------------------------------------------------
// Paginated response
// ----------------------------------------------------------------

export interface PaginationMeta {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export function paginated<T>(
  data: T[],
  total: number,
  page: number,
  pageSize: number,
  status = 200,
): Response {
  const meta: PaginationMeta = {
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
  }
  return Response.json({ data, pagination: meta }, { status })
}

// ----------------------------------------------------------------
// Strip undefineds (exactOptionalPropertyTypes compatibility)
// ----------------------------------------------------------------

/**
 * stripUndefined — removes keys with undefined values from a Zod parse result.
 *
 * Required because Zod returns `{ key: undefined }` for missing optional fields,
 * which violates `exactOptionalPropertyTypes: true` when passed to domain services.
 */
export function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined),
  ) as T
}
