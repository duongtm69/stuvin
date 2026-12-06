import crypto from 'node:crypto'
import { withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import {
  type TenantContext,
  type CreateGiftCardInput,
  type ListGiftCardsFilter,
  type RedeemGiftCardInput,
  type RefundGiftCardInput,
  PosNotFoundError,
  PosDomainError,
  GiftCardInsufficientBalanceError,
} from './types.ts'
import { PosPolicies } from './policies.ts'

export class GiftCardService {
  constructor(private readonly db: TenantPrismaClient) {}

  private generateCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    let part1 = ''
    let part2 = ''
    let part3 = ''
    for (let i = 0; i < 4; i++) {
      part1 += chars.charAt(crypto.randomInt(0, chars.length))
      part2 += chars.charAt(crypto.randomInt(0, chars.length))
      part3 += chars.charAt(crypto.randomInt(0, chars.length))
    }
    return `GC-${part1}-${part2}-${part3}`
  }

  async createGiftCard(ctx: TenantContext, input: CreateGiftCardInput) {
    PosPolicies.assertCanManageGiftCards(ctx)

    if (input.initialBalance <= 0) {
      throw new PosDomainError('Initial balance must be greater than 0', 'INVALID_INITIAL_BALANCE', 400)
    }

    const code = input.code ? input.code.trim().toUpperCase() : this.generateCode()
    const codeHash = crypto.createHash('sha256').update(code).digest('hex')

    return await this.db.$transaction(async (tx) => {
      await (tx as unknown as { $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<unknown> }).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)

      // Check code uniqueness
      const existing = await tx.giftCard.findUnique({
        where: {
          organizationId_code: {
            organizationId: ctx.organizationId,
            code,
          },
        },
      })
      if (existing) {
        throw new PosDomainError(`Gift card code "${code}" already exists`, 'DUPLICATE_CODE', 409)
      }

      // Check idempotency if key provided
      if (input.idempotencyKey) {
        const existingEntry = await tx.giftCardLedgerEntry.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: { giftCard: true },
        })
        if (existingEntry) {
          return existingEntry.giftCard
        }
      }

      const giftCard = await tx.giftCard.create({
        data: {
          organizationId: ctx.organizationId,
          code,
          codeHash,
          initialBalance: input.initialBalance,
          currentBalance: input.initialBalance,
          currency: input.currency ?? 'VND',
          status: 'ACTIVE',
          recipientName: input.recipientName?.trim() ?? null,
          recipientEmail: input.recipientEmail?.trim() ?? null,
          purchaserCustomerId: input.purchaserCustomerId ?? null,
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          activatedAt: new Date(),
          version: 1,
        },
      })

      await tx.giftCardLedgerEntry.create({
        data: {
          organizationId: ctx.organizationId,
          giftCardId: giftCard.id,
          movementType: 'ACTIVATION',
          amountChange: input.initialBalance,
          balanceAfter: input.initialBalance,
          referenceType: 'ISSUANCE',
          referenceId: giftCard.id,
          notes: input.notes ?? 'Initial gift card activation',
          idempotencyKey: input.idempotencyKey ?? null,
          performedBy: ctx.userId,
        },
      })

      return giftCard
    })
  }

  async getGiftCard(ctx: TenantContext, id: string) {
    PosPolicies.assertCanManageGiftCards(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      const card = await tx.giftCard.findFirst({
        where: { id, organizationId: ctx.organizationId, deletedAt: null },
        include: {
          ledgerEntries: {
            orderBy: { createdAt: 'desc' },
            take: 50,
          },
        },
      })
      if (!card) {
        throw new PosNotFoundError('GiftCard', id)
      }
      return card
    })
  }

  async getGiftCardByCode(ctx: TenantContext, code: string) {
    PosPolicies.assertCanReadPos(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      const card = await tx.giftCard.findUnique({
        where: {
          organizationId_code: {
            organizationId: ctx.organizationId,
            code: code.trim().toUpperCase(),
          },
        },
      })
      if (!card || card.deletedAt) {
        throw new PosNotFoundError('GiftCard', code)
      }
      return card
    })
  }

  async listGiftCards(ctx: TenantContext, filter: ListGiftCardsFilter = {}) {
    PosPolicies.assertCanManageGiftCards(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      const where: Record<string, unknown> = {
        organizationId: ctx.organizationId,
        deletedAt: null,
      }

      if (filter.status) {
        where.status = filter.status
      }

      if (filter.purchaserCustomerId) {
        where.purchaserCustomerId = filter.purchaserCustomerId
      }

      if (filter.search) {
        where.OR = [
          { code: { contains: filter.search, mode: 'insensitive' } },
          { recipientName: { contains: filter.search, mode: 'insensitive' } },
          { recipientEmail: { contains: filter.search, mode: 'insensitive' } },
        ]
      }

      return await tx.giftCard.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: filter.limit ?? 50,
        skip: filter.offset ?? 0,
      })
    })
  }

  async redeemGiftCard(ctx: TenantContext, input: RedeemGiftCardInput) {
    PosPolicies.assertCanManageGiftCards(ctx)

    if (input.amount <= 0) {
      throw new PosDomainError('Redemption amount must be greater than 0', 'INVALID_AMOUNT', 400)
    }

    return await this.db.$transaction(async (tx) => {
      await (tx as unknown as { $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<unknown> }).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)
      let card = input.giftCardId
        ? await tx.giftCard.findFirst({ where: { id: input.giftCardId, organizationId: ctx.organizationId, deletedAt: null } })
        : await tx.giftCard.findUnique({
            where: {
              organizationId_code: {
                organizationId: ctx.organizationId,
                code: input.code!.trim().toUpperCase(),
              },
            },
          })

      if (!card || card.deletedAt) {
        throw new PosNotFoundError('GiftCard', input.giftCardId || input.code || '')
      }

      // Lock gift card row via advisory lock
      const lockKey = `org:${ctx.organizationId}:giftcard:${card.id}`
      if ('$executeRaw' in tx && typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
      }

      // Re-read card inside lock
      card = await tx.giftCard.findUniqueOrThrow({ where: { id: card.id } })

      if (card.status !== 'ACTIVE') {
        throw new PosDomainError(`Gift card "${card.code}" is not active (status: ${card.status})`, 'GIFT_CARD_INACTIVE', 400)
      }

      if (card.expiresAt && card.expiresAt < new Date()) {
        await tx.giftCard.update({
          where: { id: card.id },
          data: { status: 'EXPIRED' },
        })
        throw new PosDomainError(`Gift card "${card.code}" has expired on ${card.expiresAt.toISOString()}`, 'GIFT_CARD_EXPIRED', 400)
      }

      const currentBalance = Number(card.currentBalance)
      if (currentBalance < input.amount) {
        throw new GiftCardInsufficientBalanceError(card.code, input.amount, currentBalance)
      }

      // Check idempotency if key provided
      if (input.idempotencyKey) {
        const existingEntry = await tx.giftCardLedgerEntry.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        })
        if (existingEntry) {
          return { card, entry: existingEntry }
        }
      }

      const newBalance = currentBalance - input.amount
      const newStatus = newBalance === 0 ? 'REDEEMED' : 'ACTIVE'

      const entry = await tx.giftCardLedgerEntry.create({
        data: {
          organizationId: ctx.organizationId,
          giftCardId: card.id,
          movementType: 'REDEMPTION',
          amountChange: -input.amount,
          balanceAfter: newBalance,
          referenceType: input.referenceType ?? 'POS_ORDER',
          referenceId: input.referenceId ?? null,
          notes: input.notes ?? null,
          idempotencyKey: input.idempotencyKey ?? null,
          performedBy: ctx.userId,
        },
      })

      const updatedCard = await tx.giftCard.update({
        where: { id: card.id },
        data: {
          currentBalance: newBalance,
          status: newStatus,
          version: { increment: 1 },
        },
      })

      return { card: updatedCard, entry }
    })
  }

  async refundGiftCard(ctx: TenantContext, input: RefundGiftCardInput) {
    PosPolicies.assertCanManageGiftCards(ctx)

    if (input.amount <= 0) {
      throw new PosDomainError('Refund amount must be greater than 0', 'INVALID_AMOUNT', 400)
    }

    return await this.db.$transaction(async (tx) => {
      await (tx as unknown as { $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<unknown> }).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)
      const lockKey = `org:${ctx.organizationId}:giftcard:${input.giftCardId}`
      if ('$executeRaw' in tx && typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
      }

      const card = await tx.giftCard.findFirst({
        where: { id: input.giftCardId, organizationId: ctx.organizationId, deletedAt: null },
      })
      if (!card) {
        throw new PosNotFoundError('GiftCard', input.giftCardId)
      }

      const currentBalance = Number(card.currentBalance)
      const newBalance = currentBalance + input.amount

      if (input.idempotencyKey) {
        const existingEntry = await tx.giftCardLedgerEntry.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        })
        if (existingEntry) {
          return { card, entry: existingEntry }
        }
      }

      const entry = await tx.giftCardLedgerEntry.create({
        data: {
          organizationId: ctx.organizationId,
          giftCardId: card.id,
          movementType: 'REFUND',
          amountChange: input.amount,
          balanceAfter: newBalance,
          referenceType: input.referenceType ?? 'POS_REFUND',
          referenceId: input.referenceId ?? null,
          notes: input.notes ?? null,
          idempotencyKey: input.idempotencyKey ?? null,
          performedBy: ctx.userId,
        },
      })

      const updatedCard = await tx.giftCard.update({
        where: { id: card.id },
        data: {
          currentBalance: newBalance,
          status: 'ACTIVE',
          version: { increment: 1 },
        },
      })

      return { card: updatedCard, entry }
    })
  }
}
