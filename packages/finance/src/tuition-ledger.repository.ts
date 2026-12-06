import type { TenantPrismaClient, TuitionLedgerEntryType } from '@stuvin/db'
import { Prisma } from '@stuvin/db'

type TxClient = Omit<TenantPrismaClient, '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'>

export interface AppendTuitionLedgerEntryInput {
  organizationId: string
  customerId?: string | null
  customerProfileId?: string | null
  studentId?: string | null
  invoiceId?: string | null
  installmentId?: string | null
  paymentId?: string | null
  type: TuitionLedgerEntryType
  amount: number | Prisma.Decimal
  balanceAfter: number | Prisma.Decimal
  sourceType: string
  sourceId: string
  idempotencyKey: string
  payloadHash?: string | null
  reversalOfId?: string | null
  metadata?: Prisma.InputJsonValue
}

function canonicalJson(value: unknown): string {
  if (value === null || value === undefined || value === Prisma.JsonNull) return 'null'
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (typeof value === 'object') {
    return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

function reversalError(code: 'TUITION_REVERSAL_INVALID' | 'TUITION_REVERSAL_INTENT_CONFLICT') {
  return Object.assign(new Error(code), { code })
}

export class TuitionLedgerRepository {
  constructor(private readonly db: TxClient) {}

  async appendEntry(data: AppendTuitionLedgerEntryInput) {
    const resolvedProfileId = data.customerProfileId ?? data.studentId ?? null

    const entry = {
        organizationId: data.organizationId,
        customerId: data.customerId ?? null,
        customerProfileId: resolvedProfileId,
        invoiceId: data.invoiceId ?? null,
        installmentId: data.installmentId ?? null,
        paymentId: data.paymentId ?? null,
        type: data.type,
        amount: new Prisma.Decimal(data.amount.toString()),
        balanceAfter: new Prisma.Decimal(data.balanceAfter.toString()),
        sourceType: data.sourceType,
        sourceId: data.sourceId,
        idempotencyKey: data.idempotencyKey,
        payloadHash: data.payloadHash ?? null,
        reversalOfId: data.reversalOfId ?? null,
        metadata: data.metadata ?? Prisma.JsonNull,
    }

    if (data.type !== 'DEBIT_REFUND' && data.reversalOfId == null) {
      return this.db.tuitionLedgerEntry.create({ data: entry })
    }
    if (data.type !== 'DEBIT_REFUND' || !data.reversalOfId || data.sourceType !== 'REFUND'
      || !data.invoiceId || !data.paymentId || !data.sourceId
      || !entry.amount.isFinite() || !entry.amount.isPositive() || entry.amount.decimalPlaces() > 4
      || !entry.balanceAfter.isFinite() || entry.balanceAfter.decimalPlaces() > 4) {
      throw reversalError('TUITION_REVERSAL_INVALID')
    }

    const matchesIntent = (existing: NonNullable<Awaited<ReturnType<typeof this.findById>>>) =>
      existing.organizationId === entry.organizationId
      && existing.customerId === entry.customerId
      && existing.customerProfileId === entry.customerProfileId
      && existing.invoiceId === entry.invoiceId
      && existing.installmentId === entry.installmentId
      && existing.paymentId === entry.paymentId
      && existing.type === entry.type
      && existing.amount.equals(entry.amount)
      && existing.balanceAfter.equals(entry.balanceAfter)
      && existing.sourceType === entry.sourceType
      && existing.sourceId === entry.sourceId
      && existing.idempotencyKey === entry.idempotencyKey
      && existing.payloadHash === entry.payloadHash
      && existing.reversalOfId === entry.reversalOfId
      && canonicalJson(existing.metadata) === canonicalJson(entry.metadata)

    const existing = await this.findByIdempotencyKey(data.organizationId, data.idempotencyKey)
    if (existing) {
      if (!matchesIntent(existing)) throw reversalError('TUITION_REVERSAL_INTENT_CONFLICT')
      return existing
    }

    // The caller owns the transaction. Invoice locks precede capture and evidence
    // locks in the database guard; no provider calls happen inside this section.
    const original = await this.findById(data.organizationId, data.reversalOfId)
    const invoiceIds = [...new Set([data.invoiceId, original?.invoiceId].filter(
      (id): id is string => id != null,
    ))].sort()
    await this.db.$queryRaw(Prisma.sql`
      SELECT id FROM public.invoices
      WHERE "organizationId" = ${data.organizationId}
        AND id IN (${Prisma.join(invoiceIds)})
      ORDER BY id FOR UPDATE
    `)

    // ON CONFLICT keeps a concurrent retry from aborting its transaction. The
    // database trigger validates the exact existing intent before skipping it.
    await this.db.tuitionLedgerEntry.createMany({ data: [entry], skipDuplicates: true })
    const receipt = await this.findByIdempotencyKey(data.organizationId, data.idempotencyKey)
    if (!receipt || !matchesIntent(receipt)) throw reversalError('TUITION_REVERSAL_INTENT_CONFLICT')
    return receipt
  }

  async findById(organizationId: string, id: string) {
    return this.db.tuitionLedgerEntry.findFirst({
      where: { id, organizationId },
    })
  }

  async findByIdempotencyKey(organizationId: string, idempotencyKey: string) {
    return this.db.tuitionLedgerEntry.findFirst({
      where: { organizationId, idempotencyKey },
    })
  }

  async findByInvoice(organizationId: string, invoiceId: string) {
    return this.db.tuitionLedgerEntry.findMany({
      where: { organizationId, invoiceId },
      orderBy: { createdAt: 'asc' },
    })
  }

  async findByInstallment(organizationId: string, installmentId: string) {
    return this.db.tuitionLedgerEntry.findMany({
      where: { organizationId, installmentId },
      orderBy: { createdAt: 'asc' },
    })
  }

  async findByCustomerProfile(organizationId: string, customerProfileId: string) {
    return this.db.tuitionLedgerEntry.findMany({
      where: {
        organizationId,
        customerProfileId,
      },
      orderBy: { createdAt: 'desc' },
    })
  }

  async findByStudent(organizationId: string, studentId: string) {
    return this.findByCustomerProfile(organizationId, studentId)
  }

  async getLatestBalance(organizationId: string, profileOrStudentId: string): Promise<Prisma.Decimal> {
    const latest = await this.db.tuitionLedgerEntry.findFirst({
      where: {
        organizationId,
        customerProfileId: profileOrStudentId,
      },
      orderBy: { createdAt: 'desc' },
      select: { balanceAfter: true },
    })
    return latest?.balanceAfter ?? new Prisma.Decimal(0)
  }
}
