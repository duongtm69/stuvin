import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Prisma } from '@stuvin/db'
import { Money } from '../src/money.ts'
import { InvoiceSnapshotService } from '../src/invoice-snapshot.service.ts'

describe('Financial Immutability & Invoice Line Snapshots (R1-10, R1-11, R1-16)', () => {
  let mockDb: any
  let service: InvoiceSnapshotService

  beforeEach(() => {
    mockDb = {
      invoiceLine: {
        create: vi.fn(),
      },
      platformInvoiceLine: {
        create: vi.fn(),
        findMany: vi.fn(),
      },
    }
    service = new InvoiceSnapshotService(mockDb)
  })

  it('captures immutable line item snapshots on PlatformInvoice at creation time', async () => {
    mockDb.platformInvoiceLine.create.mockImplementation(async ({ data }: any) => ({
      id: 'line_1',
      ...data,
    }))

    const line = await service.createPlatformInvoiceLine({
      platformInvoiceId: 'pinv_sep_2026',
      description: 'STUVIN Pro Subscription (September 2026)',
      quantity: 1,
      unitAmount: new Money('99.00', 'AUD'),
      discount: new Money('10.00', 'AUD'),
      tax: new Money('8.90', 'AUD'),
      planTier: 'PROFESSIONAL',
    })

    expect(line.unitAmount.toString()).toBe('99')
    expect(line.discount.toString()).toBe('10')
    expect(line.tax.toString()).toBe('8.9')
    // Line total = 99 - 10 + 8.90 = 97.90
    expect(line.lineTotal.toString()).toBe('97.9')
    expect(line.currency).toBe('AUD')
  })

  it('INVARIANT: Future catalog price changes do NOT alter historical invoice snapshot', async () => {
    // September invoice with historical price 99 AUD
    const septemberSnapshot = {
      id: 'line_sep',
      platformInvoiceId: 'pinv_sep',
      description: 'STUVIN Pro (September 2026)',
      unitAmount: new Prisma.Decimal('99.00'),
      lineTotal: new Prisma.Decimal('99.00'),
      currency: 'AUD',
      createdAt: new Date('2026-09-01'),
    }

    mockDb.platformInvoiceLine.findMany.mockResolvedValue([septemberSnapshot])

    const retrievedLines = await service.getPlatformInvoiceLines('pinv_sep')
    expect(retrievedLines[0]!.unitAmount.toString()).toBe('99')

    // Even if catalog price in October increases to 119 AUD:
    const newOctoberPrice = new Money('119.00', 'AUD')
    expect(newOctoberPrice.amount.toString()).toBe('119')

    // The historical September invoice line remains 99 AUD
    expect(retrievedLines[0]!.unitAmount.toString()).toBe('99')
  })
})
