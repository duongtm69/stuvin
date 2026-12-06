import { vi } from 'vitest'
import { Prisma, type PaymentTransaction, type BankReceipt } from '@stuvin/db'
import type { PaymentTransactionRepository } from '../../src/finance.repository.ts'
type Input = Parameters<PaymentTransactionRepository['receiveAuthenticated']>[0]
type Accepted = { kind: 'accepted'; transaction: PaymentTransaction; receipt: BankReceipt; replayed: boolean }

/** Explicit unit boundary for verified persistence. Real authenticity/SQL/atomicity are tested on PostgreSQL. */
export function receiptRepositoryFixture(overrides: { create?: (data: Input) => Promise<unknown> } = {}) {
  const records = new Map<string, Accepted>(), pending = new Map<string, Promise<Accepted>>()
  const create = overrides.create ?? vi.fn(async (data: Input) => ({ id: 'declared-unit-receipt', ...data }))
  return {
    existsByProviderTxId: vi.fn(async (_provider: string, id: string) => records.has(id)),
    create,
    receiveAuthenticated: vi.fn(async (data: Input): Promise<Accepted> => {
      const stored = records.get(data.externalTransactionId)
      if (stored) return { ...stored, replayed: true }
      const inFlight = pending.get(data.externalTransactionId)
      if (inFlight) return { ...await inFlight, replayed: true }
      const operation = (async (): Promise<Accepted> => {
        await create(data)
        const transaction: PaymentTransaction = { id: 'declared-unit-raw-'+data.externalTransactionId, organizationId: data.organizationId,
          provider: data.provider, externalTransactionId: data.externalTransactionId, amount: new Prisma.Decimal(data.amount), currency: data.currency,
          receivedAt: data.receivedAt, createdAt: data.receivedAt, invoiceId: data.invoiceId ?? null, paymentCode: data.paymentCode ?? null,
          providerReferenceCode: data.providerReferenceCode ?? null, outcome: data.outcome, rawPayload: JSON.parse(JSON.stringify(data.rawPayload ?? null)) as Prisma.JsonValue }
        const receipt: BankReceipt = { id: 'declared-unit-bank-'+data.externalTransactionId, transactionId: transaction.id,
          organizationId: data.organizationId, provider: data.provider, externalTransactionId: data.externalTransactionId, amount: transaction.amount,
          currency: data.currency, receivedAt: data.receivedAt, recordedAt: data.receivedAt, providerAccountId: data.bankProof.providerAccountId,
          accountVersion: data.bankProof.accountVersion, bodyHash: data.bankProof.bodyHash, proofHash: 'a'.repeat(64) }
        const accepted: Accepted = { kind: 'accepted', transaction, receipt, replayed: false }
        records.set(data.externalTransactionId, accepted); return accepted
      })()
      pending.set(data.externalTransactionId, operation)
      try { return await operation } finally { pending.delete(data.externalTransactionId) }
    }),
  }
}
