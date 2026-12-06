import { describe, it, expect, beforeEach, vi } from 'vitest'
import { GiftCardService } from '../src/gift-card.service.ts'
import type { TenantContext } from '../src/types.ts'

const ctx: TenantContext = {
  organizationId: 'org_test_1',
  userId: 'usr_test_1',
  permissions: ['gift_card.manage'],
}

describe('GiftCardService Unit Tests', () => {
  let db: any
  let service: GiftCardService

  beforeEach(() => {
    db = {
      giftCard: {
        findUnique: vi.fn(),
        findUniqueOrThrow: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      giftCardLedgerEntry: {
        create: vi.fn(),
        findUnique: vi.fn(),
      },
      $transaction: vi.fn((cb) => cb(db)),
    }
    service = new GiftCardService(db)
  })

  it('creates gift card with activation ledger entry', async () => {
    db.giftCard.findUnique.mockResolvedValue(null)
    db.giftCard.create.mockResolvedValue({
      id: 'gc_1',
      organizationId: 'org_test_1',
      code: 'GC-ABCD-1234-EFGH',
      initialBalance: 500000,
      currentBalance: 500000,
      status: 'ACTIVE',
      version: 1,
    })

    const card = await service.createGiftCard(ctx, {
      initialBalance: 500000,
      code: 'GC-ABCD-1234-EFGH',
    })

    expect(card.id).toBe('gc_1')
    expect(db.giftCardLedgerEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          movementType: 'ACTIVATION',
          amountChange: 500000,
          balanceAfter: 500000,
        }),
      }),
    )
  })

  it('redeems gift card and marks REDEEMED if balance reaches zero', async () => {
    const cardData = {
      id: 'gc_1',
      organizationId: 'org_test_1',
      code: 'GC-ABCD-1234-EFGH',
      currentBalance: 200000,
      status: 'ACTIVE',
      version: 1,
      deletedAt: null,
    }
    db.giftCard.findUnique.mockResolvedValue(cardData)
    db.giftCard.findUniqueOrThrow.mockResolvedValue(cardData)
    db.giftCard.update.mockResolvedValue({ ...cardData, currentBalance: 0, status: 'REDEEMED' })
    db.giftCardLedgerEntry.create.mockResolvedValue({ id: 'ent_1' })

    const res = await service.redeemGiftCard(ctx, {
      code: 'GC-ABCD-1234-EFGH',
      amount: 200000,
    })

    expect(res.card.status).toBe('REDEEMED')
    expect(res.card.currentBalance).toBe(0)
  })

  it('throws GiftCardInsufficientBalanceError when redemption exceeds balance', async () => {
    const cardData = {
      id: 'gc_1',
      organizationId: 'org_test_1',
      code: 'GC-ABCD-1234-EFGH',
      currentBalance: 100000,
      status: 'ACTIVE',
      version: 1,
      deletedAt: null,
    }
    db.giftCard.findUnique.mockResolvedValue(cardData)
    db.giftCard.findUniqueOrThrow.mockResolvedValue(cardData)

    await expect(
      service.redeemGiftCard(ctx, {
        code: 'GC-ABCD-1234-EFGH',
        amount: 150000,
      }),
    ).rejects.toThrow(/Insufficient gift card balance/)
  })
})
