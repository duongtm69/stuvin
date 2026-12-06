import { prisma, PlanTier } from '@stuvin/db'
import { Money } from './money.ts'

export interface CreateInvoiceLineSnapshotInput {
  invoiceId: string
  description: string
  quantity: number
  unitAmount: Money
  discount?: Money
  tax?: Money
  pricingSourceType?: string
  pricingSourceId?: string
}

export interface CreatePlatformInvoiceLineSnapshotInput {
  platformInvoiceId: string
  description: string
  quantity: number
  unitAmount: Money
  discount?: Money
  tax?: Money
  catalogVersion?: string
  planTier?: PlanTier
  addonKey?: string
}

export class InvoiceSnapshotService {
  constructor(private readonly db: typeof prisma = prisma) {}

  /**
   * Captures an immutable line item snapshot on a Member Invoice (Domain A).
   */
  async createMemberInvoiceLine(input: CreateInvoiceLineSnapshotInput) {
    const currency = input.unitAmount.currency
    const discount = input.discount ?? Money.zero(currency)
    const tax = input.tax ?? Money.zero(currency)

    // Calculate line total = (unitAmount * quantity) - discount + tax
    const gross = input.unitAmount.multiply(input.quantity)
    const lineTotal = gross.subtract(discount).add(tax)

    const line = await this.db.invoiceLine.create({
      data: {
        invoiceId: input.invoiceId,
        description: input.description,
        quantity: input.quantity,
        unitAmount: input.unitAmount.amount,
        currency,
        discount: discount.amount,
        tax: tax.amount,
        lineTotal: lineTotal.amount,
        ...(input.pricingSourceType ? { pricingSourceType: input.pricingSourceType } : {}),
        ...(input.pricingSourceId ? { pricingSourceId: input.pricingSourceId } : {}),
      },
    })

    return line
  }

  /**
   * Captures an immutable line item snapshot on a Platform Invoice (Domain B).
   */
  async createPlatformInvoiceLine(input: CreatePlatformInvoiceLineSnapshotInput) {
    const currency = input.unitAmount.currency
    const discount = input.discount ?? Money.zero(currency)
    const tax = input.tax ?? Money.zero(currency)

    const gross = input.unitAmount.multiply(input.quantity)
    const lineTotal = gross.subtract(discount).add(tax)

    const line = await this.db.platformInvoiceLine.create({
      data: {
        platformInvoiceId: input.platformInvoiceId,
        description: input.description,
        quantity: input.quantity,
        unitAmount: input.unitAmount.amount,
        currency,
        discount: discount.amount,
        tax: tax.amount,
        lineTotal: lineTotal.amount,
        catalogVersion: input.catalogVersion ?? 'v1.0',
        ...(input.planTier ? { planTier: input.planTier } : {}),
        ...(input.addonKey ? { addonKey: input.addonKey } : {}),
      },
    })

    return line
  }

  /**
   * Retrieves lines for an invoice, proving historical immutability.
   */
  async getPlatformInvoiceLines(platformInvoiceId: string) {
    return await this.db.platformInvoiceLine.findMany({
      where: { platformInvoiceId },
      orderBy: { createdAt: 'asc' },
    })
  }
}
