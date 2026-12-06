import type { TenantPrismaClient, CreditLedgerEntryType } from '@stuvin/db'

type TxClient = Omit<TenantPrismaClient, '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'>

export class CreditLedgerRepository {
  constructor(private db: TxClient) {}

  async appendEntry(data: {
    organizationId: string
    customerId: string
    entitlementId: string
    type: CreditLedgerEntryType
    amount: number
    balanceAfter: number
    sourceType: string
    sourceId: string
    idempotencyKey: string
    payloadHash?: string | null
  }) {
    return this.db.creditLedgerEntry.create({
      data,
    })
  }

  async getEntriesByEntitlement(organizationId: string, entitlementId: string) {
    return this.db.creditLedgerEntry.findMany({
      where: { organizationId, entitlementId },
      orderBy: { createdAt: 'desc' },
    })
  }

  async checkIdempotency(idempotencyKeyPrefix: string, payloadHash?: string | null) {
    const entry = await this.db.creditLedgerEntry.findFirst({
      where: { idempotencyKey: { startsWith: `${idempotencyKeyPrefix}:` } },
    })

    if (entry) {
      if (payloadHash && entry.payloadHash && entry.payloadHash !== payloadHash) {
        throw new Error(`IDEMPOTENCY_CONFLICT: Idempotency key ${idempotencyKeyPrefix} already used with a different payload.`)
      }
    }
    return entry
  }
}
