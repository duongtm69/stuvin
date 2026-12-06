/**
 * packages/auth/src/platform-renewal-dunning.ts
 *
 * Deterministic Renewal & Multi-Stage Dunning Engine for STUVIN P2.2
 */
import {
  platformPrisma,
  PlatformPaymentProvider,
  PlanTier,
} from '@stuvin/db'
import { CommercialLifecycleService } from './platform-commercial-lifecycle'
import { CANONICAL_PLAN_CATALOG, getPlanDefinition } from './platform-commercial-catalog'

export const PLAN_PRICING: Record<PlanTier, { MONTHLY: number; YEARLY: number }> = {
  FREE: {
    MONTHLY: CANONICAL_PLAN_CATALOG.FREE.monthlyPrice,
    YEARLY: CANONICAL_PLAN_CATALOG.FREE.annualPrice,
  },
  STARTER: {
    MONTHLY: CANONICAL_PLAN_CATALOG.STARTER.monthlyPrice,
    YEARLY: CANONICAL_PLAN_CATALOG.STARTER.annualPrice,
  },
  PRO: {
    MONTHLY: CANONICAL_PLAN_CATALOG.PRO.monthlyPrice,
    YEARLY: CANONICAL_PLAN_CATALOG.PRO.annualPrice,
  },
  SCALE: {
    MONTHLY: CANONICAL_PLAN_CATALOG.SCALE.monthlyPrice,
    YEARLY: CANONICAL_PLAN_CATALOG.SCALE.annualPrice,
  },
  PROFESSIONAL: {
    MONTHLY: CANONICAL_PLAN_CATALOG.PROFESSIONAL.monthlyPrice,
    YEARLY: CANONICAL_PLAN_CATALOG.PROFESSIONAL.annualPrice,
  },
  ENTERPRISE: {
    MONTHLY: CANONICAL_PLAN_CATALOG.ENTERPRISE.monthlyPrice,
    YEARLY: CANONICAL_PLAN_CATALOG.ENTERPRISE.annualPrice,
  },
}

export class RenewalDunningService {
  /**
   * Generates a deterministic renewal invoice for a studio subscription.
   * Idempotent: Guaranteeing exactly 1 invoice per billing cycle.
   */
  static async generateRenewalInvoice(params: {
    organizationId: string
    periodStart?: Date
    periodEnd?: Date
  }) {
    const { organizationId } = params

    const subscription = await platformPrisma.platformSubscription.findUnique({
      where: { organizationId },
      include: { organization: true },
    })

    if (!subscription) {
      throw new Error(`Subscription not found for Studio ${organizationId}`)
    }

    const now = new Date()
    const periodStart = params.periodStart ?? subscription.currentPeriodEnd ?? now
    const cycleDurationDays = subscription.billingCycle === 'YEARLY' ? 365 : 30
    const periodEnd =
      params.periodEnd ?? new Date(periodStart.getTime() + cycleDurationDays * 24 * 60 * 60 * 1000)
    const dueAt = new Date(periodStart.getTime() + 7 * 24 * 60 * 60 * 1000) // 7 days grace

    // Idempotency check: Look for existing invoice overlapping exact start & end
    const existingInvoice = await platformPrisma.platformInvoice.findFirst({
      where: {
        subscriptionId: subscription.id,
        periodStart: { lte: new Date(periodStart.getTime() + 60000), gte: new Date(periodStart.getTime() - 60000) },
        periodEnd: { lte: new Date(periodEnd.getTime() + 60000), gte: new Date(periodEnd.getTime() - 60000) },
      },
    })

    if (existingInvoice) {
      return { invoice: existingInvoice, isNew: false }
    }

    const planTier = subscription.planTier
    const cycle = subscription.billingCycle as 'MONTHLY' | 'YEARLY'
    const catalogVersion = subscription.planCatalogVersion || 'v1.0'
    const planDef = getPlanDefinition(planTier, catalogVersion)
    const basePlanPrice = cycle === 'YEARLY' ? planDef.annualPrice : planDef.monthlyPrice

    // Calculate active purchased add-ons
    const activeAddons = await platformPrisma.tenantPurchasedAddon.findMany({
      where: { organizationId, status: 'ACTIVE' },
    }).catch(() => [])

    let addonTotal = 0
    for (const addon of activeAddons) {
      const addonPrice = Number(addon.unitPrice) * addon.quantity
      const addonCyclePrice = cycle === 'YEARLY' ? addonPrice * 10 : addonPrice // 10 mo for annual
      addonTotal += addonCyclePrice
    }

    const unitPrice = basePlanPrice + addonTotal
    const discount = 0
    const finalAmount = unitPrice - discount
    const paymentCode = `STV${Date.now().toString().slice(-6)}`

    let invoice: Awaited<ReturnType<typeof platformPrisma.platformInvoice.create>>
    try {
      invoice = await platformPrisma.platformInvoice.create({
        data: {
          subscriptionId: subscription.id,
          organizationId,
          amount: finalAmount,
          currency: 'VND',
          status: 'PENDING',
          paymentCode,
          periodStart,
          periodEnd,
          dueAt,
          provider: subscription.preferredProvider,
          // Commercial terms snapshot
          planTier,
          planCatalogVersion: catalogVersion,
          marketingPlanName: planDef.displayName,
          billingInterval: cycle,
          unitPrice,
          discount,
          finalAmount,
          metadata: {
            basePlanPrice,
            addonTotal,
            catalogVersion,
            addons: activeAddons.map((a: { addonKey: string; quantity: number; unitPrice: unknown }) => ({
              addonKey: a.addonKey,
              quantity: a.quantity,
              unitPrice: Number(a.unitPrice),
            })),
          },
        },
      })
    } catch (err: unknown) {
      const pError = err as { code?: string; message?: string }
      if (pError?.code === 'P2002' || pError?.message?.includes('Unique constraint failed')) {
        const raceWinner = await platformPrisma.platformInvoice.findFirst({
          where: {
            subscriptionId: subscription.id,
            periodStart,
            periodEnd,
          },
        })
        if (raceWinner) {
          return { invoice: raceWinner, isNew: false }
        }
      }
      throw err
    }

    return { invoice, isNew: true }
  }

  /**
   * Handles payment failure: transitions invoice to PAST_DUE and opens a DunningCase.
   */
  static async handlePaymentFailure(params: {
    invoiceId: string
    failureReason: string
    correlationId?: string
  }) {
    const { invoiceId, failureReason, correlationId } = params

    const invoice = await platformPrisma.platformInvoice.findUnique({
      where: { id: invoiceId },
      include: { subscription: true },
    })

    if (!invoice || !invoice.subscription) {
      throw new Error(`Invoice ${invoiceId} not found`)
    }

    // 1. Update invoice status
    await platformPrisma.platformInvoice.update({
      where: { id: invoiceId },
      data: { status: 'PAST_DUE' },
    })

    // 2. Open or get existing DunningCase
    const dunningCase = await platformPrisma.platformDunningCase.upsert({
      where: { invoiceId },
      create: {
        organizationId: invoice.organizationId,
        subscriptionId: invoice.subscriptionId,
        invoiceId: invoice.id,
        status: 'ACTIVE',
        currentStage: 0,
        nextAttemptAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000), // T+3 days
        suspensionEligibleAt: new Date(Date.now() + 22 * 24 * 60 * 60 * 1000), // T+22 days
        notes: failureReason,
      },
      update: {
        status: 'ACTIVE',
        notes: failureReason,
      },
    })

    // 3. Record Dunning Attempt
    await platformPrisma.platformDunningAttempt.create({
      data: {
        caseId: dunningCase.id,
        stage: dunningCase.currentStage,
        channel: 'EMAIL',
        scheduledAt: new Date(),
        executedAt: new Date(),
        status: 'DELIVERED',
        errorMsg: failureReason,
      },
    })

    // 4. Transition lifecycle to PAST_DUE
    await CommercialLifecycleService.transitionStudioLifecycle({
      organizationId: invoice.organizationId,
      toStatus: 'PAST_DUE',
      source: 'DUNNING',
      reason: `Thanh toán gia hạn không thành công: ${failureReason}`,
      correlationId,
    })

    return { success: true, dunningCaseId: dunningCase.id }
  }

  /**
   * Handles payment success: allocates payment, resolves dunning case, restores lifecycle to ACTIVE.
   */
  static async handlePaymentSuccess(params: {
    invoiceId: string
    amount: number
    provider: PlatformPaymentProvider
    transactionRef?: string
    paymentReference?: string
    receiptUrl?: string
    actorId?: string
    correlationId?: string
  }) {
    const { invoiceId, amount, provider, receiptUrl, actorId, correlationId } = params
    const transactionRef = params.transactionRef ?? params.paymentReference ?? `TXN-${Date.now()}`

    const invoice = await platformPrisma.platformInvoice.findUnique({
      where: { id: invoiceId },
      include: { subscription: true, payments: true },
    })

    if (!invoice || !invoice.subscription) {
      throw new Error(`Invoice ${invoiceId} not found`)
    }

    // Check duplicate payment reference
    const existingPayment = await platformPrisma.platformPayment.findUnique({
      where: {
        provider_transactionRef: {
          provider,
          transactionRef,
        },
      },
    })

    if (existingPayment) {
      return { success: true, paymentId: existingPayment.id, duplicateDetected: true, alreadySettled: true }
    }

    const result = await platformPrisma.$transaction(async (tx) => {
      // 1. Create Payment record
      const payment = await tx.platformPayment.create({
        data: {
          invoiceId,
          organizationId: invoice.organizationId,
          amount,
          currency: invoice.currency,
          provider,
          transactionRef,
          receiptUrl: receiptUrl ?? null,
          recordedBy: actorId ?? 'system',
        },
      })

      // 2. Calculate total paid
      const allPayments = await tx.platformPayment.findMany({
        where: { invoiceId },
        select: { amount: true },
      })
      const totalPaid = allPayments.reduce((sum: number, p) => sum + Number(p.amount), 0)
      const isFullyPaid = totalPaid >= Number(invoice.amount)

      // 3. Update invoice
      await tx.platformInvoice.update({
        where: { id: invoiceId },
        data: {
          paidAmount: totalPaid,
          ...(isFullyPaid ? { status: 'PAID', paidAt: new Date(), provider } : {}),
        },
      })

      // 4. Resolve Dunning Case if fully paid
      if (isFullyPaid) {
        await tx.platformDunningCase.updateMany({
          where: { invoiceId, status: 'ACTIVE' },
          data: {
            status: 'RECOVERED',
            resolvedAt: new Date(),
            recoveryMethod: provider,
          },
        })
      }

      return { payment, totalPaid, isFullyPaid }
    })

    // 5. Restore lifecycle to ACTIVE
    if (result.isFullyPaid) {
      await CommercialLifecycleService.transitionStudioLifecycle({
        organizationId: invoice.organizationId,
        toStatus: 'ACTIVE',
        source: 'PAYMENT',
        reason: `Đã thanh toán thành công hóa đơn ${invoice.id} (Mã GD: ${transactionRef})`,
        actorId,
        correlationId,
      })
    }

    return {
      success: true,
      paymentId: result.payment.id,
      isFullyPaid: result.isFullyPaid,
      totalPaid: result.totalPaid,
    }
  }

  /**
   * Closed Beta Safe Suspension Check & Execution.
   */
  static async executeSafeSuspension(params: {
    organizationId: string
    actorId?: string
    reason?: string
    correlationId?: string
  }) {
    const { organizationId, actorId, reason, correlationId } = params

    const org = await platformPrisma.organization.findUnique({
      where: { id: organizationId },
      include: {
        platformSubscription: {
          include: {
            invoices: {
              where: { status: { in: ['PENDING', 'PAST_DUE'] } },
              include: { payments: true, dunningCase: true },
            },
          },
        },
      },
    })

    if (!org || !org.platformSubscription) {
      throw new Error(`Studio ${organizationId} không tồn tại`)
    }

    const unpaidInvoices = org.platformSubscription.invoices
    if (unpaidInvoices.length === 0) {
      throw new Error('Studio không có hóa đơn quá hạn chưa thanh toán, không thể suspend tự động')
    }

    return CommercialLifecycleService.transitionStudioLifecycle({
      organizationId,
      toStatus: 'SUSPENDED',
      source: actorId ? 'ADMIN' : 'DUNNING',
      reason: reason ?? 'Tạm dừng do quá hạn thanh toán nhiều kỳ (Dunning policy)',
      actorId,
      correlationId,
    })
  }
}
