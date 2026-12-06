import type {AppointmentBindingRecovery,CustomerAppointmentPayload} from './appointment-command'
export {isExactAppointmentCommandReceipt,reconcileAppointmentCommand,CustomerAppointmentCommandStore,appointmentCommandStorageKey,appointmentCommandScopeMatches,readCustomerAppointmentPayload,readAppointmentBindingRecovery,APPOINTMENT_COMMAND_RETENTION_MS} from './appointment-command'
export type {ReconciledAppointmentCommand,AppointmentCommandContext,AppointmentCommandMarker,PendingAppointmentCommand,AppointmentCommandRecovery,AppointmentCommandStorage,AppointmentBindingRecovery,CustomerAppointmentPayload} from './appointment-command'
export {formatAppointmentMoney} from './appointment-money'
import type {AppointmentQuoteView,AppointmentQuoteRequest,AppointmentBookingBoard} from './appointment-catalog'
import type {AppointmentSlotsRequest,AppointmentSlotsView} from './appointment-availability'
export type {AppointmentSlotsRequest,AppointmentSlotsView} from './appointment-availability'
export type {AppointmentQuoteView,AppointmentQuoteRequest,AppointmentBookingBoard} from './appointment-catalog'
/**
 * packages/api-client/src/index.ts
 *
 * @stuvin/api-client — Typed HTTP client for STUVIN API Phase 1.
 * Compatible with Web (Next.js) and Expo (React Native).
 * Does NOT use Node-only APIs — uses native fetch throughout.
 */

// ============================================================
// Error Types & Normalization
// ============================================================

import type { CustomerBookingsPage } from './customer-bookings'
import type { CustomerAppointmentPurchaseView } from './appointment-purchase'
export type { CustomerAppointmentPurchaseView } from './appointment-purchase'
import type { BankApplicationInput, BankApplicationCancellationInput, BankApplicationResult, BankApplicationStatus,
  BankApplicationOptions, BankApplicationQuote } from './bank-receipt-applications'
export type { BankApplicationInput, BankApplicationCancellationInput, BankApplicationResult, BankApplicationCancellationResult,
  BankApplicationStatus, BankApplicationReceipt, BankApplicationInvoiceOption, BankApplicationOptions, BankApplicationQuote } from './bank-receipt-applications'
export { customerBookingStatusLabel } from './customer-bookings'
export type { CustomerBooking, CustomerBookingsPage } from './customer-bookings'

export type NormalizedErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONCURRENCY_CONFLICT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'FEATURE_DISABLED'
  | 'NETWORK_UNAVAILABLE'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMIT_EXCEEDED'
  | 'INTERNAL_ERROR'
  | 'UNKNOWN_ERROR'

export function normalizeErrorCode(status: number, serverCode?: string): NormalizedErrorCode {
  if (status === 0 || serverCode === 'NETWORK_UNAVAILABLE') {
    return 'NETWORK_UNAVAILABLE'
  }
  if (
    serverCode === 'FEATURE_DISABLED' ||
    serverCode === 'FEATURE_CUSTOMER_PORTAL_DISABLED' ||
    serverCode === 'FEATURE_INBOX_DISABLED' ||
    serverCode === 'FEATURE_PWA_DISABLED'
  ) {
    return 'FEATURE_DISABLED'
  }
  if (serverCode === 'IDEMPOTENCY_CONFLICT') {
    return 'IDEMPOTENCY_CONFLICT'
  }
  if (
    serverCode === 'CONCURRENCY_CONFLICT' ||
    serverCode === 'OCC_CONFLICT' ||
    serverCode === 'CONFLICT'
  ) {
    return 'CONCURRENCY_CONFLICT'
  }
  if (status === 401 || serverCode === 'UNAUTHENTICATED' || serverCode === 'UNAUTHORIZED') {
    return 'UNAUTHENTICATED'
  }
  if (status === 403 || serverCode === 'FORBIDDEN' || serverCode === 'PERMISSION_DENIED') {
    return 'FORBIDDEN'
  }
  if (status === 404 || serverCode === 'NOT_FOUND' || serverCode === 'PORTAL_NOT_FOUND') {
    return 'NOT_FOUND'
  }
  if (status === 409) {
    return serverCode === 'IDEMPOTENCY_CONFLICT' ? 'IDEMPOTENCY_CONFLICT' : 'CONCURRENCY_CONFLICT'
  }
  if (status === 429 || serverCode === 'RATE_LIMIT_EXCEEDED') {
    return 'RATE_LIMIT_EXCEEDED'
  }
  if (status === 400 || serverCode === 'VALIDATION_ERROR') {
    return 'VALIDATION_ERROR'
  }
  if (status >= 500) {
    return 'INTERNAL_ERROR'
  }
  return 'UNKNOWN_ERROR'
}

export class ApiError extends Error {
  readonly code: NormalizedErrorCode
  readonly rawCode: string
  readonly status: number
  readonly field?: string | undefined
  readonly correlationId?: string | undefined

  constructor(opts: {
    code?: string
    message: string
    status: number
    field?: string | undefined
    correlationId?: string | undefined
  }) {
    super(opts.message)
    this.name = 'ApiError'
    this.rawCode = opts.code ?? 'UNKNOWN_ERROR'
    this.code = normalizeErrorCode(opts.status, opts.code)
    this.status = opts.status
    this.field = opts.field
    this.correlationId = opts.correlationId
  }
}

export function isApiError(err: unknown): err is ApiError {
  return err instanceof ApiError
}

// ============================================================
// Pagination
// ============================================================

export interface PaginatedResponse<T> {
  data: T[]
  pagination: {
    page: number
    pageSize: number
    total: number
    totalPages: number
  }
}

export type PaginationParams = {
  page?: number | undefined
  pageSize?: number | undefined
}

// ============================================================
// Common Domain Types (serialized form — no Prisma types)
// ============================================================

// Students
export interface Student {
  id: string
  organizationId: string
  fullName: string
  email: string | null
  phone: string | null
  dateOfBirth: string | null   // ISO date string
  gender: string | null
  notes: string | null
  status: 'ACTIVE' | 'INACTIVE' | 'GRADUATED' | 'SUSPENDED'
  createdAt: string            // ISO datetime string
  updatedAt: string
}

export interface CreateStudentInput {
  fullName: string
  email?: string
  phone?: string
  dateOfBirth?: string
  gender?: string
  notes?: string
}

export interface UpdateStudentInput {
  fullName?: string
  email?: string
  phone?: string
  dateOfBirth?: string
  gender?: string
  notes?: string
}

// Teachers
export interface Teacher {
  id: string
  organizationId: string
  fullName: string
  email: string | null
  phone: string | null
  status: 'ACTIVE' | 'ON_LEAVE' | 'INACTIVE'
  specialties: string[]
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateTeacherInput {
  fullName: string
  email?: string | undefined
  phone?: string | undefined
  specialties?: string[] | undefined
  notes?: string | undefined
}

export interface UpdateTeacherInput {
  fullName?: string | undefined
  email?: string | undefined
  phone?: string | undefined
  status?: 'ACTIVE' | 'ON_LEAVE' | 'INACTIVE' | undefined
  specialties?: string[] | undefined
  notes?: string | undefined
}

// Classes
export interface ClassSchedule {
  id: string
  organizationId: string
  classType?: string | undefined
  isPrivate?: boolean | undefined
  name: string
  description: string | null
  teacherId: string | null
  teacherName?: string | undefined
  studentCount?: number | undefined
  sessionCount?: number | undefined
  capacity?: number | null | undefined
  maxCapacity: number | null
  room: string | null
  status: 'SCHEDULED' | 'ONGOING' | 'COMPLETED' | 'CANCELLED'
  enrollmentFeeAmount: string | null   // Decimal as string
  enrollmentFeeCurrency: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateClassScheduleInput {
  name: string
  teacherId: string
  startAt: string
  endAt: string
  description?: string | undefined
  maxCapacity?: number | undefined
  locationId?: string | undefined
  roomId?: string | undefined
  enrollmentFeeAmount?: string | undefined
  enrollmentFeeCurrency?: string | undefined
  recurringRule?: string | undefined
  occurrences?: Array<{ startAt: string; endAt: string }> | undefined
}

export interface UpdateClassScheduleInput {
  name?: string | undefined
  teacherId?: string | undefined
  startAt?: string | undefined
  endAt?: string | undefined
  description?: string | undefined
  maxCapacity?: number | undefined
  capacity?: number | undefined
  status?: 'SCHEDULED' | 'ONGOING' | 'COMPLETED' | 'CANCELLED' | undefined
  locationId?: string | undefined
  roomId?: string | undefined
  enrollmentFeeAmount?: string | null | undefined
  enrollmentFeeCurrency?: string | null | undefined
}

// Enrollments
export interface Enrollment {
  id: string
  organizationId: string
  classScheduleId: string
  studentId: string
  status: 'ACTIVE' | 'WAITLISTED' | 'CANCELLED' | 'COMPLETED'
  waitlistPosition: number | null
  enrolledAt: string
  activatedAt: string | null
  cancelledAt: string | null
  createdAt: string
  studentName?: string | undefined
}

// Attendance
export interface AttendanceRecord {
  id: string
  organizationId: string
  classSessionId: string
  studentId: string
  status: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED'
  note: string | null
  recordedAt: string
  recordedBy: string
  studentName?: string | undefined
}

export interface ClassSession {
  id: string
  version: number
  organizationId: string
  classScheduleId: string
  startsAt: string      // ISO datetime (Prisma field name)
  endsAt: string        // ISO datetime
  status: 'SCHEDULED' | 'ONGOING' | 'COMPLETED' | 'CANCELLED'
  overrideTeacherId: string | null
  overrideRoomId: string | null
  overrideNote: string | null
  lockedAt: string | null
  createdAt: string
  updatedAt: string
}

/**
 * Calendar-optimized ClassSession DTO from GET /api/class-sessions.
 * Flat shape — does NOT include Enrollment[], AttendanceRecord[], Finance data.
 */
export interface ClassSessionCalendarItem {
  id: string
  classScheduleId: string
  className: string
  /** Effective teacherId: overrideTeacherId if set, else classSchedule.teacherId */
  teacherId: string
  teacherName?: string | undefined
  teacherStatus?: string | undefined

  startsAt: string      // ISO datetime
  endsAt: string
  status: ClassSession['status']
  overrideTeacherId: string | null
  roomId: string | null
  locationId: string | null
  maxCapacity: number | null
  /** Count of ACTIVE enrollments for the parent ClassSchedule */
  enrolledCount: number
}

// Finance
export interface Invoice {
  displayStatus?: 'PENDING' | 'PAID' | 'REFUNDED' | 'CANCELLED' | 'FAILED' | 'OVERDUE'
  customerProfileId?: string | null
  studentName?: string
  studentPhone?: string | null
  id: string
  organizationId: string
  studentId: string
  sourceType: 'ENROLLMENT' | 'PACKAGE' | 'MANUAL' | 'MEMBER_SUBSCRIPTION' | 'POS_CHECKOUT'
  sourceId: string
  sourceKey: string
  amount: string   // Decimal as string
  currency: string
  description: string
  status: 'PENDING' | 'PAID' | 'REFUNDED' | 'CANCELLED'
  paymentCode: string
  dueAt: string | null
  issuedAt: string
  paidAt: string | null
  createdAt: string
  updatedAt: string
}

export interface Payment {
  id: string
  organizationId: string
  invoiceId: string
  amount: string
  provider: 'SEPAY' | 'MANUAL' | 'CASH' | 'STRIPE'
  providerTransactionId: string
  externalTransactionId?: string
  status: 'COMPLETED' | 'REFUNDED'
  receivedAt: string
  createdAt: string
}

export interface ManualInvoiceOptions {
  organizationId: string
  actorId: string
  defaultCurrency: string
  timezone: string
  currencies: string[]
  customers: Array<{ id: string; fullName: string; code: string | null }>
  hasMore: boolean
}
export interface ManualInvoiceQuote {
  organizationId: string
  actorId: string
  customerProfileId: string
  customerName: string
  currency: string
  timezone: string
  quoteHash: string
}
export interface ManualInvoiceInput {
  customerProfileId: string
  amount: string
  currency: string
  description: string
  dueAt?: string
  quoteHash: string
  commandKey: string
  confirmed: true
}

export interface InvoiceCollectionQuote {
  organizationId: string
  actorId: string
  invoiceId: string
  currency: string
  maximumAmount: string
  quoteHash: string
}
export interface InvoiceCollectionInput {
  amount: string
  currency: string
  paymentMethod: 'CASH' | 'BANK_TRANSFER_MANUAL'
  quoteHash: string
  commandKey: string
  confirmed: true
  note?: string
}

export interface PaymentProviderAccount {
  id: string
  organizationId: string
  provider: 'SEPAY' | 'MANUAL'
  isActive: boolean
  bankAccount: string | null
  bankCode: string | null
  hasSecret: boolean
  createdAt: string
  updatedAt: string
  // NOTE: encryptedSecret is NEVER returned
}

// Payroll
export interface PayrollPeriod {
  id: string
  organizationId: string
  month: number
  year: number
  status: 'DRAFT' | 'CALCULATED' | 'APPROVED' | 'LOCKED'
  startDate: string
  endDate: string
  calculatedAt: string | null
  approvedAt: string | null
  lockedAt: string | null
  createdAt: string
}

export interface PayrollRecord {
  id: string
  organizationId: string
  payrollPeriodId: string
  teacherId: string
  totalAmount: string
  components: PayrollComponent[]
}

export interface PayrollComponent {
  id: string
  type: 'BASE_SALARY' | 'PER_SESSION' | 'ALLOWANCE' | 'DEDUCTION'
  amount: string
  description: string
}

// Notifications
export interface Notification {
  id: string
  organizationId: string
  type: string
  title: string
  body: string
  recipientUserId: string | null
  recipientStudentId: string | null
  readAt: string | null
  createdAt: string
}

// ============================================================
// Customer Portal & Mobile DTOs
// ============================================================

export interface PortalProfile {
  id: string
  organizationId: string
  fullName: string
  email: string | null
  phone: string | null
  dependents: Array<{
    id: string
    studentId: string
    relationshipType: string
    isPrimaryContact: boolean
    canBook: boolean
    canPay: boolean
    student: {
      id: string
      fullName: string
      email: string | null
      phone: string | null
      status: string
    }
  }>
}

export interface MemberQrTokenView {
  success: true
  organizationId: string
  viewerUserId: string
  viewerSessionId: string
  customerProfileId: string
  token: string
  expiresAt: string
  ttlSeconds: number
  customerName: string
  organizationName: string
  issuedAt: string
}

export interface PortalBooking {
  id: string
  classScheduleId: string
  className: string
  startsAt: string
  endsAt: string
  teacherName: string | null
  roomName: string | null
  status: string
  studentName: string
}

export interface CustomerInboxConversation {
  id: string
  organizationId: string
  studioName: string
  latestMessageAt: string
  lastMessage: { body: string; sentAt: string } | null
  unreadCount: number
}

export interface CustomerInboxMessage {
  id: string
  body: string
  sentAt: string
  isFromCustomer: boolean
}

export interface CommunityPost {
  id: string
  organizationId: string
  title: string
  body: string
  publishedAt: string | null
  bodyFormat: 'TEXT' | 'HTML' | 'MARKDOWN'
  revisionNumber: number
  audiences: Array<{ audienceType: string; accessTierId: string | null; tierName?: string }>
  commentCount: number
  reactionCount: number
  myReaction: CommunityReaction | null
}

export interface CommunityPostDetail extends CommunityPost {
  attachments: Array<{ id: string; assetId: string; sortOrder: number; asset: { id: string; title: string; mediaType: string; mimeType: string; durationSeconds: number | null; status: string } }>
}
export type CommunityReaction = 'LIKE' | 'LOVE' | 'CELEBRATE'
export interface CommunityFeedPage { items: CommunityPost[]; nextCursor: string | null; hasMore: boolean }
export interface CommunityComment {
  id: string
  postId: string
  authorName: string
  isStaff: boolean
  body: string
  status: string
  parentCommentId: string | null
  createdAt: string
  replies: CommunityComment[]
}
export { studioLocalDateTimeToISO } from './studio-time'

export interface CustomerClassCatalogItem {
  id: string
  classSessionId: string
  name: string
  description: string | null
  startAt: string
  endAt: string
  maxCapacity: number | null
  classType: string
  isPrivate: boolean
  enableWaitlist: boolean
  bookedCount: number
  availableSpots: number | null
  isWaitlist: boolean
  bookedByMe: boolean
  price: number | null
  currency: string
  timezone: string
  discipline: string
  teacher: { id: string; fullName: string; avatarUrl: string | null; specialties: string[] } | null
  room: { id: string; name: string; capacity: number | null } | null
  location: { id: string; name: string; address: string | null } | null
  locationProvidedAfterBooking: boolean
  studio: { id: string; name: string; slug: string; logo: string | null }
  studioName: string
  studioSlug: string
  studioLogo: string | null
}
export interface CustomerClassCatalogPage { success: true; classes: CustomerClassCatalogItem[]; nextCursor: string | null }

export interface MediaCollectionItem {
  id: string
  mediaAssetId: string
  sortOrder: number
  mediaAsset: {
    id: string
    title: string
    description: string | null
    type: string
    status: string
    durationSeconds: number | null
    thumbnailUrl: string | null
  }
}

export interface MediaCollection {
  id: string
  organizationId: string
  title: string
  description: string | null
  status: string
  accessTierId: string | null
  itemsCount?: number
}

export interface MediaCollectionDetail extends MediaCollection {
  items: MediaCollectionItem[]
}

export interface InboxConversation {
  id: string
  organizationId: string
  customerProfileId: string | null
  channel: string
  subject: string
  status: string
  assignedStaffProfileId: string | null
  createdAt: string
  updatedAt: string
}

// ============================================================
// API Client Factory
// ============================================================

export interface CustomerPlanTerms {
  offeringId: string; priceId: string; offeringName: string; amount: string; currency: string
  intervalUnit: string; intervalCount: number; entitlementType: string; creditsPerPeriod: number | null
  rolloverPolicy: string; effectiveAt: string | null
}

export interface CustomerPlanChangeOptions {
  entitlementId: string; currentOfferingId: string; currentPriceId: string | null; currentPeriodEnd: string
  billingExecutionMode: string; canSchedule: boolean; reasonCode: string | null; effectiveAt: string | null
  pending: {
    id: string; status: string; effectiveAt: string; invoiceId: string | null; targetOfferingId: string
    terms: CustomerPlanTerms | null
    invoice: { id: string; status: string; amount: string; currency: string; paymentCode: string | null; dueAt: string | null } | null
  } | null
  options: Array<CustomerPlanTerms & { name: string; quoteHash: string | null }>
}

export interface AccountDeletionReceipt {
  id: string
  requestType: 'DELETE'
  status: 'REQUESTED' | 'IDENTITY_VERIFICATION' | 'APPROVED' | 'PROCESSING' | 'COMPLETED' | 'REJECTED' | 'FAILED'
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export interface NativeProfileSummary {
  user: { id: string; name: string; email: string; image: string | null }
  studio: { id: string; name: string; slug: string } | null
  statistics: { visitsCount: number; availableCredits: number; unlimitedCredits: boolean; loyaltyPoints: number | null } | null
  contact: { email: string | null; phone: string | null } | null
  deletionRequest: AccountDeletionReceipt | null
}

export interface ApiClientOptions {
  baseUrl: string
  getBaseUrl?: (() => string) | undefined
  credentials?: RequestCredentials | undefined
  getContextVersion?: (() => string | number) | undefined
  getSignal?: (() => AbortSignal) | undefined
  /**
   * Called before each request — use to add auth headers.
   * Defaults to credentials: 'include' (cookie-based auth via Better Auth).
   */
  getHeaders?: (() => Promise<Record<string, string>> | Record<string, string>) | undefined
  /**
   * Hook for single-flight token refresh when encountering 401 Unauthorized
   */
  refreshToken?: (() => Promise<string | boolean | null>) | undefined
  /**
   * Callback triggered when authentication fails completely
   */
  onUnauthenticated?: (() => void) | undefined
  /**
   * Request timeout in milliseconds
   */
  timeoutMs?: number | undefined
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `idem_${crypto.randomUUID()}`
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
}

function generateCorrelationId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
}

async function parseResponse<T>(res: Response, correlationId?: string): Promise<T> {
  const contentType = res.headers.get('content-type') ?? ''
  const isJson = contentType.includes('application/json')

  if (!res.ok) {
    if (isJson) {
      const body = (await res.json()) as { error?: string; code?: string; message?: string; field?: string }
      throw new ApiError({
        code: body.code ?? 'UNKNOWN_ERROR',
        message: body.error ?? body.message ?? `HTTP ${res.status}`,
        status: res.status,
        field: body.field,
        correlationId,
      })
    }
    throw new ApiError({
      code: 'HTTP_ERROR',
      message: `HTTP ${res.status} ${res.statusText}`,
      status: res.status,
      correlationId,
    })
  }

  if (!isJson) {
    return undefined as T
  }

  return res.json() as Promise<T>
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildUrl(baseUrl: string, path: string, params?: Record<string, any> | undefined): string {
  const url = new URL(path, baseUrl)
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value))
      }
    }
  }
  return url.toString()
}

export interface RequestOptions {
  body?: unknown
  params?: Record<string, string | number | boolean | undefined> | undefined
  idempotencyKey?: string | undefined
  signal?: AbortSignal | undefined
  timeoutMs?: number | undefined
  expectedScope?: {organizationId:string;viewerUserId:string;viewerSessionId?:string} | undefined
}

export function createApiClient(options: ApiClientOptions) {
  const { baseUrl, getHeaders } = options

  // Single-flight refresh mutex
  let refreshPromise: Promise<string | boolean | null> | null = null
  let refreshContext: string | number | undefined

  async function executeRefreshSingleFlight(context: string | number | undefined): Promise<string | boolean | null> {
    if (!options.refreshToken) return null
    if (!refreshPromise || refreshContext !== context) {
      const operation = options.refreshToken().finally(() => {
        if (refreshPromise === operation) refreshPromise = null
      })
      refreshPromise = operation
      refreshContext = context
    }
    return refreshPromise
  }

  async function request<T>(
    method: string,
    path: string,
    opts?: RequestOptions,
    isRetry = false,
    boundContext = options.getContextVersion?.(),
  ): Promise<T> {
    const assertContext = () => {
      if (boundContext !== options.getContextVersion?.()) throw new ApiError({ code: 'NETWORK_UNAVAILABLE', message: 'Session or studio changed. Retry from the current screen.', status: 0 })
    }
    assertContext()
    const correlationId = generateCorrelationId()
    const extraHeaders = getHeaders ? await getHeaders() : {}
    assertContext()

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Correlation-Id': correlationId,
      ...extraHeaders,
    }

    if (opts?.idempotencyKey) {
      headers['Idempotency-Key'] = opts.idempotencyKey
    }
    if(opts?.expectedScope){
      for(const name of Object.keys(headers))if(['x-stuvin-expected-organization-id','x-stuvin-expected-user-id'].includes(name.toLowerCase()))delete headers[name]
      headers['x-stuvin-expected-organization-id']=opts.expectedScope.organizationId
      headers['x-stuvin-expected-user-id']=opts.expectedScope.viewerUserId
      if(opts.expectedScope.viewerSessionId){
        for(const name of Object.keys(headers))if(name.toLowerCase()==='x-stuvin-expected-session-id')delete headers[name]
        headers['x-stuvin-expected-session-id']=opts.expectedScope.viewerSessionId
      }
    }

    const url = buildUrl(options.getBaseUrl?.() ?? baseUrl, path, opts?.params)

    const fetchInit: RequestInit = {
      method,
      headers,
      credentials: options.credentials ?? 'include',
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : null,
    }

    const effectiveTimeoutMs = opts?.timeoutMs ?? options.timeoutMs
    let timeoutId: ReturnType<typeof setTimeout> | null = null
    let abortController: AbortController | null = null
    const signals = [...new Set([opts?.signal, options.getSignal?.()].filter((signal): signal is AbortSignal => Boolean(signal)))]
    const abort = () => abortController?.abort()
    const cleanup = () => {
      if (timeoutId) clearTimeout(timeoutId)
      for (const signal of signals) signal.removeEventListener('abort', abort)
    }

    if ((effectiveTimeoutMs && effectiveTimeoutMs > 0) || signals.length) {
      abortController = new AbortController()
      fetchInit.signal = abortController.signal
      if (effectiveTimeoutMs && effectiveTimeoutMs > 0) timeoutId = setTimeout(abort, effectiveTimeoutMs)
      for (const signal of signals) {
        if (signal.aborted) abort()
        else signal.addEventListener('abort', abort, { once: true })
      }
    }

    let res: Response
    try {
      res = await fetch(url, fetchInit)
    } catch (err: unknown) {
      cleanup()
      if (err instanceof ApiError) throw err
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ApiError({
          code: 'NETWORK_UNAVAILABLE',
          message: 'Request timed out or aborted',
          status: 0,
          correlationId,
        })
      }
      throw new ApiError({
        code: 'NETWORK_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Network request failed',
        status: 0,
        correlationId,
      })
    }
    const assertLive = () => {
      assertContext()
      if (abortController?.signal.aborted) throw new ApiError({ code: 'NETWORK_UNAVAILABLE', message: 'Request timed out or aborted', status: 0, correlationId })
    }
    try {
      assertLive()

      // Share a refresh only within the same account and studio; replay at most once.
      if (res.status === 401) {
        if (options.refreshToken && !isRetry) {
          let refreshResult: string | boolean | null = null
          try {
            refreshResult = await executeRefreshSingleFlight(boundContext)
          } catch {
            // The current session is checked again before any logout callback.
          }
          assertLive()
          if (refreshResult) {
            return request<T>(method, path, opts, true, boundContext)
          }
        }
        assertLive()
        options.onUnauthenticated?.()
      }

      const result = await parseResponse<T>(res, correlationId)
      assertLive()
      return result
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new ApiError({ code: 'NETWORK_UNAVAILABLE', message: 'Request timed out or aborted', status: 0, correlationId })
      }
      throw error
    } finally {
      cleanup()
    }
  }

  // ── Portal (Customer Mobile Web & App) ────────────────────

  const portal = {
    appointmentPurchase:(input:{organizationId:string;appointmentId:string;viewerUserId:string;viewerSessionId?:string},opts?:{signal?:AbortSignal})=>
      request<{data:CustomerAppointmentPurchaseView}>('GET','/api/customer/appointment-purchases',{params:{organizationId:input.organizationId,appointmentId:input.appointmentId},signal:opts?.signal,expectedScope:input}),
    createAppointmentPurchase:(input:{organizationId:string;appointmentId:string;viewerUserId:string;viewerSessionId?:string},opts?:{signal?:AbortSignal})=>
      request<{data:CustomerAppointmentPurchaseView}>('POST','/api/customer/appointment-purchases',{body:{organizationId:input.organizationId,appointmentId:input.appointmentId},signal:opts?.signal,expectedScope:input}),
    customerNotifications: (opts?: { signal?: AbortSignal }) =>
      request<{ notifications: Array<{ id: string; type: string; title: string; body: string; createdAt: string; readAt: string | null }> }>(
        'GET', '/api/customer/notifications', opts,
      ),

    markCustomerNotificationsRead: (input: { notificationId?: string; markAll?: boolean }) =>
      request<{ success: boolean; updated: number }>('POST', '/api/customer/notifications', { body: input }),

    me: (opts?: { signal?: AbortSignal }) =>
      request<{ data: PortalProfile }>('GET', '/api/portal/me', opts),

    bookings: (opts?: { signal?: AbortSignal; cursor?: string; limit?: number; type?: 'CLASS' | 'APPOINTMENT'; organizationId?: string }) =>
      request<CustomerBookingsPage>('GET', '/api/customer/bookings', { signal: opts?.signal, params: { cursor: opts?.cursor, limit: opts?.limit, type: opts?.type, organizationId: opts?.organizationId } }),

    classes: (opts?: { signal?: AbortSignal; cursor?: string; limit?: number }) =>
      request<CustomerClassCatalogPage>('GET', '/api/customer/classes', { signal: opts?.signal, params: { cursor: opts?.cursor, limit: opts?.limit } }),

    bookClass: (classScheduleId: string, opts?: { classSessionId?: string | undefined; idempotencyKey?: string; signal?: AbortSignal; paymentMode?: 'CREDIT' | 'DROP_IN' }) =>
      request<{ success: boolean; message: string; bookingId: string; status: string; isWaitlist: boolean }>(
        'POST',
        '/api/customer/book',
        { body: { classScheduleId, ...(opts?.classSessionId ? { classSessionId: opts.classSessionId } : {}), ...(opts?.paymentMode ? { paymentMode: opts.paymentMode } : {}) }, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal },
      ),

    appointmentServices: (organizationId?: string, opts?: { signal?: AbortSignal }) =>
      request<{ success: boolean; boards: AppointmentBookingBoard[]; studios: Array<{ id: string; name: string; timezone: string; currency: string }>; services: Array<{ id: string; organizationId: string; name: string; description: string | null; profileId:string|null;durationMinutes:number|null;configurationRequired:boolean;addons:Array<{id:string;name:string;amount:string;currency:string;durationMinutes:number;maxQuantity:number}>;priceAmount: string | null; currency: string|null; bookable: boolean; timezone: string; isAllLocations: boolean; locationIds: string[] }>; teachers: Array<{ id: string; organizationId: string; fullName: string }>; locations: Array<{ id: string; organizationId: string; name: string }> }>(
        'GET', `/api/customer/appointment-services${organizationId ? `?organizationId=${encodeURIComponent(organizationId)}` : ''}`, opts,
      ),

    appointmentRecovery:(input:{organizationId:string;quoteId:string;quoteHash:string;commandKey:string|null;payload?:string|null;action?:'CHECK'|'CLOSE_UNBOUND'},opts?:{signal?:AbortSignal})=>request<{data:AppointmentBindingRecovery}>('POST','/api/customer/appointment-recovery',{body:input,signal:opts?.signal}),
    appointmentSlots: (input:AppointmentSlotsRequest&{organizationId:string},opts?:{signal?:AbortSignal})=>request<{data:AppointmentSlotsView}>('POST','/api/customer/appointment-slots',{body:input,signal:opts?.signal}),
    appointmentQuote: (input:AppointmentQuoteRequest&{organizationId:string},opts?:{signal?:AbortSignal})=>request<{data:AppointmentQuoteView}>('POST','/api/customer/appointment-quotes',{body:input,signal:opts?.signal}),
    bookAppointment: (input: CustomerAppointmentPayload, opts?: { idempotencyKey?: string; signal?: AbortSignal }) =>
      request<{ success: boolean; bookingId: string; status: string; type: 'APPOINTMENT' }>(
        'POST',
        '/api/customer/book',
        { body: input, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal },
      ),

    cancelBooking: (bookingId: string, opts?: { idempotencyKey?: string; signal?: AbortSignal; type?: 'CLASS' | 'APPOINTMENT' }) =>
      request<{ success: boolean; message: string }>(
        'POST',
        '/api/customer/cancel',
        { body: opts?.type === 'APPOINTMENT' ? { appointmentId: bookingId } : { enrollmentId: bookingId }, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal },
      ),

    memberships: (opts?: { signal?: AbortSignal }) =>
      request<{ activeMemberships: any[]; catalog: any[] }>('GET', '/api/customer/memberships', opts),

    buyMembership: (offeringId: string, opts?: { idempotencyKey?: string; signal?: AbortSignal }) =>
      request<{ success: boolean; status: 'PENDING' | 'PAID'; message: string; invoiceId: string; paymentCode: string; qrUrl: string | null; totalAmount: number; currency: string; bankInfo: { bankCode: string; bankAccount: string; accountName?: string | null } | null; entitlement?: { id: string; status?: string } }>(
        'POST',
        '/api/customer/memberships/buy',
        { body: { offeringId }, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal },
      ),

    freezeMembership: (input: { entitlementId: string; durationDays?: number; reason?: string }, opts?: { idempotencyKey?: string; signal?: AbortSignal }) =>
      request<{ success: boolean; message: string }>(
        'POST',
        '/api/customer/memberships/freeze',
        { body: input, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal },
      ),

    toggleAutoRenew: (input: { entitlementId: string; autoRenew: boolean }, opts?: { idempotencyKey?: string; signal?: AbortSignal }) =>
      request<{ success: boolean; message: string }>(
        'POST',
        '/api/customer/memberships/auto-renew',
        { body: input, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal },
      ),

    planChangeOptions: (entitlementId: string, opts?: { signal?: AbortSignal }) =>
      request<CustomerPlanChangeOptions>(
        'GET', `/api/customer/memberships/change-plan?entitlementId=${encodeURIComponent(entitlementId)}`, opts,
      ),

    changePlan: (input: { entitlementId: string; targetOfferingId: string; targetPriceId: string; acknowledgedAmount: string; currency: string; quoteHash: string; effectiveWhen: 'PERIOD_END' | 'IMMEDIATE' }, opts: { idempotencyKey: string; signal?: AbortSignal }) =>
      request<{ changeId: string; status: string; effectiveAt: string; invoiceId: string; duplicate: boolean; message: string }>(
        'POST',
        '/api/customer/memberships/change-plan',
        { body: input, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal },
      ),

    referral: (opts?: { signal?: AbortSignal }) =>
      request<{ success: boolean; referralCode: string | null; referralLink: string | null; rewardPolicy: string; stats: { totalReferred: number; successfulReferrals: number; earnedCredits: number; earnedPoints: number } }>(
        'GET',
        '/api/customer/referral',
        opts,
      ),

    growthRecommendations: (opts?: { signal?: AbortSignal }) =>
      request<{ recommendations: any[] }>('GET', '/api/customer/growth/recommendations', opts),

    studios: (opts?: { signal?: AbortSignal }) =>
      request<{ studios: any[] }>('GET', '/api/customer/studios', opts),

    discoverStudios: (query?: string, opts?: { signal?: AbortSignal }) =>
      request<{
        success: boolean;
        count: number;
        studios: Array<{
          id: string;
          name: string;
          slug: string;
          logo: string | null;
          currency: string;
          timezone: string;
          country: string | null;
          isJoined: boolean;
          distanceKm: number | null;
          locations: Array<{
            id: string;
            name: string;
            address: string;
            city: string | null;
            distanceKm: number | null;
          }>;
        }>;
      }>('GET', `/api/customer/discover${query ? `?q=${encodeURIComponent(query)}` : ''}`, opts),

    timeline: (opts?: { signal?: AbortSignal }) =>
      request<{ timeline: any[] }>('GET', '/api/customer/timeline', opts),

    payments: (opts?: { signal?: AbortSignal }) =>
      request<{ invoices: any[] }>('GET', '/api/customer/payments', opts),

    paymentStatus: (invoiceId: string, opts?: { signal?: AbortSignal }) =>
      request<{ success: boolean; invoice: { id: string; status: 'PENDING' | 'PAID' | 'REFUNDED' | 'CANCELLED'; amount: number; amountExact: string; currency: string; paidAt: string | null }; fulfillment: { status: 'NOT_APPLICABLE' | 'AWAITING_PAYMENT' | 'PROCESSING' | 'CONFIRMED' | 'REVIEW_REQUIRED' | 'EXPIRED' | 'CANCELLED'; canPay: boolean; holdExpiresAt: string | null } }>(
        'GET', `/api/customer/payments/${encodeURIComponent(invoiceId)}`, opts,
      ),

    getSignedQrToken: (opts?: { signal?: AbortSignal; expectedScope?: RequestOptions['expectedScope'] }) =>
      request<MemberQrTokenView>(
        'GET',
        '/api/customer/qr/token',
        opts,
      ),

    getProducts: (opts?: { signal?: AbortSignal }) =>
      request<{ success: boolean; products: Array<{ id: string; name: string; description: string; price: number; currency: string; category: string; inStock: boolean }> }>(
        'GET',
        '/api/customer/products',
        opts,
      ),

    getGiftCards: (code?: string, opts?: { signal?: AbortSignal }) =>
      request<{ success: boolean; giftCardTiers?: any[]; giftCard?: any; error?: string }>(
        'GET',
        '/api/customer/gift-cards',
        { params: code ? { code } : undefined, signal: opts?.signal },
      ),

    customerInbox: (opts?: { signal?: AbortSignal }) =>
      request<{ success: boolean; conversations: CustomerInboxConversation[] }>(
        'GET', '/api/customer/inbox', opts,
      ),

    customerConversation: (conversationId: string, opts?: { signal?: AbortSignal }) =>
      request<{ success: boolean; studio: { name: string } | null; messages: CustomerInboxMessage[] }>(
        'GET', `/api/customer/inbox/${encodeURIComponent(conversationId)}`, opts,
      ),

    sendCustomerMessage: (input: { organizationId: string; conversationId?: string; message: string }, opts?: { idempotencyKey?: string; signal?: AbortSignal }) =>
      request<{ success: boolean; conversationId: string; message: { id: string; body: string; sentAt: string } }>(
        'POST', '/api/customer/inbox',
        { body: { ...input, idempotencyKey: opts?.idempotencyKey }, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal },
      ),

    communityFeed: (params?: { cursor?: string; limit?: number }, opts?: { signal?: AbortSignal }) =>
      request<{ data: CommunityFeedPage }>('GET', '/api/portal/community/feed', {
        params: params as Record<string, string | number | boolean | undefined> | undefined,
        signal: opts?.signal,
      }),

    communityPost: (postId: string, opts?: { signal?: AbortSignal }) =>
      request<{ data: CommunityPostDetail }>('GET', `/api/portal/community/${postId}`, opts),

    communityComments: (postId: string, opts?: { signal?: AbortSignal }) =>
      request<{ data: CommunityComment[] }>('GET', `/api/portal/community/${postId}/comments`, opts),

    addCommunityComment: (postId: string, body: string, opts: { idempotencyKey: string; signal?: AbortSignal }) =>
      request<{ data: { id: string; body: string } }>('POST', `/api/portal/community/${postId}/comments`, { body: { body }, idempotencyKey: opts.idempotencyKey, signal: opts.signal }),

    setCommunityReaction: (postId: string, type: CommunityReaction | null, opts?: { signal?: AbortSignal }) =>
      request<{ data: { activeReaction: CommunityReaction | null } }>('POST', `/api/portal/community/${postId}/reactions`, { body: { type }, signal: opts?.signal }),

    mediaCollections: (opts?: { signal?: AbortSignal }) =>
      request<{ data: MediaCollection[] }>('GET', '/api/portal/media/collections', opts),

    mediaCollection: (id: string, opts?: { signal?: AbortSignal }) =>
      request<{ data: MediaCollectionDetail }>('GET', `/api/portal/media/collections/${id}`, opts),
  }

  // ── Staff (Teacher & Management Mobile Views) ─────────────

  const staff = {
    todaySchedule: (params?: { date?: string }, opts?: { signal?: AbortSignal }) =>
      request<{ data: ClassSession[] }>('GET', '/api/schedule', {
        params: params as Record<string, string | number | boolean | undefined> | undefined,
        signal: opts?.signal,
      }),

    inboxConversations: (params?: PaginationParams & { status?: string }, opts?: { signal?: AbortSignal }) =>
      request<PaginatedResponse<InboxConversation>>('GET', '/api/inbox/conversations', {
        params: params as Record<string, string | number | boolean | undefined> | undefined,
        signal: opts?.signal,
      }),
  }

  // ── Students ──────────────────────────────────────────────

  const students = {
    list: (params?: PaginationParams & { search?: string; status?: Student['status']; classScheduleId?: string }) =>
      request<PaginatedResponse<Student>>('GET', '/api/students', { params }),

    get: (id: string) =>
      request<{ data: Student }>('GET', `/api/students/${id}`).then((res) => res.data),

    create: (input: CreateStudentInput, idempotencyKey?: string) =>
      request<Student>('POST', '/api/students', { body: input, idempotencyKey }),

    update: (id: string, input: UpdateStudentInput) =>
      request<Student>('PATCH', `/api/students/${id}`, { body: input }),

    delete: (id: string) =>
      request<void>('DELETE', `/api/students/${id}`),

    enrollments: (studentId: string, params?: PaginationParams) =>
      request<PaginatedResponse<Enrollment>>('GET', `/api/students/${studentId}/enrollments`, { params }),
  }

  // ── Teachers ──────────────────────────────────────────────

  const teachers = {
    list: (params?: PaginationParams & { search?: string; status?: Teacher['status'] }) =>
      request<PaginatedResponse<Teacher>>('GET', '/api/teachers', { params }),

    get: (id: string, opts?:Pick<RequestOptions,'signal'|'expectedScope'>) =>
      request<{ data: {instructor:Teacher} }>('GET', `/api/teachers/${id}`,opts).then((res) => res.data.instructor),

    create: (input: CreateTeacherInput, idempotencyKey?: string, opts?: {
      signal?: AbortSignal | undefined
      expectedScope?: { organizationId: string; viewerUserId: string; viewerSessionId: string } | undefined
    }) =>
      request<{ data: Teacher }>('POST', '/api/teachers', { ...opts, body: input, idempotencyKey }).then((res) => res.data),

    update: (id: string, input: UpdateTeacherInput) =>
      request<{ data: Teacher }>('PATCH', `/api/teachers/${id}`, { body: input }).then((res) => res.data),

    delete: (id: string) =>
      request<void>('DELETE', `/api/teachers/${id}`),

    activate: (id: string) =>
      request<{ data: Teacher }>('PATCH', `/api/teachers/${id}`, { body: { status: 'ACTIVE' } }).then((res) => res.data),

    setOnLeave: (id: string) =>
      request<{ data: Teacher }>('PATCH', `/api/teachers/${id}`, { body: { status: 'ON_LEAVE' } }).then((res) => res.data),

    deactivate: (id: string) =>
      request<{ data: Teacher }>('PATCH', `/api/teachers/${id}`, { body: { status: 'INACTIVE' } }).then((res) => res.data),
  }

  // ── Classes ───────────────────────────────────────────────

  const classes = {
    list: (params?: PaginationParams & { search?: string; status?: ClassSchedule['status']; teacherId?: string; dateFrom?: string; dateTo?: string }) =>
      request<PaginatedResponse<ClassSchedule>>('GET', '/api/classes', { params }),

    get: (id: string) =>
      request<{ data: ClassSchedule }>('GET', `/api/classes/${id}`).then((res) => res.data),

    create: (input: CreateClassScheduleInput, idempotencyKey?: string) =>
      request<{ data: ClassSchedule }>('POST', '/api/classes', { body: input, idempotencyKey }).then((res) => res.data),

    update: (id: string, input: UpdateClassScheduleInput) =>
      request<{ data: ClassSchedule }>('PATCH', `/api/classes/${id}`, { body: input }).then((res) => res.data),

    sessions: {
      list: (classId: string, params?: PaginationParams & { status?: ClassSession['status'] }) =>
        request<PaginatedResponse<ClassSession>>('GET', `/api/classes/${classId}/sessions`, { params }),

      get: (classId: string, sessionId: string) =>
        request<ClassSession>('GET', `/api/classes/${classId}/sessions/${sessionId}`),

      create: (classId: string, input: { startsAt: string; endsAt: string; overrideTeacherId?: string; overrideRoomId?: string; overrideNote?: string }) =>
        request<{ data: ClassSession }>('POST', `/api/classes/${classId}/sessions`, { body: input }),

      update: (classId: string, sessionId: string, input: Partial<ClassSession>) =>
        request<ClassSession>('PATCH', `/api/classes/${classId}/sessions/${sessionId}`, { body: input }),
    },

    enrollments: {
      list: (classId: string, params?: PaginationParams & { status?: Enrollment['status'] }) =>
        request<{ data: Enrollment[] }>('GET', `/api/classes/${classId}/enrollments`, { params }),

      create: (classId: string, input: { studentId: string; notes?: string }, idempotencyKey?: string) =>
        request<{ data: Enrollment }>('POST', `/api/classes/${classId}/enrollments`, { body: input, idempotencyKey }),
    },
  }

  // ── Enrollments ───────────────────────────────────────────

  const enrollments = {
    cancel: (enrollmentId: string) =>
      request<{ success: boolean }>('DELETE', `/api/enrollments/${enrollmentId}`),

    promote: (enrollmentId: string, idempotencyKey?: string) =>
      request<{ data: Enrollment }>('POST', `/api/enrollments/${enrollmentId}/promote`, {
        body: {},
        idempotencyKey,
      }),
  }

  // ── Attendance ────────────────────────────────────────────

  const attendance = {
    getSessionRecords: (sessionId: string) =>
      request<{
        data: {
          session: {
            id: string
            classScheduleId: string
            className: string
            startsAt: string
            endsAt: string
            status: string
            teacherName: string
            roomName: string | null
          }
          enrolledStudents: Array<{
            studentId: string
            fullName: string
            phone: string | null
          }>
          records: AttendanceRecord[]
        }
      }>('GET', `/api/attendance/sessions/${sessionId}`),

    recordAttendance: (
      sessionId: string,
      input: { studentId: string; status: AttendanceRecord['status']; note?: string },
      idempotencyKey?: string,
    ) =>
      request<{ data: AttendanceRecord }>('POST', `/api/attendance/sessions/${sessionId}`, {
        body: input,
        idempotencyKey,
      }),

    deleteRecord: (id: string) =>
      request<{ success: boolean }>('DELETE', `/api/attendance/records/${id}`),

    lockSession: (sessionId: string, idempotencyKey?: string) =>
      request<{ data: { lockedCount: number } }>('POST', `/api/attendance/sessions/${sessionId}/lock`, {
        body: {},
        idempotencyKey,
      }),

    get: (sessionId: string) =>
      request<{ data: AttendanceRecord[] }>('GET', `/api/attendance/sessions/${sessionId}`),

    record: (
      sessionId: string,
      input: { studentId: string; status: AttendanceRecord['status']; note?: string },
      idempotencyKey?: string,
    ) =>
      request<{ data: AttendanceRecord }>('POST', `/api/attendance/sessions/${sessionId}`, {
        body: input,
        idempotencyKey,
      }),

    lock: (sessionId: string, idempotencyKey?: string) =>
      request<{ data: { lockedCount: number } }>('POST', `/api/attendance/sessions/${sessionId}/lock`, {
        body: {},
        idempotencyKey,
      }),

    getSessionQr: (sessionId: string) =>
      request<{ token: string; expiresAt: string; nonce: string }>('GET', `/api/attendance/sessions/${sessionId}/qr`),

    selfCheckIn: (qrToken: string, idempotencyKey?: string) =>
      request<{ success: boolean; record: AttendanceRecord; statusChanged: boolean }>(
        'POST',
        '/api/attendance/self-check-in',
        {
          body: { qrToken, idempotencyKey },
          idempotencyKey,
        },
      ),

    session: {
      get: (sessionId: string) =>
        request<{ data: AttendanceRecord[] }>('GET', `/api/attendance/sessions/${sessionId}`),

      record: (
        sessionId: string,
        input: { studentId: string; status: AttendanceRecord['status']; note?: string },
        idempotencyKey?: string,
      ) =>
        request<{ data: AttendanceRecord }>('POST', `/api/attendance/sessions/${sessionId}`, {
          body: input,
          idempotencyKey,
        }),

      lock: (sessionId: string, idempotencyKey?: string) =>
        request<{ data: { lockedCount: number } }>('POST', `/api/attendance/sessions/${sessionId}/lock`, {
          body: {},
          idempotencyKey,
        }),
    },
  }

  // ── Calendar (Class Sessions range) ─────────────────────────

  const calendar = {
    getClassSessions: (params: {
      from: string
      to: string
      teacherId?: string | undefined
      status?: ClassSessionCalendarItem['status'] | undefined
      locationId?: string | undefined
    }) =>
      request<{ data: ClassSessionCalendarItem[] }>('GET', '/api/class-sessions', { params }),
  }

  // ── Finance ───────────────────────────────────────────────

  const finance = {
    overview: () => request<{ organizationId: string; from: string; asOf: string; basis: 'RECORDED_CASH_V1'; overdueCount: number; currencies: Array<{ currency: string; recordedCash: string | null; cashReviewCount: number; unappliedBankBalance: string | null; unappliedBankCount: number; bankReviewCount: number; outstanding: string | null; pendingCount: number; outstandingReviewCount: number }> }>('GET', '/api/finance/overview'),
    bankReceipts: {
      applicationOptions: (receiptId: string, search = '', opts?: { signal?: AbortSignal }) =>
        request<BankApplicationOptions>('GET', `/api/finance/bank-receipts/${encodeURIComponent(receiptId)}/application-options`, { params: { search }, signal: opts?.signal }),
      applicationQuote: (receiptId: string, invoiceId: string, opts?: { signal?: AbortSignal }) =>
        request<BankApplicationQuote>('GET', `/api/finance/bank-receipts/${encodeURIComponent(receiptId)}/applications/quote`, { params: { invoiceId }, signal: opts?.signal }),
      apply: (receiptId: string, input: BankApplicationInput) =>
        request<{ data: BankApplicationResult }>('POST', `/api/finance/bank-receipts/${encodeURIComponent(receiptId)}/applications`, { body: input, idempotencyKey: input.commandKey }),
      applicationStatus: (receiptId: string, commandKey: string) =>
        request<BankApplicationStatus>('GET', `/api/finance/bank-receipts/${encodeURIComponent(receiptId)}/applications/commands/${encodeURIComponent(commandKey)}`),
      cancelApplication: (receiptId: string, input: BankApplicationCancellationInput) =>
        request<Exclude<BankApplicationStatus, { state: 'NOT_COMMITTED' }>>('POST', `/api/finance/bank-receipts/${encodeURIComponent(receiptId)}/applications/cancel`, { body: input, idempotencyKey: input.commandKey }),
      list: (params?: { status?: 'ALL' | 'APPLIED' | 'PARTIALLY_APPLIED' | 'UNAPPLIED' | 'REVIEW' | 'UNVERIFIED'; search?: string; page?: number; pageSize?: number }, opts?: { signal?: AbortSignal }) =>
        request<{ organizationId: string; actorId: string; legacyUnverifiedCount: number;
          pagination: { page: number; pageSize: number; total: number; totalPages: number };
          data: Array<{ id: string; bankReceiptId: string | null; transactionId: string | null; externalTransactionId: string; amount: string; currency: string;
            receivedAt: string; recordedAt: string | null; invoiceId: string | null; paymentId: string | null; paymentCode: string | null; originalMatch: string;
            status: 'APPLIED' | 'PARTIALLY_APPLIED' | 'UNAPPLIED' | 'REVIEW' | 'UNVERIFIED'; unappliedAmount: string | null; appliedAmount: string | null; applicationCount: number; suggestedInvoiceId: string | null; cashConfirmed: boolean; evidenceType: 'RECEIPT' | 'LEGACY' | 'REVIEW'; reviewReasons: string[];
            customerId: string | null; customerName: string | null; accountSuffix: string; gateway: string | null }> }>('GET', '/api/finance/bank-receipts', { params, signal: opts?.signal }),
    },
    invoices: {
      remind: (invoiceId: string, commandKey: string) =>
        request<{ status: string; deliveryConfirmed: boolean; message: string; logId: string }>('POST', '/api/finance/invoices/reminders', { body: { invoiceId, action: 'SEND_REMINDER', commandKey, confirmed: true }, idempotencyKey: commandKey }),

      manualOptions: (search = '', opts?: { signal?: AbortSignal }) =>
        request<ManualInvoiceOptions>('GET', '/api/finance/invoices/manual-creation', { params: { search }, signal: opts?.signal }),

      manualQuote: (customerProfileId: string, currency: string, opts?: { signal?: AbortSignal }) =>
        request<ManualInvoiceQuote>('GET', '/api/finance/invoices/manual-creation', { params: { customerProfileId, currency }, signal: opts?.signal }),

      createManual: (input: ManualInvoiceInput) =>
        request<{ data: Invoice; replayed: boolean }>('POST', '/api/finance/invoices', { body: input, idempotencyKey: input.commandKey }),

      list: (params?: PaginationParams & {
        status?: Invoice['status'] | 'FAILED' | 'OVERDUE' | undefined
        search?: string | undefined
        studentId?: string | undefined
        classScheduleId?: string | undefined
        dateFrom?: string | undefined
        dateTo?: string | undefined
      }) =>
        request<PaginatedResponse<Invoice>>('GET', '/api/finance/invoices', {
          params: params as Record<string, string | number | boolean | undefined> | undefined,
        }),

      get: (id: string) =>
        request<Invoice & { bankReconciliation: { requiresReview: boolean; pendingTransactionCount: number; reviewCaseCount: number } }>('GET', `/api/finance/invoices/${id}`),

      payments: (id: string) =>
        request<{ data: Payment[] }>('GET', `/api/finance/invoices/${id}/payments`).then((res) => res.data),

      collectionQuote: (id: string) =>
        request<InvoiceCollectionQuote>('GET', `/api/finance/invoices/${id}/confirm-payment`),

      confirmPayment: (id: string, input: InvoiceCollectionInput) =>
        request<{ invoice: Invoice; payment: Payment; replayed: boolean }>('POST', `/api/finance/invoices/${id}/confirm-payment`, { body: input, idempotencyKey: input.commandKey }),
    },

    providerAccounts: {
      list: () =>
        request<{ data: PaymentProviderAccount[] }>('GET', '/api/finance/provider-accounts').then((res) => res.data),

      create: (input: { provider: string; bankAccount?: string; bankCode?: string }) =>
        request<PaymentProviderAccount>('POST', '/api/finance/provider-accounts', { body: input }),
    },
  }

  // ── Payroll ───────────────────────────────────────────────

  const payroll = {
    periods: {
      list: (params?: PaginationParams & { year?: number | undefined; month?: number | undefined }) =>
        request<PaginatedResponse<PayrollPeriod>>('GET', '/api/payroll/periods', {
          params: params as Record<string, string | number | boolean | undefined> | undefined,
        }),

      get: (periodId: string) =>
        request<PayrollPeriod>('GET', `/api/payroll/periods/${periodId}`),

      approve: (periodId: string, idempotencyKey: string) =>
        request<PayrollPeriod>('POST', `/api/payroll/periods/${periodId}/approve`, { body: {}, idempotencyKey }),

      calculate: (input: { period: string }) =>
        request<PayrollPeriod>('POST', '/api/payroll/periods', { body: input }),

      addAllowance: (periodId: string, input: { teacherId: string; amount: string; reason: string }) =>
        request<PayrollComponent>('POST', `/api/payroll/periods/${periodId}/allowances`, { body: input }),
    },
  }

  // ── Notifications ─────────────────────────────────────────

  const notifications = {
    list: (params?: PaginationParams & { unreadOnly?: boolean | undefined }) =>
      request<PaginatedResponse<Notification>>('GET', '/api/me/notifications', {
        params: params as Record<string, string | number | boolean | undefined> | undefined,
      }),

    markRead: (notificationId: string) =>
      request<Notification>('POST', `/api/me/notifications/${notificationId}/read`, { body: {} }),

    markAllRead: () =>
      request<{ success: boolean }>('POST', '/api/me/notifications/read-all', { body: {} }),

    preferences: {
      get: () =>
        request<Record<string, unknown>>('GET', '/api/me/notification-preferences'),

      update: (prefs: Record<string, unknown>) =>
        request<Record<string, unknown>>('PUT', '/api/me/notification-preferences', { body: prefs }),
    },
  }
  // ── Organization ──────────────────────────────────────────

  const organization = {
    get: () =>
      request<{
        data: {
          id: string
          name: string
          slug: string
          logo?: string | null
          country?: string
          timezone: string
          currency: string
          locale: string
          dateFormat?: string
          timeFormat?: string
          weekStartsOn?: number
          terminologyPreset?: string
          planTier: string
          settings?: Record<string, unknown>
        }
      }>('GET', '/api/organization').then((res) => res.data),

    update: (input: {
      name?: string
      logo?: string | null
      country?: string
      currency?: string
      timezone?: string
      locale?: string
      dateFormat?: string
      timeFormat?: string
      weekStartsOn?: number
      terminologyPreset?: string
      settings?: Record<string, unknown>
    }) =>
      request<{
        data: {
          id: string
          name: string
          slug: string
          logo?: string | null
          country?: string
          timezone: string
          currency: string
          locale: string
          dateFormat?: string
          timeFormat?: string
          weekStartsOn?: number
          terminologyPreset?: string
          planTier: string
          settings?: Record<string, unknown>
        }
      }>('PATCH', '/api/organization', { body: input }).then((res) => res.data),
  }

  // ── Mobile Installation & Push Subscriptions ───────────

  const mobile = {
    profileSummary: (opts?: { signal?: AbortSignal }) => request<{ success: boolean; data: NativeProfileSummary }>('GET', '/api/mobile/profile', opts),
    requestAccountDeletion: (password: string) => request<{ success: boolean; data: AccountDeletionReceipt }>('POST', '/api/customer/account/deletion-request', { body: { password } }),
    registerInstallation: (
      input: {
        platform: 'IOS' | 'ANDROID' | 'WEB'
        installationId?: string
        appVersion: string
        deviceModel?: string
        osVersion?: string
      },
      opts?: { idempotencyKey?: string },
    ) =>
      request<{ installation: { id: string; platform: string; appVersion: string; status: string; lastSeenAt: string } }>(
        'POST',
        '/api/mobile/installations',
        { body: input, idempotencyKey: opts?.idempotencyKey },
      ),

    revokeInstallation: (installationId: string, opts?: { timeoutMs?: number }) =>
      request<{ success: boolean }>('DELETE', `/api/mobile/installations/${installationId}`, opts),

    registerPushSubscription: (
      input: {
        installationId: string
        providerToken: string
        provider?: 'EXPO_PUSH'
      },
      opts?: { idempotencyKey?: string },
    ) =>
      request<{ subscription: { id: string; status: string; provider: string; lastValidatedAt: string } }>(
        'POST',
        '/api/mobile/push-subscriptions',
        { body: input, idempotencyKey: opts?.idempotencyKey },
      ),

    revokePushSubscription: (subscriptionId: string) =>
      request<{ success: boolean }>('DELETE', `/api/mobile/push-subscriptions/${subscriptionId}`),
  }

  return {
    portal,
    staff,
    organization,
    students,
    teachers,
    classes,
    enrollments,
    attendance,
    calendar,
    finance,
    payroll,
    notifications,
    mobile,
  }
}

// ============================================================
// Default client instance (uses relative URLs — works in Next.js)
// For use in Client Components and browser context only
// ============================================================
export const apiClient = createApiClient({
  baseUrl: typeof window !== 'undefined' && window.location ? window.location.origin : '',
})

export type ApiClient = ReturnType<typeof createApiClient>
