import { createHash } from 'node:crypto'
import type { Prisma } from '@stuvin/db'
import { assertBankTenantRole, type AuthenticatedBankProof } from './bank-receipt.ts'

export type BankReviewReason = 'DELIVERY_CONFLICT' | 'LEGACY_PROOF_CONFLICT' | 'SETTLEMENT_CONFLICT'
export interface BankReviewInput {
  organizationId: string
  bankReceiptId?: string | null
  externalTransactionId: string
  amount: Prisma.Decimal
  currency: string
  receivedAt: Date
  proof: AuthenticatedBankProof
  reason: BankReviewReason
  providerDateKnown?: boolean
  details: { code: string; expectedFingerprint?: string; receivedFingerprint?: string }
}
export const bankDigest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

/** Review evidence, audit and notification command commit together; retries do not rewrite evidence. */
export async function recordBankReceiptReview(tx: Prisma.TransactionClient, input: BankReviewInput) {
  await assertBankTenantRole(tx, input.organizationId)
  const details = { ...input.details,receivedTimeSource: input.reason === 'SETTLEMENT_CONFLICT' ? 'CAPTURE' : input.providerDateKnown === false ? 'OBSERVATION' : 'PROVIDER' }
  const proofHash = bankDigest([input.organizationId, input.bankReceiptId ?? null, input.externalTransactionId,
    input.amount.toFixed(4), input.currency, input.reason === 'SETTLEMENT_CONFLICT' || input.providerDateKnown !== false ? input.receivedAt.toISOString() : null, input.proof.providerAccountId,
    input.proof.accountVersion.toISOString(), input.proof.bodyHash, input.reason, details])
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bank-review:${proofHash}`},0))`
  const existing = await tx.bankReceiptReview.findUnique({ where: { organizationId_proofHash: { organizationId: input.organizationId, proofHash } } })
  if (existing) return existing
  const review = await tx.bankReceiptReview.create({ data: { organizationId: input.organizationId,
    bankReceiptId: input.bankReceiptId ?? null, externalTransactionId: input.externalTransactionId, amount: input.amount,
    currency: input.currency, receivedAt: input.receivedAt, providerAccountId: input.proof.providerAccountId,
    accountVersion: input.proof.accountVersion, bodyHash: input.proof.bodyHash, proofHash, reason: input.reason, details } })
  await tx.auditLogBusiness.create({ data: { organizationId: input.organizationId, actorId: `system:sepay:${input.proof.providerAccountId}`,
    entity: 'BankReceiptReview', entityId: review.id, action: 'BANK_RECEIPT_REVIEW_RECORDED', metadata: {
      bankReceiptId: input.bankReceiptId ?? null, externalTransactionId: input.externalTransactionId, reason: input.reason,
      amount: input.amount.toFixed(4), currency: input.currency, proofHash, ...details,
    } } })
  await tx.outboxEvent.create({ data: { organizationId: input.organizationId, eventType: 'billing.bank_receipt_review_required',
    aggregateType: 'BANK_RECEIPT_REVIEW', aggregateId: review.id, idempotencyKey: `bank-review:${review.id}`,
    payload: { organizationId: input.organizationId, reviewId: review.id, proofHash } } })
  return review
}
