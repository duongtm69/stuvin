import { requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { INVOICE_REMINDER_PURPOSE, InvoiceReminderError, readInvoiceReminderProof } from '@stuvin/finance'
import { emailDispatchReceipt, emailRecipientHash } from '@stuvin/notification'
import { z } from 'zod'
import { createEmailDeliveryRuntime, emailCommandKey, emailDeliveryResult, type EmailDeliveryRuntime } from './email-delivery-service'

/** Queue once in 24 hours; replay retains the original recipient and delivery evidence. */
export async function queueInvoiceReminder(organizationId: string, actorId: string, invoiceId: string, command: string, runtimeFactory: () => EmailDeliveryRuntime = createEmailDeliveryRuntime) {
  const commandKey = emailCommandKey('invoice-reminder', organizationId, command)
  const receipt = await withTenantContext(organizationId, async tx => {
    await requirePermission(actorId, organizationId, 'finance.write', tx)
    // All enqueue commands fence this invoice before journal rows, including cooldown/replay.
    await tx.$queryRaw`SELECT id FROM invoices WHERE id=${invoiceId} AND "organizationId"=${organizationId} FOR UPDATE`
    const existing = await tx.emailDispatch.findUnique({ where: { scopeKey_commandKey: { scopeKey: `tenant:${organizationId}`, commandKey } } })
    if (existing) {
      const audit = await tx.auditLogBusiness.findMany({ where: { organizationId, entity: 'EmailDispatch', entityId: existing.id, action: 'INVOICE_REMINDER_QUEUED' }, take: 2 })
      const meta = audit[0]?.metadata
      if (existing.purpose !== INVOICE_REMINDER_PURPOSE || audit.length !== 1 || audit[0]?.actorId !== actorId || !meta || typeof meta !== 'object' || Array.isArray(meta) || meta.invoiceId !== invoiceId)
        throw new InvoiceReminderError('INVOICE_REMINDER_COMMAND_CONFLICT', 409, 'Mã nhắc nợ đã được dùng với thông tin khác.')
      return emailDispatchReceipt(existing)
    }
    const proof = await readInvoiceReminderProof(tx, organizationId, invoiceId)
    const recipient = z.string().email().max(254).safeParse(proof.payer.email?.trim())
    if (!recipient.success) throw new InvoiceReminderError('INVOICE_PAYER_EMAIL_REQUIRED', 409, 'Người thanh toán trên hóa đơn chưa có email hợp lệ.')
    const now = (await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp()::timestamptz(3) AS now`)[0]!.now
    const unresolved = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT e.id FROM email_dispatches e JOIN audit_logs_business a ON a."entityId"=e.id
      AND a.entity='EmailDispatch' AND a.action='INVOICE_REMINDER_QUEUED'
      AND a."organizationId"=${organizationId} AND a.metadata->>'invoiceId'=${invoiceId}
      WHERE e."organizationId"=${organizationId} AND e.purpose=${INVOICE_REMINDER_PURPOSE}
      AND (e.state IN ('PENDING','PROCESSING','UNKNOWN','REJECTED') OR e."deliveryConflict") LIMIT 1`
    if (unresolved.length) throw new InvoiceReminderError('INVOICE_REMINDER_DELIVERY_REVIEW_REQUIRED', 409, 'Yêu cầu nhắc nợ trước đó chưa có kết quả rõ ràng. Kiểm tra lịch sử email trước khi tạo yêu cầu mới.')
    const recent = await tx.auditLogBusiness.findMany({ where: { organizationId, entity: 'EmailDispatch', action: 'INVOICE_REMINDER_QUEUED', createdAt: { gt: new Date(now.getTime() - 86400_000) }, metadata: { path: ['invoiceId'], equals: invoiceId } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 })
    if (recent[0]) throw new InvoiceReminderError('INVOICE_REMINDER_COOLDOWN', 409, 'Đã có yêu cầu nhắc nợ cho hóa đơn này trong 24 giờ qua. Kiểm tra lịch sử email trước khi gửi tiếp.')
    const runtime = runtimeFactory()
    const queued = await runtime.journal.enqueueInTransaction(tx, { kind: 'TENANT', organizationId }, {
      commandKey, purpose: INVOICE_REMINDER_PURPOSE, expiresAt: new Date(now.getTime() + 86400_000),
      payload: { from: runtime.sender, to: recipient.data, subject: 'STUVIN — Nhắc thanh toán hóa đơn', text: [
        `Studio: ${proof.studio.name}`, `Người thanh toán: ${proof.payer.fullName}`, `Mã hóa đơn: ${proof.invoice.paymentCode}`,
        `Nội dung: ${proof.invoice.description ?? ''}`, `Số tiền còn lại tại lúc lập thư: ${proof.amount} ${proof.invoice.currency}`,
        `Thời điểm đối chiếu (UTC): ${now.toISOString()}`, ...(proof.invoice.dueAt ? [`Hạn thanh toán (UTC): ${proof.invoice.dueAt.toISOString()}`] : []),
        'Vui lòng liên hệ studio để kiểm tra công nợ và phương thức thanh toán. Nếu đã thanh toán, vui lòng bỏ qua thư này và gửi chứng từ để studio đối soát.', 'STUVIN',
      ].join('\n') },
    })
    await tx.auditLogBusiness.create({ data: { organizationId, actorId, entity: 'EmailDispatch', entityId: queued.id, action: 'INVOICE_REMINDER_QUEUED',
      metadata: { invoiceId, payerProfileId: proof.payer.id, recipientHash: emailRecipientHash(recipient.data), proofHash: proof.proofHash, amount: proof.amount, currency: proof.invoice.currency, asOf: now.toISOString() } } })
    return queued
  })
  return emailDeliveryResult(receipt)
}
