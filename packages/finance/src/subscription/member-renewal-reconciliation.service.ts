/**
 * packages/finance/src/subscription/member-renewal-reconciliation.service.ts
 *
 * Member Subscription Renewal Reconciliation Service for Domain A (Studio -> Member).
 * Detects and repairs period, invoice, and status drift without fabricating synthetic payments (R4B-1).
 */

import {
  prisma,
  type Prisma,
} from '@stuvin/db'

export type ReconciliationDiscrepancyType =
  | 'ORPHAN_PERIOD_INVOICE_MISSING'
  | 'UNSETTLED_PERIOD_WITH_PAID_INVOICE'
  | 'FUTURE_PERIOD_ACTIVATED_EARLY'
  | 'SETTLED_PERIOD_NOT_ACTIVATED'
  | 'CANCELED_SUB_WITH_UNPAID_FUTURE_INVOICE'
  | 'PLAN_CHANGE_UNPAID_INVOICE_MISMATCH'
  | 'SUBSCRIPTION_STATUS_DRIFT'
  | 'MISSING_RENEWAL_CREDITS'
  | 'UNPAID_OBLIGATION_STACKING'
  | 'MULTIPLE_ACTIONABLE_FUTURE_INVOICES'
  | 'PAID_FUTURE_PERIOD_CANCELED_PREMATURELY'
  | 'SETTLED_PERIOD_PLAN_MISMATCH'

export interface DiscrepancyReport {
  type: ReconciliationDiscrepancyType
  subscriptionId: string
  periodId?: string | undefined
  invoiceId?: string | undefined
  details: string
  repaired: boolean
  repairAction?: string | undefined
}

export interface SubscriptionReconciliationResult {
  subscriptionId: string
  discrepanciesFound: number
  discrepanciesRepaired: number
  reports: DiscrepancyReport[]
}

export class MemberRenewalReconciliationService {
  constructor(private readonly db: typeof prisma = prisma) {}

  private async acquireAdvisoryLock(tx: Prisma.TransactionClient, key: string): Promise<void> {
    if (typeof tx.$executeRaw === 'function') {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
    }
  }

  private async runInTransaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.db.$transaction(callback)
  }

  /**
   * Reconciles a single subscription's periods, invoices, and entitlements.
   */
  async reconcileSubscription(
    organizationId: string,
    subscriptionId: string,
  ): Promise<SubscriptionReconciliationResult> {
    return await this.runInTransaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", organizationId)
      await this.acquireAdvisoryLock(tx, `sub:${subscriptionId}`)

      const subscription = await tx.memberSubscription.findFirst({
        where: { id: subscriptionId, organizationId },
        include: {
          offering: { include: { prices: true } },
          periods: {
            orderBy: { periodStart: 'desc' },
            include: { invoice: true },
          },
          entitlements: true,
        },
      })

      if (!subscription) {
        return {
          subscriptionId,
          discrepanciesFound: 0,
          discrepanciesRepaired: 0,
          reports: [],
        }
      }

      const now = new Date()
      const reports: DiscrepancyReport[] = []

      for (const period of subscription.periods) {
        // 1. Check for missing or orphan invoice
        if (!period.invoiceId || !period.invoice) {
          const invoiceSourceKey = `member-subscription-period:${subscription.id}:${period.periodStart.toISOString()}:${period.periodEnd.toISOString()}`
          const existingInvoice = await tx.invoice.findUnique({
            where: { sourceKey: invoiceSourceKey },
          })

          if (existingInvoice) {
            await tx.memberSubscriptionPeriod.update({
              where: { id: period.id },
              data: { invoiceId: existingInvoice.id },
            })
            reports.push({
              type: 'ORPHAN_PERIOD_INVOICE_MISSING',
              subscriptionId: subscription.id,
              periodId: period.id,
              invoiceId: existingInvoice.id,
              details: `Period ${period.id} was missing invoice reference; linked to existing invoice ${existingInvoice.id}`,
              repaired: true,
              repairAction: 'LINKED_EXISTING_INVOICE',
            })
          } else {
            // Repair: Recreate the missing invoice with line item snapshot
            const activeOffering = subscription.offering
            const price = activeOffering.prices[0]
            const amount = price?.amount ?? 0
            const currency = price?.currency ?? 'VND'

            const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
            let paymentCode = 'STV'
            for (let i = 0; i < 10; i++) {
              paymentCode += chars.charAt(Math.floor(Math.random() * chars.length))
            }

            const repairedInvoice = await tx.invoice.create({
              data: {
                organizationId,
                customerProfileId: subscription.customerProfileId,
                sourceType: 'MEMBER_SUBSCRIPTION',
                sourceId: subscription.id,
                sourceKey: invoiceSourceKey,
                amount,
                currency,
                description: `Subscription Renewal [${activeOffering.name}] (Reconciled)`,
                pricingSourceType: 'OFFERING_PRICE',
                pricingSourceId: price?.id ?? activeOffering.id,
                status: 'PENDING',
                paymentCode,
                dueAt: period.periodStart,
                lines: {
                  create: [
                    {
                      description: `Subscription Renewal [${activeOffering.name}] (${period.periodStart.toISOString().slice(0, 10)} - ${period.periodEnd.toISOString().slice(0, 10)})`,
                      quantity: 1,
                      unitAmount: amount,
                      currency,
                      discount: 0,
                      tax: 0,
                      lineTotal: amount,
                      pricingSourceType: 'OFFERING_PRICE',
                      pricingSourceId: price?.id ?? activeOffering.id,
                    },
                  ],
                },
              },
            })

            await tx.memberSubscriptionPeriod.update({
              where: { id: period.id },
              data: { invoiceId: repairedInvoice.id },
            })

            reports.push({
              type: 'ORPHAN_PERIOD_INVOICE_MISSING',
              subscriptionId: subscription.id,
              periodId: period.id,
              invoiceId: repairedInvoice.id,
              details: `Period ${period.id} had no invoice; regenerated invoice ${repairedInvoice.id}`,
              repaired: true,
              repairAction: 'CREATED_MISSING_INVOICE',
            })
          }
        }

        // 2. Check for paid invoice vs period status (settlement vs effectiveness separation)
        const currentInvoice = period.invoice
        const now = new Date()
        const isFuture = period.periodStart > now

        if (currentInvoice && currentInvoice.status === 'PAID') {
          if (isFuture) {
            // Future period paid early!
            if (period.status === 'ACTIVE' || period.activatedAt !== null) {
              // Was prematurely activated before periodStart!
              // Safety Check: RECONCILIATION_DESTRUCTIVE_CREDIT_UNDO = 0
              // If CreditLedgerEntry already exists or entitlement was modified, DO NOT destructively undo!
              const creditGrantKey = `cle:sub_period:${subscription.id}:${period.periodStart.toISOString()}:${period.periodEnd.toISOString()}`
              const existingCle = await tx.creditLedgerEntry.findUnique({
                where: { idempotencyKey: creditGrantKey },
              })

              if (existingCle) {
                reports.push({
                  type: 'FUTURE_PERIOD_ACTIVATED_EARLY',
                  subscriptionId: subscription.id,
                  periodId: period.id,
                  invoiceId: currentInvoice.id,
                  details: `Future period ${period.id} was activated early and has existing CreditLedgerEntry ${existingCle.id}. Destructive credit undo is forbidden; requires manual review.`,
                  repaired: false,
                  repairAction: 'MANUAL_REVIEW',
                })
              } else {
                await tx.memberSubscriptionPeriod.update({
                  where: { id: period.id },
                  data: {
                    status: 'SETTLED',
                    settledAt: currentInvoice.paidAt ?? now,
                    activatedAt: null,
                  },
                })
                reports.push({
                  type: 'FUTURE_PERIOD_ACTIVATED_EARLY',
                  subscriptionId: subscription.id,
                  periodId: period.id,
                  invoiceId: currentInvoice.id,
                  details: `Future period ${period.id} was activated early with zero credit side effects; safely reverted to SETTLED until ${period.periodStart.toISOString()}`,
                  repaired: true,
                  repairAction: 'REVERTED_TO_SETTLED',
                })
              }
            } else if (period.status !== 'SETTLED') {
              await tx.memberSubscriptionPeriod.update({
                where: { id: period.id },
                data: {
                  status: 'SETTLED',
                  settledAt: currentInvoice.paidAt ?? now,
                },
              })
              reports.push({
                type: 'UNSETTLED_PERIOD_WITH_PAID_INVOICE',
                subscriptionId: subscription.id,
                periodId: period.id,
                invoiceId: currentInvoice.id,
                details: `Future invoice ${currentInvoice.id} was PAID but Period ${period.id} was ${period.status}; marked SETTLED`,
                repaired: true,
                repairAction: 'MARKED_SETTLED',
              })
            }
          } else {
            // Boundary has arrived or passed (periodStart <= now)!
            if (period.status !== 'ACTIVE' || period.activatedAt === null) {
              await tx.memberSubscriptionPeriod.update({
                where: { id: period.id },
                data: {
                  status: 'ACTIVE',
                  settledAt: period.settledAt ?? currentInvoice.paidAt ?? now,
                  activatedAt: now,
                },
              })

              if (period.periodEnd > subscription.currentPeriodEnd) {
                await tx.memberSubscription.update({
                  where: { id: subscription.id },
                  data: {
                    currentPeriodStart: period.periodStart,
                    currentPeriodEnd: period.periodEnd,
                    status: 'ACTIVE',
                    failedPaymentCount: 0,
                    version: { increment: 1 },
                  },
                })
              }

              reports.push({
                type: 'SETTLED_PERIOD_NOT_ACTIVATED',
                subscriptionId: subscription.id,
                periodId: period.id,
                invoiceId: currentInvoice.id,
                details: `Period ${period.id} boundary passed and was paid; activated period`,
                repaired: true,
                repairAction: 'ACTIVATED_PERIOD',
              })
            }
          }
        }

        // 3. Check for canceled subscription with unpaid future invoice
        if (
          (subscription.cancelAtPeriodEnd || subscription.status === 'CANCELED') &&
          period.periodStart >= subscription.currentPeriodEnd &&
          currentInvoice &&
          currentInvoice.status === 'PENDING'
        ) {
          await tx.invoice.update({
            where: { id: currentInvoice.id },
            data: {
              status: 'CANCELLED',
              description: `${currentInvoice.description} (Voided by reconciliation: subscription canceled)`,
            },
          })
          await tx.memberSubscriptionPeriod.update({
            where: { id: period.id },
            data: { status: 'CANCELED' },
          })
          reports.push({
            type: 'CANCELED_SUB_WITH_UNPAID_FUTURE_INVOICE',
            subscriptionId: subscription.id,
            periodId: period.id,
            invoiceId: currentInvoice.id,
            details: `Subscription was canceled but had unpaid future invoice ${currentInvoice.id}; voided obligation`,
            repaired: true,
            repairAction: 'VOIDED_UNPAID_FUTURE_INVOICE',
          })
        }

        // 4. Check for plan change unpaid invoice mismatch
        if (
          subscription.pendingOfferingId &&
          period.periodStart >= subscription.currentPeriodEnd &&
          currentInvoice &&
          currentInvoice.status === 'PENDING' &&
          currentInvoice.pricingSourceId !== subscription.pendingPriceId &&
          currentInvoice.pricingSourceId !== subscription.pendingOfferingId
        ) {
          const targetOffering = await tx.offering.findUnique({
            where: { id: subscription.pendingOfferingId },
            include: { prices: { where: { status: 'ACTIVE' } } },
          })

          if (targetOffering) {
            const targetPrice = subscription.pendingPriceId
              ? targetOffering.prices.find((p) => p.id === subscription.pendingPriceId)
              : targetOffering.prices[0]
            const newAmount = targetPrice?.amount ?? 0
            const newCurrency = targetPrice?.currency ?? 'VND'

            // Void old invoice
            await tx.invoice.update({
              where: { id: currentInvoice.id },
              data: {
                status: 'CANCELLED',
                description: `${currentInvoice.description} (Superseded by reconciliation: plan change)`,
              },
            })

            // Generate new canonical invoice for target offering
            const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
            let newPaymentCode = 'STV'
            for (let i = 0; i < 10; i++) {
              newPaymentCode += chars.charAt(Math.floor(Math.random() * chars.length))
            }

            const newInvoice = await tx.invoice.create({
              data: {
                organizationId,
                customerProfileId: subscription.customerProfileId,
                sourceType: 'MEMBER_SUBSCRIPTION',
                sourceId: subscription.id,
                sourceKey: `member-subscription-period:${subscription.id}:${period.periodStart.toISOString()}:${period.periodEnd.toISOString()}:v2`,
                amount: newAmount,
                currency: newCurrency,
                description: `Subscription Renewal [${targetOffering.name}]`,
                pricingSourceType: 'OFFERING_PRICE',
                pricingSourceId: targetPrice?.id ?? targetOffering.id,
                status: 'PENDING',
                paymentCode: newPaymentCode,
                dueAt: period.periodStart,
                lines: {
                  create: [
                    {
                      description: `Subscription Renewal [${targetOffering.name}] (${period.periodStart.toISOString().slice(0, 10)} - ${period.periodEnd.toISOString().slice(0, 10)})`,
                      quantity: 1,
                      unitAmount: newAmount,
                      currency: newCurrency,
                      discount: 0,
                      tax: 0,
                      lineTotal: newAmount,
                      pricingSourceType: 'OFFERING_PRICE',
                      pricingSourceId: targetPrice?.id ?? targetOffering.id,
                    },
                  ],
                },
              },
            })

            await tx.memberSubscriptionPeriod.update({
              where: { id: period.id },
              data: { invoiceId: newInvoice.id },
            })

            reports.push({
              type: 'PLAN_CHANGE_UNPAID_INVOICE_MISMATCH',
              subscriptionId: subscription.id,
              periodId: period.id,
              invoiceId: currentInvoice.id,
              details: `Unpaid invoice was for old plan; superseded with new invoice ${newInvoice.id} for ${targetOffering.name}`,
              repaired: true,
              repairAction: 'SUPERSEDED_WITH_TARGET_OFFERING_INVOICE',
            })
          }
        }

        // 5. Check for missing renewal credits on paid credit-based period (only if effective!)
        if (
          !isFuture &&
          currentInvoice &&
          currentInvoice.status === 'PAID' &&
          subscription.entitlementType === 'CREDIT_BASED'
        ) {
          const creditGrantKey = `cle:sub_period:${subscription.id}:${period.periodStart.toISOString()}:${period.periodEnd.toISOString()}`
          const existingCle = await tx.creditLedgerEntry.findUnique({
            where: { idempotencyKey: creditGrantKey },
          })

          if (!existingCle) {
            const activeEntitlement = subscription.entitlements.find(
              (e) => e.status === 'ACTIVE' || e.status === 'PENDING',
            )

            if (activeEntitlement) {
              const credits =
                subscription.creditsPerPeriod ?? activeEntitlement.initialCredits ?? null
              if (credits && credits > 0) {
                const updatedEnt = await tx.entitlement.update({
                  where: { id: activeEntitlement.id },
                  data: {
                    remainingCredits: { increment: credits },
                    status: 'ACTIVE',
                    version: { increment: 1 },
                  },
                })

                await tx.creditLedgerEntry.create({
                  data: {
                    organizationId,
                    customerId: subscription.customerProfileId,
                    entitlementId: activeEntitlement.id,
                    type: 'CREDIT_GRANTED',
                    amount: credits,
                    balanceAfter: updatedEnt.remainingCredits ?? credits,
                    sourceType: 'SUBSCRIPTION_SETTLEMENT',
                    sourceId: currentInvoice.id,
                    idempotencyKey: creditGrantKey,
                  },
                })

                reports.push({
                  type: 'MISSING_RENEWAL_CREDITS',
                  subscriptionId: subscription.id,
                  periodId: period.id,
                  invoiceId: currentInvoice.id,
                  details: `Missing credit grant for period ${period.id}; granted ${credits} credits`,
                  repaired: true,
                  repairAction: 'GRANTED_MISSING_CREDITS',
                })
              }
            }
          }
        }
      }

      // 4. Check for subscription status drift (PAST_DUE when latest invoice is PAID)
      const latestPeriod = subscription.periods[0]
      if (
        subscription.status === 'PAST_DUE' &&
        latestPeriod?.invoice &&
        latestPeriod.invoice.status === 'PAID'
      ) {
        await tx.memberSubscription.update({
          where: { id: subscription.id },
          data: {
            status: 'ACTIVE',
            failedPaymentCount: 0,
            version: { increment: 1 },
          },
        })

        reports.push({
          type: 'SUBSCRIPTION_STATUS_DRIFT',
          subscriptionId: subscription.id,
          details: `Subscription was PAST_DUE but latest invoice ${latestPeriod.invoice.id} was PAID; recovered to ACTIVE`,
          repaired: true,
          repairAction: 'RECOVERED_TO_ACTIVE',
        })
      }

      // 5. Check for unpaid obligation stacking & multiple actionable future invoices (R4B-1)
      const pendingInvoices = await tx.invoice.findMany({
        where: {
          organizationId,
          sourceType: 'MEMBER_SUBSCRIPTION',
          sourceId: subscription.id,
          status: 'PENDING',
        },
        orderBy: { dueAt: 'asc' },
      })

      if (pendingInvoices.length > 1) {
        const canonicalInvoice = pendingInvoices[0]
        const stackedInvoices = pendingInvoices.slice(1)
        if (canonicalInvoice) {
          for (const stacked of stackedInvoices) {
            await tx.invoice.update({
              where: { id: stacked.id },
              data: {
                status: 'CANCELLED',
                description: `${stacked.description} (Voided by reconciliation: stacked unpaid obligation)`,
              },
            })
            await tx.memberSubscriptionPeriod.updateMany({
              where: { invoiceId: stacked.id },
              data: { status: 'CANCELED' },
            })
          }

          reports.push({
            type: 'UNPAID_OBLIGATION_STACKING',
            subscriptionId: subscription.id,
            invoiceId: canonicalInvoice.id,
            details: `Detected ${pendingInvoices.length} stacked unpaid renewal invoices. Preserved earliest canonical invoice ${canonicalInvoice.id} and voided ${stackedInvoices.length} stacked invoices.`,
            repaired: true,
            repairAction: 'VOIDED_STACKED_UNPAID_INVOICES',
          })

          reports.push({
            type: 'MULTIPLE_ACTIONABLE_FUTURE_INVOICES',
            subscriptionId: subscription.id,
            invoiceId: canonicalInvoice.id,
            details: `Multiple actionable future invoices were present; collapsed to single canonical obligation.`,
            repaired: true,
            repairAction: 'COLLAPSED_TO_CANONICAL',
          })
        }
      }

      // 6. Check for paid future period canceled too early (R4B-1)
      const paidFuturePeriods = subscription.periods.filter(
        (p) => (p.status === 'SETTLED' || p.status === 'PAID') && p.periodEnd > now,
      )
      if (subscription.status === 'CANCELED' && paidFuturePeriods.length > 0 && paidFuturePeriods[0]) {
        const earliestFuturePeriod = paidFuturePeriods[0]
        reports.push({
          type: 'PAID_FUTURE_PERIOD_CANCELED_PREMATURELY',
          subscriptionId: subscription.id,
          details: `Subscription was marked CANCELED prematurely while paid future period ${earliestFuturePeriod.id} (ends ${earliestFuturePeriod.periodEnd.toISOString()}) is still unexpired. Requires manual review.`,
          repaired: false,
          repairAction: 'MANUAL_REVIEW',
        })
      }

      // 7. Check for settled-period plan mismatch (R4B-1)
      for (const period of subscription.periods) {
        if (
          (period.status === 'SETTLED' || period.status === 'PAID') &&
          subscription.pendingOfferingId &&
          period.invoice?.pricingSourceId === subscription.pendingOfferingId &&
          period.periodStart < (subscription.pendingEffectiveAt ?? now)
        ) {
          reports.push({
            type: 'SETTLED_PERIOD_PLAN_MISMATCH',
            subscriptionId: subscription.id,
            periodId: period.id,
            details: `Settled period ${period.id} has invoice for pending plan ${subscription.pendingOfferingId} before effective boundary. Requires manual review.`,
            repaired: false,
            repairAction: 'MANUAL_REVIEW',
          })
        }
      }

      const repairedCount = reports.filter((r) => r.repaired).length

      return {
        subscriptionId,
        discrepanciesFound: reports.length,
        discrepanciesRepaired: repairedCount,
        reports,
      }
    })
  }

  /**
   * Reconciles all subscriptions for an organization.
   */
  async reconcileOrganization(
    organizationId: string,
    limit: number = 50,
  ): Promise<SubscriptionReconciliationResult[]> {
    const subscriptions = await this.db.memberSubscription.findMany({
      where: {
        organizationId,
        billingExecutionMode: 'MANUAL',
        collectionMode: { in: ['BANK_TRANSFER', 'MANUAL_INVOICE'] },
      },
      select: { id: true },
      take: limit,
    })

    const results: SubscriptionReconciliationResult[] = []
    for (const sub of subscriptions) {
      const res = await this.reconcileSubscription(organizationId, sub.id)
      if (res.discrepanciesFound > 0) {
        results.push(res)
      }
    }
    return results
  }
}
