import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@stuvin/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@stuvin/db')>()),
  withTenantContext: vi.fn(async (_organizationId, callback) => callback({
    customerProfile: {
      findFirst: vi.fn().mockResolvedValue({ id: 'stu_123', status: 'ACTIVE', deletedAt: null }),
    },
  })),
}))

// Mock dependencies
vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn().mockResolvedValue({
    organizationId: 'org_test_1',
    slug: 'test-studio',
    name: 'Test Studio',
    timezone: 'Asia/Ho_Chi_Minh',
    currency: 'VND',
    planTier: 'PRO',
  }),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

vi.mock('@/lib/feature-flags', () => ({ requireFeatureFlag: vi.fn().mockResolvedValue(undefined) }))

vi.mock('@stuvin/auth', () => ({
  ForbiddenError: class ForbiddenError extends Error {},
  auth: {
    api: {
      getSession: vi.fn().mockResolvedValue({
        user: { id: 'usr_staff_1', role: 'ADMIN' },
      }),
    },
  },
  requirePermission: vi.fn().mockResolvedValue(undefined),
  getUserPermissions: vi.fn().mockResolvedValue(['class.read', 'class.write', 'attendance.write', 'marketing.write', 'pos.write', 'payroll.process']),
}))

const mockClassService = {
  getClassRoster: vi.fn(),
  cancelBooking: vi.fn(),
}

const mockAttendanceService = {
  markAttendance: vi.fn(),
  quickWalkInBooking: vi.fn(),
}

const mockTrialBookingService = {
  bookTrialClass: vi.fn(),
}

const mockPosOrderService = {
  processPosCheckout: vi.fn(),
}

const mockPayrollService = {
  calculateSessionPayroll: vi.fn(),
}

vi.mock('@/lib/service-factory', () => ({
  createClassService: vi.fn(() => mockClassService),
  createAttendanceService: vi.fn(() => mockAttendanceService),
  createTrialBookingService: vi.fn(() => mockTrialBookingService),
  createPosOrderService: vi.fn(() => mockPosOrderService),
  createPayrollService: vi.fn(() => mockPayrollService),
}))

import { GET as getRosterRoute } from '../app/api/classes/[id]/roster/route.ts'
import { PATCH as markAttendanceRoute } from '../app/api/classes/[id]/roster/[enrollmentId]/attendance/route.ts'
import { POST as walkInRoute } from '../app/api/classes/[id]/roster/walk-in/route.ts'
import { POST as bookTrialRoute } from '../app/api/trial/book/route.ts'
import { PATCH as cancelBookingRoute } from '../app/api/classes/enrollments/[enrollmentId]/cancel/route.ts'
import { POST as posCheckoutRoute } from '../app/api/pos/checkout/route.ts'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { POST as calculatePayrollRoute } from '../app/api/payroll/sessions/[sessionId]/calculate/route.ts'

describe('Domain HTTP Route Handlers (Next.js 16 App Router)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('A. GET /api/classes/[sessionId]/roster returns class roster', async () => {
    mockClassService.getClassRoster.mockResolvedValue({
      session: { id: 'sess_1', name: 'Yoga Morning' },
      roster: [{ id: 'enr_1', studentName: 'Nguyen A' }],
      waitlist: [],
      cancelled: [],
      stats: { totalBooked: 1, totalAttended: 0, totalNoShow: 0, totalWaitlisted: 0, capacity: 15 },
    })

    const req = new NextRequest('http://localhost:3000/api/classes/sess_1/roster')
    const res = await getRosterRoute(req, { params: Promise.resolve({ id: 'sess_1' }) })
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.data.session.id).toBe('sess_1')
    expect(mockClassService.getClassRoster).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org_test_1' }),
      'sess_1',
    )
  })

  it('B. PATCH /api/classes/[sessionId]/roster/[enrollmentId]/attendance marks attendance', async () => {
    mockAttendanceService.markAttendance.mockResolvedValue({
      success: true,
      enrollment: { id: 'enr_1', status: 'ATTENDED' },
      attendanceRecord: { id: 'att_1', status: 'PRESENT' },
    })

    const req = new NextRequest('http://localhost:3000/api/classes/sess_1/roster/enr_1/attendance', {
      method: 'PATCH',
      body: JSON.stringify({ status: 'ATTENDED', note: 'Đến đúng giờ' }),
    })
    const res = await markAttendanceRoute(req, {
      params: Promise.resolve({ id: 'sess_1', enrollmentId: 'enr_1' }),
    })
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.enrollment.status).toBe('ATTENDED')
    expect(mockAttendanceService.markAttendance).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org_test_1' }),
      'enr_1',
      'ATTENDED',
      'usr_staff_1',
      { note: 'Đến đúng giờ' },
    )
  })

  it('C. POST /api/classes/[sessionId]/roster/walk-in processes quick walk-in', async () => {
    mockAttendanceService.quickWalkInBooking.mockResolvedValue({
      success: true,
      enrollment: { id: 'enr_walkin', status: 'ATTENDED' },
      attendanceRecord: { id: 'att_walkin', status: 'PRESENT' },
      remainingCredits: 4,
    })

    const req = new NextRequest('http://localhost:3000/api/classes/sess_1/roster/walk-in', {
      method: 'POST',
      body: JSON.stringify({ studentId: 'stu_123', notes: 'Khách đến tập trực tiếp' }),
    })
    const res = await walkInRoute(req, { params: Promise.resolve({ id: 'sess_1' }) })
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.remainingCredits).toBe(4)
    expect(mockAttendanceService.quickWalkInBooking).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org_test_1' }),
      'stu_123',
      'sess_1',
      'usr_staff_1',
      { notes: 'Khách đến tập trực tiếp' },
    )
  })

  it('D. POST /api/trial/book registers trial booking with CRM lead & task creation', async () => {
    mockTrialBookingService.bookTrialClass.mockResolvedValue({
      success: true,
      leadId: 'lead_1',
      studentId: 'stu_shadow_1',
      enrollmentId: 'enr_trial_1',
      staffTaskId: 'task_1',
      isNewLead: true,
      isNewStudent: true,
    })

    const req = new NextRequest('http://localhost:3000/api/trial/book', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Tran Van Khach',
        phoneNumber: '0987654321',
        classSessionId: 'sess_1',
        trialSource: 'ZALO_ADS',
      }),
    })
    const res = await bookTrialRoute(req)
    const json = await res.json()

    expect(res.status).toBe(201)
    expect(json.success).toBe(true)
    expect(json.data.leadId).toBe('lead_1')
    expect(mockTrialBookingService.bookTrialClass).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org_test_1' }),
      expect.objectContaining({
        fullName: 'Tran Van Khach',
        phoneNumber: '0987654321',
        classSessionId: 'sess_1',
        trialSource: 'ZALO_ADS',
      }),
    )
  })

  it('E. PATCH /api/classes/enrollments/[enrollmentId]/cancel processes cancellation policy', async () => {
    mockClassService.cancelBooking.mockResolvedValue({
      success: true,
      enrollment: { id: 'enr_1', status: 'CANCELLED_EARLY' },
      cancellationType: 'CANCELLED_EARLY',
      hoursUntilClass: 24,
      creditRefunded: true,
    })

    const req = new NextRequest('http://localhost:3000/api/classes/enrollments/enr_1/cancel', {
      method: 'PATCH',
      body: JSON.stringify({ reason: 'Bận đột xuất', canceledByRule: 'STUDENT' }),
    })
    const res = await cancelBookingRoute(req, {
      params: Promise.resolve({ enrollmentId: 'enr_1' }),
    })
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.data.cancellationType).toBe('CANCELLED_EARLY')
    expect(json.data.creditRefunded).toBe(true)
    expect(mockClassService.cancelBooking).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org_test_1' }),
      'enr_1',
      { reason: 'Bận đột xuất', canceledByRule: 'STUDENT' },
    )
  })

  it('F. POST /api/pos/checkout processes full POS transaction', async () => {
    mockPosOrderService.processPosCheckout.mockResolvedValue({
      orderId: 'ord_1',
      invoiceId: 'inv_1',
      paymentId: 'pay_1',
      orderNumber: 'POS-20260901-0001',
      subTotal: 500000,
      discountAmount: 0,
      finalTotal: 500000,
      amountPaid: 500000,
      changeDue: 0,
      paymentStatus: 'PAID',
    })

    const req = new NextRequest('http://localhost:3000/api/pos/checkout', {
      method: 'POST',
      body: JSON.stringify({
        customerId: 'cust_1',
        cartItems: [
          {
            itemId: 'off_1',
            itemType: 'OFFERING',
            quantity: 1,
            unitPrice: 500000,
          },
        ],
        paymentMethod: 'CASH',
        amountPaid: 500000,
      }),
    })
    const res = await posCheckoutRoute(req)
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.data.orderNumber).toBe('POS-20260901-0001')
    expect(requireFeatureFlag).toHaveBeenCalledWith('org_test_1', 'feature_pos_enabled')
    expect(mockPosOrderService.processPosCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org_test_1' }),
      expect.objectContaining({
        customerId: 'cust_1',
        amountPaid: 500000,
      }),
    )
  })

  it('rejects an unverified manual discount before creating a POS order', async () => {
    const req = new NextRequest('http://localhost:3000/api/pos/checkout', {
      method: 'POST',
      body: JSON.stringify({
        customerId: 'cust_1',
        cartItems: [{ itemId: 'off_1', itemType: 'OFFERING', quantity: 1, unitPrice: 500000 }],
        discountAmount: 50000,
        paymentMethod: 'CASH',
        amountPaid: 450000,
      }),
    })

    expect((await posCheckoutRoute(req)).status).toBe(400)
    expect(mockPosOrderService.processPosCheckout).not.toHaveBeenCalled()
  })

  it('G. POST /api/payroll/sessions/[sessionId]/calculate triggers session payroll calculation', async () => {
    mockPayrollService.calculateSessionPayroll.mockResolvedValue({
      sessionId: 'sess_1',
      payrollRecordId: 'pr_1',
      teacherId: 'tch_1',
      isSubstitute: false,
      attendeeCount: 8,
      basePay: 200000,
      bonusPay: 160000,
      totalPay: 360000,
      currency: 'VND',
    })

    const req = new NextRequest('http://localhost:3000/api/payroll/sessions/sess_1/calculate', {
      method: 'POST',
    })
    const res = await calculatePayrollRoute(req, {
      params: Promise.resolve({ sessionId: 'sess_1' }),
    })
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.data.totalPay).toBe(360000)
    expect(mockPayrollService.calculateSessionPayroll).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org_test_1' }),
      'sess_1',
      'usr_staff_1',
    )
  })
})
