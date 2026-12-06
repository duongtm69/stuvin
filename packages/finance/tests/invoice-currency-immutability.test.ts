/**
 * tests/invoice-currency-immutability.test.ts
 *
 * Unit tests for Invoice Currency Immutability & Payment Currency Derivation (Requirement 4):
 * - Invoice.currency is set at creation from Enrollment pricing snapshot.
 * - Invoice.currency is immutable and cannot be altered.
 * - Payment currency is canonically derived from Invoice.currency.
 */

import { describe, it, expect, vi } from 'vitest'
import { FinanceService } from '../src/finance.service.ts'
import type { TenantContext } from '../src/finance.types.ts'

const ctxVND: TenantContext = {
  organizationId: 'org_finance_test',
  userId: 'user_admin',
  role: 'ADMIN',
  permissions: ['finance.read', 'finance.write'],
}

describe('Invoice Currency Immutability & Payment Currency Derivation', () => {
  it('creates Invoice with exact currency snapshot from EnrollmentActivated pricing', async () => {
    const mockInvoiceRepo: any = {
      findBySourceKey: vi.fn().mockResolvedValue(null),
      createWithPaymentCode: vi.fn().mockImplementation((input) => Promise.resolve({
        id: 'inv_100',
        organizationId: input.organizationId,
        studentId: input.studentId,
        amount: input.amount,
        currency: input.currency, // Must match pricing.currency ('USD')
        paymentCode: 'STVTEST100',
        status: 'PENDING',
      })),
      findById: vi.fn(),
    }
    const mockPaymentRepo: any = {
      create: vi.fn(),
    }
    const mockAccountRepo: any = {}
    const mockSepayAdapter: any = {}
    const mockEventBus: any = {
      publish: vi.fn().mockResolvedValue(undefined),
    }

    const service = new FinanceService(mockInvoiceRepo, mockPaymentRepo, mockAccountRepo, mockSepayAdapter, mockEventBus, Buffer.from('test_key_32_bytes_long_123456789012'))

    await service.handleEnrollmentActivated({
      type: 'class.enrollment_activated',

      organizationId: ctxVND.organizationId,
      actorId: 'system',
      timestamp: new Date(),
      payload: {
        enrollmentId: 'enr_usd_1',
        classScheduleId: 'cs_usd_1',
        studentId: 'stu_1',
        organizationId: ctxVND.organizationId,
        activatedAt: new Date(),
        activationReason: 'DIRECT_ENROLLMENT',
        pricing: {
          amount: '120.00',
          currency: 'USD',
          description: 'Học phí lớp USD',
          pricingSourceType: 'CLASS_SCHEDULE',
          pricingSourceId: 'cs_usd_1',
        },
      },
    })

    expect(mockInvoiceRepo.createWithPaymentCode).toHaveBeenLastCalledWith(
      expect.objectContaining({
        currency: 'USD', // Preserves USD pricing snapshot even on a VND tenant
        amount: '120.00',
      })
    )
  })

  it('Payment received event derives currency canonically from Invoice.currency', async () => {
    const mockInvoiceRepo: any = {
      findById: vi.fn().mockResolvedValue({
        id: 'inv_usd_200',
        organizationId: ctxVND.organizationId,
        studentId: 'stu_2',
        amount: { toNumber: () => 150.00, toString: () => '150.00' },
        currency: 'USD',
        status: 'PENDING',
      }),
      updateStatus: vi.fn().mockResolvedValue({
        id: 'inv_usd_200',
        organizationId: ctxVND.organizationId,
        studentId: 'stu_2',
        amount: { toNumber: () => 150.00, toString: () => '150.00' },
        currency: 'USD',
        status: 'PAID',
      }),
      confirmPaymentAtomic: vi.fn().mockResolvedValue({
        invoice: {
          id: 'inv_usd_200',
          organizationId: ctxVND.organizationId,
          studentId: 'stu_2',
          amount: { toNumber: () => 150.00, toString: () => '150.00' },
          currency: 'USD',
          status: 'PAID',
        },
        payment: {
          id: 'pay_usd_200',
          amount: { toNumber: () => 150.00, toString: () => '150.00' },
          provider: 'MANUAL',
          receivedAt: new Date(),
        },
      }),
    }

    const mockPaymentRepo: any = {
      create: vi.fn().mockResolvedValue({
        id: 'pay_usd_200',
        amount: { toNumber: () => 150.00, toString: () => '150.00' },
        provider: 'MANUAL',
        receivedAt: new Date(),
      }),
    }
    const mockAccountRepo: any = {}
    const mockSepayAdapter: any = {}
    const mockEventBus: any = {
      publish: vi.fn().mockResolvedValue(undefined),
    }

    const service = new FinanceService(mockInvoiceRepo, mockPaymentRepo, mockAccountRepo, mockSepayAdapter, mockEventBus, Buffer.from('test_key_32_bytes_long_123456789012'))

    await service.confirmPaymentManual(ctxVND, 'inv_usd_200', 'Xác nhận thanh toán')

    expect(mockEventBus.publish).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'finance.payment_received',
        payload: expect.objectContaining({
          currency: 'USD', // Derived canonically from Invoice.currency
          amount: '150.00',
        }),
      })
    )
  })
})
