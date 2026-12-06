import { enqueueAppointmentPaymentFulfillment } from './appointment-payment-identity.ts'
import { createHash, randomUUID } from 'node:crypto'
import { Prisma, prisma, type PrismaClient, type PaymentPlanCommand } from '@stuvin/db'
import { PaymentPlanService } from './payment-plan.service.ts'
import { AllocationService } from './allocation.service.ts'
import { Money } from './money.ts'
import { readMemberInvoiceCashBalance } from './member-invoice-cash.ts'
import { readInvoiceBankReconciliation } from './invoice-bank-reconciliation.ts'
import { lockInvoiceInstallmentPlan, validateInvoiceInstallmentPlan } from './invoice-installment-allocation.ts'
import { MembershipActivationService } from './subscription/membership-activation.service.ts'
import { paymentPlanCreateCommand, paymentPlanActionCommand, paymentPlanAllocateCommand, paymentPlanListQuery,
  paymentPlanOptionsQuery, type PaymentPlanCommandResult } from './payment-plan-command.contract.ts'

type Tx = Prisma.TransactionClient
type Operation = PaymentPlanCommandResult['operation']
type Authorize = (tx: Tx, permission: 'finance.read' | 'finance.write') => Promise<void>
export class PaymentPlanCommandError extends Error {
  constructor(readonly code: string, readonly status: number, message: string) { super(message) }
}
const reject = (code: string, message: string, status = 409): never => { throw new PaymentPlanCommandError(code,status,message) }
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const decimal = (value: string | number) => new Prisma.Decimal(value).toFixed(4)
const contextOf = (organizationId: string, actorId: string) => ({ organizationId,userId: actorId,role: 'STAFF',permissions: [] as string[] })

/** HTTP authority: real tenant role, locked authorization facts, durable results and the domain mutation share one transaction. */
export class PaymentPlanCommandService {
  constructor(private readonly authorize: Authorize, private readonly db: PrismaClient = prisma) {}

  private async context(tx: Tx, organizationId: string, actorId: string, permission: 'finance.read' | 'finance.write') {
    await tx.$executeRaw`SELECT set_config('app.current_organization_id',${organizationId},true)`
    const [role] = await tx.$queryRaw<Array<{ role: string; safe: boolean }>>`SELECT current_user AS role,NOT rolsuper AND NOT rolbypassrls AS safe FROM pg_roles WHERE rolname=current_user`
    if (role?.role !== 'stuvin_app' || !role.safe) reject('PAYMENT_PLAN_TENANT_ROLE_REQUIRED','Thiếu quyền truy cập dữ liệu studio.',403)
    await tx.$queryRaw`SELECT id FROM organizations WHERE id=${organizationId} FOR SHARE`
    const [user] = await tx.$queryRaw<Array<{ id: string; disabledAt: Date | null }>>`SELECT id,"disabledAt" FROM users WHERE id=${actorId} FOR SHARE`
    if (!user || user.disabledAt) reject('PAYMENT_PLAN_ACTOR_UNAVAILABLE','Tài khoản không còn được phép thao tác.',403)
    await tx.$queryRaw`SELECT id FROM memberships WHERE "organizationId"=${organizationId} AND "userId"=${actorId} FOR SHARE`
    await this.authorize(tx,permission)
  }
  private transaction<T>(organizationId: string, actorId: string, permission: 'finance.read' | 'finance.write', run: (tx: Tx) => Promise<T>, read = false) {
    return this.db.$transaction(async tx => { await this.context(tx,organizationId,actorId,permission); return run(tx) },
      { maxWait: 10000,timeout: 20000,...(read ? { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead } : {}) })
  }
  private async creationProof(tx: Tx, organizationId: string, actorId: string, invoiceId: string) {
    const invoice = await tx.invoice.findFirst({ where: { id: invoiceId,organizationId } })
    if (!invoice) return reject('INVOICE_NOT_FOUND','Không tìm thấy hóa đơn.',404)
    const customer = invoice.customerProfileId ? await tx.customerProfile.findFirst({ where: { id: invoice.customerProfileId,organizationId,deletedAt: null },select: { id: true,fullName: true } }) : null
    const [plan,payment,raw,attempt,checkout,contracts] = await Promise.all([
      tx.paymentPlan.findFirst({ where: { organizationId,invoiceId },select: { id: true } }),
      tx.payment.findFirst({ where: { organizationId,invoiceId },select: { id: true } }),
      tx.paymentTransaction.findFirst({ where: { organizationId,invoiceId },select: { id: true } }),
      tx.paymentAttempt.findFirst({ where: { organizationId,invoiceId,status: { notIn: ['FAILED','CANCELED'] } },select: { id: true } }),
      tx.onlineCheckoutSession.findFirst({ where: { organizationId,invoiceId,status: { in: ['PENDING','HELD'] } },select: { id: true } }),
      tx.memberSubscription.findMany({ where: { organizationId,OR: [
        { id: invoice.sourceType === 'MEMBER_SUBSCRIPTION' ? invoice.sourceId : '' },
        { periods: { some: { organizationId,invoiceId } } },{ entitlements: { some: { organizationId,invoiceId } } },
      ] },orderBy: { id: 'asc' },select: { id: true,billingExecutionMode: true,collectionMode: true,status: true,version: true } }),
    ])
    if (invoice.status !== 'PENDING' || invoice.sourceType === 'POS_CHECKOUT' || !customer || plan || payment || raw || attempt || checkout
      || contracts.some(row => row.billingExecutionMode !== 'MANUAL' || !['MANUAL_INVOICE','BANK_TRANSFER'].includes(row.collectionMode)))
      return reject('PAYMENT_PLAN_CREATION_REVIEW_REQUIRED','Hóa đơn hoặc khoản thu cần được đối soát trước khi lập lịch trả góp.')
    try { if (new Money(invoice.amount,invoice.currency).amount.lte(0)) throw new Error('amount') }
    catch { return reject('PAYMENT_PLAN_PRICE_INVALID','Giá trị hóa đơn chưa hợp lệ.') }
    return { invoice,customer,quoteHash: hash([organizationId,actorId,invoice,customer,contracts]) }
  }
  options(organizationId: string, actorId: string, raw: unknown) {
    const query = paymentPlanOptionsQuery.parse(raw)
    return this.transaction(organizationId,actorId,'finance.write',async tx => {
      const organization = await tx.organization.findUniqueOrThrow({ where: { id: organizationId },select: { timezone: true } })
      const rows = await tx.invoice.findMany({ where: { organizationId,status: 'PENDING',sourceType: { not: 'POS_CHECKOUT' },
        paymentPlan: null,payments: { none: {} },paymentTransactions: { none: {} },
        ...(query.search ? { OR: [{ description: { contains: query.search,mode: 'insensitive' as const } },{ paymentCode: { contains: query.search,mode: 'insensitive' as const } },
          { customerProfile: { fullName: { contains: query.search,mode: 'insensitive' as const } } }] } : {}),
      },orderBy: [{ createdAt: 'desc' },{ id: 'desc' }],take: 26,select: { id: true } })
      const data = []
      for (const row of rows.slice(0,25)) {
        try { const proof = await this.creationProof(tx,organizationId,actorId,row.id)
          data.push({ id: row.id,description: proof.invoice.description,amount: proof.invoice.amount.toFixed(4),currency: proof.invoice.currency,
            customerName: proof.customer.fullName,quoteHash: proof.quoteHash })
        } catch (error) { if (!(error instanceof PaymentPlanCommandError && [404,409].includes(error.status))) throw error }
      }
      return { organizationId,viewerUserId: actorId,timezone: organization.timezone,data,hasMore: rows.length > 25 }
    },true)
  }
  private async planDto(tx: Tx, organizationId: string, planId: string) {
    const plan = await tx.paymentPlan.findFirst({ where: { id: planId,organizationId,deletedAt: null },include: { installments: { where: { organizationId },orderBy: [{ dueAt: 'asc' },{ installmentNumber: 'asc' }] } } })
    if (!plan) return reject('PAYMENT_PLAN_NOT_FOUND','Không tìm thấy lịch trả góp.',404)
    const invoice = await tx.invoice.findFirst({ where: { id: plan.invoiceId,organizationId } })
    if (!invoice) return reject('PAYMENT_PLAN_INVOICE_REVIEW_REQUIRED','Cần đối soát liên kết hóa đơn của lịch trả góp.')
    const customerId = plan.customerProfileId ?? plan.customerId ?? invoice.customerProfileId
    const customer = customerId && customerId === invoice.customerProfileId ? await tx.customerProfile.findFirst({ where: { id: customerId,organizationId,deletedAt: null },select: { id: true,fullName: true,phone: true,email: true } }) : null
    const cash = await readMemberInvoiceCashBalance(tx,{ organizationId,invoiceId: invoice.id })
    const remaining = plan.installments.reduce((sum,row) => sum.add(row.remainingAmount),new Prisma.Decimal(0))
    const review = cash.requiresReview || !customer || !plan.totalAmount.eq(invoice.amount)
      || !plan.totalAmount.sub(plan.discountAmount).add(plan.planFeeAmount).eq(invoice.amount)
      || !remaining.eq(invoice.amount.sub(cash.net)) || plan.installments.some(row => row.remainingAmount.lt(0) || row.remainingAmount.gt(row.amount.add(row.lateFee)))
    return { id: plan.id,invoiceId: invoice.id,version: plan.version,status: plan.status,currency: invoice.currency,
      totalAmount: plan.totalAmount.toFixed(4),depositAmount: plan.depositAmount.toFixed(4),planFeeAmount: plan.planFeeAmount.toFixed(4),discountAmount: plan.discountAmount.toFixed(4),
      collectedAmount: cash.requiresReview ? null : cash.net.toFixed(4),outstandingAmount: review ? null : invoice.amount.sub(cash.net).toFixed(4),requiresReview: review,
      frequency: plan.frequency,createdAt: plan.createdAt.toISOString(),customerProfile: customer,
      invoice: { id: invoice.id,description: invoice.description,amount: invoice.amount.toFixed(4),currency: invoice.currency,status: invoice.status },
      installments: plan.installments.map(row => ({ id: row.id,installmentNumber: row.installmentNumber,title: row.title,amount: row.amount.toFixed(4),remainingAmount: row.remainingAmount.toFixed(4),
        dueAt: row.dueAt.toISOString(),paidAt: row.paidAt?.toISOString() ?? null,status: row.status,version: row.version })),
    }
  }
  list(organizationId: string, actorId: string, raw: unknown) {
    const query = paymentPlanListQuery.parse(raw)
    return this.transaction(organizationId,actorId,'finance.read',async tx => {
      const where: Prisma.PaymentPlanWhereInput = { organizationId,deletedAt: null,
        ...(query.status !== 'ALL' ? { status: query.status } : {}),
        ...(query.search ? { invoice: { organizationId,OR: [{ description: { contains: query.search,mode: 'insensitive' } },{ paymentCode: { contains: query.search,mode: 'insensitive' } },
          { customerProfile: { fullName: { contains: query.search,mode: 'insensitive' } } }] } } : {}),
        ...(query.overdueOnly ? { installments: { some: { organizationId,remainingAmount: { gt: 0 },dueAt: { lt: new Date() },status: { notIn: ['PAID','WAIVED','CANCELLED'] } } } } : {}),
      }
      const [rows,total] = await Promise.all([tx.paymentPlan.findMany({ where,orderBy: [{ createdAt: 'desc' },{ id: 'desc' }],take: query.limit,skip: (query.page-1)*query.limit,select: { id: true } }),tx.paymentPlan.count({ where })])
      const data = await Promise.all(rows.map(row => this.planDto(tx,organizationId,row.id)))
      const organization = await tx.organization.findUniqueOrThrow({ where: { id: organizationId },select: { timezone: true } })
      return { organizationId,viewerUserId: actorId,timezone: organization.timezone,data,total,page: query.page,limit: query.limit,totalPages: Math.ceil(total/query.limit) }
    },true)
  }
  get(organizationId: string, actorId: string, planId: string) {
    return this.transaction(organizationId,actorId,'finance.read',tx => this.planDto(tx,organizationId,planId),true)
  }
  private async allocationAuthority(tx: Tx, invoice: Prisma.InvoiceGetPayload<Record<string, never>>) {
    const organizationId = invoice.organizationId, invoiceId = invoice.id
    const [cash,payments,attempts,checkouts,contracts,raw,bank] = await Promise.all([
      readMemberInvoiceCashBalance(tx,{ organizationId,invoiceId }),
      tx.payment.findMany({ where: { organizationId,invoiceId } }),
      tx.paymentAttempt.findMany({ where: { organizationId,invoiceId,status: { notIn: ['FAILED','CANCELED'] } } }),
      tx.onlineCheckoutSession.findMany({ where: { organizationId,invoiceId,status: { in: ['PENDING','HELD'] } } }),
      tx.memberSubscription.findMany({ where: { organizationId,OR: [
        { id: invoice.sourceType === 'MEMBER_SUBSCRIPTION' ? invoice.sourceId : '' },
        { periods: { some: { organizationId,invoiceId } } },{ entitlements: { some: { organizationId,invoiceId } } },
      ] } }),
      tx.paymentTransaction.findMany({ where: { organizationId,invoiceId } }),
      readInvoiceBankReconciliation(tx,organizationId,invoiceId,invoice.paymentCode),
    ])
    if (invoice.status !== 'PENDING' || invoice.sourceType === 'POS_CHECKOUT'
      || bank.requiresReview || cash.requiresReview || cash.net.gt(invoice.amount) || cash.grossRefunded.gt(0) || cash.reserved.gt(0) || checkouts.length
      || (invoice.sourceType === 'MEMBER_SUBSCRIPTION' && !contracts.some(row => row.id === invoice.sourceId))
      || contracts.some(row => row.billingExecutionMode !== 'MANUAL' || !['MANUAL_INVOICE','BANK_TRANSFER'].includes(row.collectionMode))
      || attempts.some(row => row.status !== 'SUCCEEDED' || !row.externalAttemptId || !payments.some(payment => payment.provider === row.provider && payment.externalTransactionId === row.externalAttemptId))
      || payments.some(row => row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata) && typeof row.metadata.currency === 'string' && row.metadata.currency !== invoice.currency)
      || raw.filter(row => row.provider !== 'SEPAY').some(row => row.currency !== invoice.currency || !['EXACT','UNDERPAID'].includes(row.outcome)
        || !payments.some(payment => payment.provider === row.provider && payment.externalTransactionId === row.externalTransactionId && payment.amount.eq(row.amount))))
      return reject('PAYMENT_PLAN_CASH_REVIEW_REQUIRED','Khoản thu hoặc đơn vị thu tiền cần được đối soát trước khi phân bổ.')
  }
  funding(organizationId: string, actorId: string, planId: string) {
    return this.transaction(organizationId,actorId,'finance.write',async tx => {
      const plan = await tx.paymentPlan.findFirst({ where: { id: planId,organizationId,status: 'ACTIVE',deletedAt: null },include: { installments: { where: { organizationId } } } })
      if (!plan) return reject('PAYMENT_PLAN_NOT_FOUND','Không tìm thấy lịch trả góp đang hiệu lực.',404)
      const invoice = await tx.invoice.findFirst({ where: { id: plan.invoiceId,organizationId,status: 'PENDING' } })
      if (!invoice) return reject('PAYMENT_PLAN_NOT_PAYABLE','Hóa đơn không còn chờ phân bổ.')
      const maximum = plan.installments.reduce((sum,row) => sum.add(row.remainingAmount),new Prisma.Decimal(0))
      await validateInvoiceInstallmentPlan(tx,invoice,plan,maximum)
      await this.allocationAuthority(tx,invoice)
      const rows = await tx.payment.findMany({ where: { organizationId,invoiceId: invoice.id,status: 'COMPLETED',amount: { gt: 0 },refunds: { none: { status: { not: 'FAILED' } } } },
        orderBy: [{ receivedAt: 'asc' },{ id: 'asc' }],include: { allocations: { where: { organizationId } } } })
      return { organizationId,viewerUserId: actorId,planId: plan.id,version: plan.version,currency: invoice.currency,maximumAmount: maximum.toFixed(4),
        data: rows.map(row => ({ id: row.id,provider: row.provider,receivedAt: row.receivedAt.toISOString(),
          availableAmount: row.amount.sub(row.allocations.reduce((sum,item) => sum.add(item.amount),new Prisma.Decimal(0))).toFixed(4) }))
          .filter(row => new Prisma.Decimal(row.availableAmount).gt(0)),
      }
    },true)
  }
  private acknowledgement(row: PaymentPlanCommand, replayed: boolean): PaymentPlanCommandResult {
    return { id: row.planId,invoiceId: row.invoiceId,operation: row.operation as Operation,status: row.status,version: row.version,
      commandId: row.id,commandKey: row.commandKey,replayed,...(row.paymentId ? { paymentId: row.paymentId,allocatedAmount: row.amount!.toFixed(4),currency: row.currency! } : {}) }
  }
  private execute(organizationId: string, actorId: string, operation: Operation, target: string, commandKey: string, payload: unknown,
    mutate: (tx: Tx, commandId: string) => Promise<{ planId: string; invoiceId: string; expectedVersion: number; paymentId?: string; amount?: Prisma.Decimal; currency?: string }>) {
    const intentHash = hash([organizationId,actorId,operation,target,payload])
    return this.transaction(organizationId,actorId,'finance.write',async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`payment-plan-command:${organizationId}:${commandKey}`},0))`
      const existing = await tx.paymentPlanCommand.findUnique({ where: { organizationId_commandKey: { organizationId,commandKey } } })
      if (existing) {
        if (existing.actorId !== actorId || existing.intentHash !== intentHash || existing.operation !== operation) return reject('PAYMENT_PLAN_COMMAND_CONFLICT','Mã yêu cầu đã được dùng với thông tin khác.')
        return this.acknowledgement(existing,true)
      }
      const commandId = randomUUID(), changed = await mutate(tx,commandId)
      const plan = await tx.paymentPlan.findFirstOrThrow({ where: { id: changed.planId,organizationId,invoiceId: changed.invoiceId } })
      const invoiceEvidence = await tx.invoice.findFirstOrThrow({ where: { id: plan.invoiceId,organizationId } })
      const result = { id: plan.id,invoiceId: plan.invoiceId,operation,status: plan.status,version: plan.version,commandId,commandKey,
        ...(changed.paymentId ? { paymentId: changed.paymentId,allocatedAmount: changed.amount!.toFixed(4),currency: changed.currency! } : {}) }
      const record = await tx.paymentPlanCommand.create({ data: { id: commandId,organizationId,actorId,commandKey,intentHash,operation,planId: plan.id,invoiceId: plan.invoiceId,
        expectedVersion: changed.expectedVersion,version: plan.version,status: plan.status,paymentId: changed.paymentId ?? null,amount: changed.amount ?? null,currency: changed.currency ?? null,
        result: JSON.parse(JSON.stringify({ ...result,intent: payload,invoiceEvidence })) as Prisma.InputJsonValue } })
      await tx.auditLogBusiness.create({ data: { organizationId,actorId,entity: 'PaymentPlan',entityId: plan.id,action: `PAYMENT_PLAN_${operation}_COMMITTED`,
        metadata: { commandId,intentHash,invoiceId: plan.invoiceId,expectedVersion: changed.expectedVersion,version: plan.version,...(changed.amount ? { amount: changed.amount.toFixed(4),currency: changed.currency! } : {}) } } })
      await tx.outboxEvent.create({ data: { organizationId,eventType: 'billing.payment_plan_command_recorded',aggregateType: 'PAYMENT_PLAN',aggregateId: plan.id,
        idempotencyKey: `payment-plan-command:${commandId}`,payload: { commandId,planId: plan.id,invoiceId: plan.invoiceId,operation,version: plan.version,actorId } } })
      return this.acknowledgement(record,false)
    })
  }
  create(organizationId: string, actorId: string, raw: unknown) {
    const input = paymentPlanCreateCommand.parse(raw)
    const payload = { ...input,depositAmount: decimal(input.depositAmount),planFeeAmount: decimal(input.planFeeAmount),discountAmount: decimal(input.discountAmount),
      firstDueDate: input.firstDueDate ? new Date(input.firstDueDate).toISOString() : null,customPercentages: input.customPercentages ?? null }
    return this.execute(organizationId,actorId,'CREATE',input.invoiceId,input.commandKey,payload,async tx => {
      await tx.$queryRaw`SELECT id FROM invoices WHERE id=${input.invoiceId} AND "organizationId"=${organizationId} FOR UPDATE`
      const proof = await this.creationProof(tx,organizationId,actorId,input.invoiceId)
      if (proof.quoteHash !== input.quoteHash) return reject('PAYMENT_PLAN_QUOTE_CHANGED','Thông tin hóa đơn đã thay đổi. Vui lòng tải lại và xác nhận lịch mới.')
      const plan = await new PaymentPlanService(tx).createPaymentPlan(contextOf(organizationId,actorId),{
        invoiceId: input.invoiceId,numberOfInstallments: input.numberOfInstallments,frequency: input.frequency,depositAmount: input.depositAmount,planFeeAmount: input.planFeeAmount,discountAmount: input.discountAmount,
        gracePeriodDays: input.gracePeriodDays,firstDueDate: input.firstDueDate,customPercentages: input.customPercentages,titlePrefix: input.titlePrefix || undefined,
      })
      return { planId: plan.id,invoiceId: plan.invoiceId,expectedVersion: 0 }
    })
  }
  action(organizationId: string, actorId: string, planId: string, action: 'activate' | 'cancel', raw: unknown) {
    const input = paymentPlanActionCommand.parse(raw), operation = action === 'activate' ? 'ACTIVATE' : 'CANCEL'
    return this.execute(organizationId,actorId,operation,planId,input.commandKey,{ ...input,reason: input.reason ?? null },async tx => {
      const pointer = await tx.paymentPlan.findFirst({ where: { id: planId,organizationId },select: { invoiceId: true } })
      if (!pointer) return reject('PAYMENT_PLAN_NOT_FOUND','Không tìm thấy lịch trả góp.',404)
      await tx.$queryRaw`SELECT id FROM invoices WHERE id=${pointer.invoiceId} AND "organizationId"=${organizationId} FOR UPDATE`
      const snapshot = await lockInvoiceInstallmentPlan(tx,organizationId,pointer.invoiceId)
      if (!snapshot || snapshot.id !== planId || snapshot.version !== input.version) return reject('PAYMENT_PLAN_VERSION_CHANGED','Lịch trả góp đã thay đổi. Vui lòng tải lại.')
      if (action === 'activate') {
        const invoice = await tx.invoice.findFirstOrThrow({ where: { id: pointer.invoiceId,organizationId } })
        const cash = await readMemberInvoiceCashBalance(tx,{ organizationId,invoiceId: invoice.id })
        if (cash.requiresReview || cash.grossRefunded.gt(0) || cash.reserved.gt(0)
          || await tx.paymentTransaction.findFirst({ where: { organizationId,invoiceId: invoice.id,provider: 'SEPAY' },select: { id: true } }))
          return reject('PAYMENT_PLAN_ACTIVATION_REVIEW_REQUIRED','Khoản thu cần đối soát trước khi kích hoạt lịch.')
        await validateInvoiceInstallmentPlan(tx,invoice,{ ...snapshot,status: 'ACTIVE' },invoice.amount.sub(cash.net))
      }
      const service = new PaymentPlanService(tx)
      const plan = action === 'activate' ? await service.activatePaymentPlan(contextOf(organizationId,actorId),planId,input.version)
        : await service.cancelPaymentPlan(contextOf(organizationId,actorId),planId,input.reason,input.version)
      return { planId: plan.id,invoiceId: plan.invoiceId,expectedVersion: input.version }
    })
  }
  allocate(organizationId: string, actorId: string, planId: string, raw: unknown) {
    const input = paymentPlanAllocateCommand.parse(raw)
    return this.execute(organizationId,actorId,'ALLOCATE',planId,input.commandKey,{ ...input,amount: decimal(input.amount),targetInstallmentId: input.targetInstallmentId ?? null },async (tx,commandId) => {
      const pointer = await tx.paymentPlan.findFirst({ where: { id: planId,organizationId },select: { invoiceId: true } })
      if (!pointer) return reject('PAYMENT_PLAN_NOT_FOUND','Không tìm thấy lịch trả góp.',404)
      const contracts = await tx.memberSubscription.findMany({ where: { organizationId,OR: [{ periods: { some: { organizationId,invoiceId: pointer.invoiceId } } },{ entitlements: { some: { organizationId,invoiceId: pointer.invoiceId } } }] },select: { id: true },orderBy: { id: 'asc' } })
      for (const contract of contracts) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sub:${contract.id}`}))`
      await tx.$queryRaw`SELECT id FROM invoices WHERE id=${pointer.invoiceId} AND "organizationId"=${organizationId} FOR UPDATE`
      const invoice = await tx.invoice.findFirstOrThrow({ where: { id: pointer.invoiceId,organizationId } })
      const plan = await lockInvoiceInstallmentPlan(tx,organizationId,invoice.id)
      if (!plan || plan.id !== planId || plan.version !== input.version) return reject('PAYMENT_PLAN_VERSION_CHANGED','Lịch trả góp đã thay đổi. Vui lòng tải lại.')
      const balance = plan.installments.reduce((sum,row) => sum.add(row.remainingAmount),new Prisma.Decimal(0))
      await validateInvoiceInstallmentPlan(tx,invoice,plan,balance)
      await this.allocationAuthority(tx,invoice)
      const payment = await tx.payment.findFirst({ where: { id: input.paymentId,organizationId,invoiceId: invoice.id } })
      if (!payment) return reject('PAYMENT_NOT_FOUND','Không tìm thấy khoản thu thuộc hóa đơn này.',404)
      const amount = new Money(input.amount,input.currency).amount
      if (invoice.currency !== input.currency || amount.lte(0) || amount.gt(balance)) return reject('PAYMENT_PLAN_ALLOCATION_CHANGED','Số tiền hoặc tiền tệ không phù hợp với lịch hiện tại.')
      await new AllocationService(tx).allocatePayment(contextOf(organizationId,actorId),{ planId,invoiceId: invoice.id,paymentId: payment.id,amount: amount.toFixed(4),
        targetInstallmentId: input.targetInstallmentId,idempotencyKeyPrefix: `plan-command:${commandId}` })
      const current = await tx.paymentPlan.findFirstOrThrow({ where: { id: planId,organizationId } })
      if (current.status === 'COMPLETED') {
        const cash = await readMemberInvoiceCashBalance(tx,{ organizationId,invoiceId: invoice.id })
        if (cash.requiresReview || !cash.net.eq(invoice.amount) || cash.reserved.gt(0)) return reject('PAYMENT_PLAN_CASH_REVIEW_REQUIRED','Khoản thu cần đối soát trước khi hoàn tất nghĩa vụ.')
        const paid = await tx.invoice.findFirstOrThrow({ where: { id: invoice.id,organizationId,status: 'PAID' } })
        await MembershipActivationService.activateSettledPurchase(tx,{ organizationId,invoice: paid,receivedAt: paid.paidAt! })
        if (paid.sourceType === 'ENROLLMENT') await tx.enrollment.updateMany({ where: { id: paid.sourceId,organizationId,status: 'BOOKED',deletedAt: null },data: { status: 'ACTIVE',activatedAt: paid.paidAt } })
        await enqueueAppointmentPaymentFulfillment(tx, paid)
      }
      return { planId,invoiceId: invoice.id,expectedVersion: input.version,paymentId: payment.id,amount,currency: input.currency }
    })
  }
}
