import { createHash, randomBytes } from 'node:crypto'
import { Prisma, prisma, type PrismaClient } from '@stuvin/db'
import { z } from 'zod'
import { Money, getCurrencyDecimals } from './money.ts'

export const manualInvoiceInputSchema = z.object({
  customerProfileId: z.string().min(1).max(200),
  amount: z.string().regex(/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  description: z.string().trim().min(1).max(500),
  dueAt: z.string().datetime({ offset: true }).optional(),
  quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
  commandKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
  confirmed: z.literal(true),
}).strict()
export type ManualInvoiceInput = z.infer<typeof manualInvoiceInputSchema>
export class ManualInvoiceError extends Error {
  constructor(readonly code: string, readonly status: number, message: string) { super(message) }
}
type Authority = (tx: Prisma.TransactionClient) => Promise<void>
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
function paymentCode() { return 'STV' + [...randomBytes(10)].map(byte => alphabet[byte % alphabet.length]).join('') }
function currencies() {
  const values = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('currency')
  if (!values?.length) throw new ManualInvoiceError('CURRENCY_CONFIGURATION_REQUIRED', 503, 'Chưa có danh mục tiền tệ hợp lệ.')
  return values.filter(value => /^[A-Z]{3}$/.test(value) && new Intl.NumberFormat('en', { style: 'currency', currency: value }).resolvedOptions().maximumFractionDigits === getCurrencyDecimals(value)).sort()
}
/** Staff-issued obligations stay MANUAL. Catalog, enrollment and provider-owned purchases use their own commercial authority. */
export class ManualInvoiceService {
  constructor(private readonly db: PrismaClient = prisma) {}
  private transaction<T>(org: string, authorize: Authority, run: (tx: Prisma.TransactionClient) => Promise<T>, quote = false) {
    return this.db.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${org}, true)`
      await authorize(tx)
      return run(tx)
    }, { maxWait: 10000, timeout: 20000, ...(quote ? { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead } : {}) })
  }
  private async studio(tx: Prisma.TransactionClient, org: string) {
    const studio = await tx.organization.findUnique({ where: { id: org }, select: { id: true, currency: true, timezone: true, updatedAt: true } })
    if (!studio || !currencies().includes(studio.currency)) throw new ManualInvoiceError('STUDIO_BILLING_CONFIGURATION_REQUIRED', 409, 'Cần kiểm tra tiền tệ của studio trước khi tạo hóa đơn.')
    try { new Intl.DateTimeFormat('en', { timeZone: studio.timezone }) }
    catch { throw new ManualInvoiceError('STUDIO_TIMEZONE_REQUIRED', 409, 'Cần thiết lập múi giờ hợp lệ cho studio.') }
    return studio
  }
  options(org: string, actor: string, search: string, authorize: Authority) {
    if (!org || !actor || search.length > 100) throw new ManualInvoiceError('INVALID_INVOICE_SEARCH', 400, 'Từ khóa tìm khách hàng không hợp lệ.')
    return this.transaction(org, authorize, async tx => {
      const [studio, customers] = await Promise.all([
        this.studio(tx, org),
        tx.customerProfile.findMany({ where: { organizationId: org, deletedAt: null, archivedAt: null, status: 'ACTIVE', ...(search.trim() ? {
          OR: [{ fullName: { contains: search.trim(), mode: 'insensitive' } }, { code: { contains: search.trim(), mode: 'insensitive' } }, { phone: { contains: search.trim() } }],
        } : {}) }, select: { id: true, fullName: true, code: true }, orderBy: [{ fullName: 'asc' }, { id: 'asc' }], take: 21 }),
      ])
      return { organizationId: org, actorId: actor, defaultCurrency: studio.currency, timezone: studio.timezone,
        currencies: currencies(), customers: customers.slice(0, 20), hasMore: customers.length > 20 }
    }, true)
  }
  private async proof(tx: Prisma.TransactionClient, org: string, actor: string, customerId: string, currency: string) {
    if (!currencies().includes(currency)) throw new ManualInvoiceError('INVALID_INVOICE_CURRENCY', 400, 'Tiền tệ không hợp lệ.')
    const [studio, customer] = await Promise.all([
      this.studio(tx, org),
      tx.customerProfile.findFirst({ where: { id: customerId, organizationId: org, deletedAt: null } }),
    ])
    if (!customer) throw new ManualInvoiceError('CUSTOMER_NOT_FOUND', 404, 'Không tìm thấy khách hàng trong studio.')
    if (customer.status !== 'ACTIVE' || customer.archivedAt) throw new ManualInvoiceError('CUSTOMER_NOT_BILLABLE', 409, 'Khách hàng hiện chưa thể nhận công nợ mới.')
    return { organizationId: org, actorId: actor, customerProfileId: customer.id, customerName: customer.fullName, currency, timezone: studio.timezone,
      quoteHash: hash([org, actor, studio, currency, customer.id, customer.fullName, customer.version, customer.updatedAt, customer.status, customer.archivedAt]) }
  }
  quote(org: string, actor: string, customerId: string, currency: string, authorize: Authority) {
    return this.transaction(org, authorize, tx => this.proof(tx, org, actor, customerId, currency), true)
  }
  async create(org: string, actor: string, raw: ManualInvoiceInput, authorize: Authority) {
    if (!org || !actor) throw new ManualInvoiceError('ISSUANCE_AUTHORITY_REQUIRED', 401, 'Thiếu phiên tạo hóa đơn.')
    const input = manualInvoiceInputSchema.parse(raw)
    let money: Money
    try { money = new Money(input.amount, input.currency) }
    catch { throw new ManualInvoiceError('INVALID_INVOICE_AMOUNT', 400, 'Số tiền vượt độ chính xác của tiền tệ.') }
    if (money.amount.lte(0) || !currencies().includes(money.currency)) throw new ManualInvoiceError('INVALID_INVOICE_AMOUNT', 400, 'Số tiền và tiền tệ không hợp lệ.')
    const dueAt = input.dueAt ? new Date(input.dueAt) : null
    const sourceKey = `manual-invoice:${hash([org, input.commandKey])}`
    const intentHash = hash([org, actor, input.customerProfileId, money.amount.toFixed(4), money.currency, input.description, dueAt?.toISOString() ?? null, input.quoteHash])
    for (let attempt = 0; attempt < 5; attempt++) {
      try { return await this.transaction(org, authorize, async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${sourceKey},0))`
        const existing = await tx.invoice.findFirst({ where: { organizationId: org, sourceKey } })
        if (existing) {
          const records = await tx.auditLogBusiness.findMany({ where: { organizationId: org, entity: 'Invoice', entityId: existing.id, action: 'MANUAL_INVOICE_CREATED' }, take: 2 })
          const record = records[0], metadata = record?.metadata
          if (records.length !== 1 || record?.actorId !== actor || !metadata || typeof metadata !== 'object' || Array.isArray(metadata) || metadata.intentHash !== intentHash)
            throw new ManualInvoiceError('INVOICE_COMMAND_CONFLICT', 409, 'Mã tạo hóa đơn đã được dùng với thông tin khác.')
          if (existing.sourceType !== 'MANUAL' || existing.sourceId !== sourceKey || existing.pricingSourceType !== 'MANUAL' || existing.pricingSourceId !== sourceKey
            || existing.customerProfileId !== input.customerProfileId || existing.currency !== input.currency)
            throw new ManualInvoiceError('INVOICE_RECONCILIATION_REQUIRED', 409, 'Hóa đơn đã thay đổi liên kết và cần được đối soát.')
          return { data: existing, replayed: true }
        }
        await tx.$queryRaw`SELECT id FROM organizations WHERE id=${org} FOR SHARE`
        await tx.$queryRaw`SELECT id FROM customer_profiles WHERE id=${input.customerProfileId} AND "organizationId"=${org} FOR SHARE`
        const quote = await this.proof(tx, org, actor, input.customerProfileId, input.currency)
        if (quote.quoteHash !== input.quoteHash) throw new ManualInvoiceError('INVOICE_QUOTE_CHANGED', 409, 'Thông tin khách hàng hoặc studio đã thay đổi. Vui lòng kiểm tra và xác nhận lại.')
        const invoice = await tx.invoice.create({ data: { organizationId: org, customerProfileId: input.customerProfileId,
          sourceType: 'MANUAL', sourceId: sourceKey, sourceKey, pricingSourceType: 'MANUAL', pricingSourceId: sourceKey,
          amount: money.amount, currency: money.currency, description: input.description, dueAt, paymentCode: paymentCode() } })
        await tx.auditLogBusiness.create({ data: { organizationId: org, actorId: actor, entity: 'Invoice', entityId: invoice.id, action: 'MANUAL_INVOICE_CREATED',
          metadata: { intentHash, commandIdentity: sourceKey, customerProfileId: input.customerProfileId, amount: money.amount.toFixed(4), currency: money.currency,
            quoteHash: input.quoteHash, description: input.description, dueAt: dueAt?.toISOString() ?? null } } })
        await tx.outboxEvent.create({ data: { organizationId: org, eventType: 'billing.manual_invoice_created', aggregateType: 'INVOICE', aggregateId: invoice.id,
          idempotencyKey: sourceKey, payload: { invoiceId: invoice.id, customerProfileId: input.customerProfileId, amount: money.amount.toFixed(4), currency: money.currency, actorId: actor } } })
        return { data: invoice, replayed: false }
      }) } catch (error) {
        // Retry a payment-code collision only after the entire failed transaction has rolled back.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && Array.isArray(error.meta?.target)
          && error.meta.target.includes('paymentCode') && attempt < 4) continue
        throw error
      }
    }
    throw new ManualInvoiceError('INVOICE_CODE_UNAVAILABLE', 503, 'Chưa thể cấp mã hóa đơn. Vui lòng thử lại cùng yêu cầu.')
  }
}
