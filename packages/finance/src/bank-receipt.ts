import { createHash } from 'node:crypto'
import type { Prisma, PaymentTransaction } from '@stuvin/db'

/** Created only after authenticating a SePay delivery against the resolved receiving account. */
export interface AuthenticatedBankProof {
  providerAccountId: string
  accountVersion: Date
  bodyHash: string
}
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export async function assertBankTenantRole(tx: Prisma.TransactionClient, organizationId: string) {
  const [identity] = await tx.$queryRaw<Array<{ role: string; organizationId: string | null; safe: boolean }>>`SELECT current_user AS role,
    NULLIF(current_setting('app.current_organization_id',true),'') AS "organizationId",NOT rolsuper AND NOT rolbypassrls AS safe FROM pg_roles WHERE rolname=current_user`
  if (identity?.role !== 'stuvin_app' || !identity.safe || identity.organizationId !== organizationId) throw new Error('BANK_INGRESS_TENANT_ROLE_REQUIRED')
}
export async function recordAuthenticatedBankReceipt(tx: Prisma.TransactionClient, fact: PaymentTransaction, proof: AuthenticatedBankProof) {
  await assertBankTenantRole(tx, fact.organizationId)
  if (fact.provider !== 'SEPAY' || fact.currency !== 'VND' || !fact.amount.isFinite() || !fact.amount.gt(0) || fact.amount.decimalPlaces() !== 0
    || !proof.providerAccountId || !Number.isFinite(proof.accountVersion.getTime()) || !/^[a-f0-9]{64}$/.test(proof.bodyHash))
    throw new Error('Invalid authenticated bank receipt proof')
  const proofHash = digest([fact.organizationId, proof.providerAccountId, proof.accountVersion.toISOString(), fact.id,
    fact.provider, fact.externalTransactionId, fact.amount.toFixed(4), fact.currency, fact.receivedAt.toISOString(), proof.bodyHash])
  const receipt = await tx.bankReceipt.create({ data: { organizationId: fact.organizationId, transactionId: fact.id,
    providerAccountId: proof.providerAccountId, accountVersion: proof.accountVersion, provider: fact.provider,
    externalTransactionId: fact.externalTransactionId, amount: fact.amount, currency: fact.currency, receivedAt: fact.receivedAt,
    bodyHash: proof.bodyHash, proofHash } })
  await tx.auditLogBusiness.create({ data: { organizationId: fact.organizationId, actorId: `system:sepay:${proof.providerAccountId}`,
    entity: 'BankReceipt', entityId: receipt.id, action: 'BANK_RECEIPT_AUTHENTICATED', metadata: {
      transactionId: fact.id, providerAccountId: proof.providerAccountId, externalTransactionId: fact.externalTransactionId,
      amount: fact.amount.toFixed(4), currency: fact.currency, receivedAt: fact.receivedAt.toISOString(), bodyHash: proof.bodyHash, proofHash,
    } } })
  await tx.outboxEvent.create({ data: { organizationId: fact.organizationId, eventType: 'billing.bank_receipt_recorded', aggregateType: 'BANK_RECEIPT', aggregateId: receipt.id,
    idempotencyKey: `bank-receipt:${fact.provider}:${fact.externalTransactionId}`, payload: { bankReceiptId: receipt.id,
      transactionId: fact.id, amount: fact.amount.toFixed(4), currency: fact.currency, provider: fact.provider, proofHash } } })
  return receipt
}
