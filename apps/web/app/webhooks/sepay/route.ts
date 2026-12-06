/**
 * POST /webhooks/sepay — Sepay payment webhook
 *
 * Webhook sử dụng prisma singleton (cross-tenant) để lookup PaymentProviderAccount
 * theo paymentCode, resolve organizationId server-side trước khi xử lý.
 *
 * Security: see ARCHITECTURE.md §15 — organizationId always server-resolved.
 */
import { type NextRequest } from 'next/server'
import { handleApiError } from '@/lib/api-response'
import { platformPrisma, withTenantContext } from '@stuvin/db'
import {
  FinanceService,
  InvoiceRepository,
  PaymentRepository,
  PaymentTransactionRepository,
  PaymentProviderAccountRepository,
  SepayAdapter,
  type TenantReconciliationRunner,
} from '@stuvin/finance'
import type { EventBus } from '@stuvin/events'
import { getEventBus } from '@/lib/event-bus'
import type { TenantPrismaClient } from '@stuvin/db'
import { fulfillSettledClassInvoice } from '@stuvin/class'
import { parseEncryptionKey } from '@stuvin/crypto'

class PaymentWebhookConfigurationError extends Error {}

function createSystemFinanceService(): FinanceService {
  let encryptionKey: Buffer
  try {
    encryptionKey = parseEncryptionKey(process.env.PAYMENT_ENCRYPTION_KEY ?? '')
  } catch {
    throw new PaymentWebhookConfigurationError('Payment webhook unavailable')
  }
  if (process.env.NODE_ENV === 'production' && encryptionKey.every(byte => byte === 0)) {
    throw new PaymentWebhookConfigurationError('Payment webhook unavailable')
  }
  // Cross-tenant platform client — INGRESS_ROUTING ONLY: used solely to lookup candidate
  // PaymentProviderAccount by bankAccount across all studios before tenant is resolved.
  const routingDb = platformPrisma as unknown as TenantPrismaClient
  const eventBus = getEventBus() as unknown as EventBus

  // Privilege Handoff Runner: Once organizationId is authenticated & resolved server-side,
  // ALL tenant business mutations (invoice, payment, transaction, entitlement, outbox event)
  // execute inside withTenantContext(organizationId) under database role stuvin_app (NOBYPASSRLS).
  const tenantContextRunner: TenantReconciliationRunner = async (organizationId, fn) => {
    return withTenantContext(organizationId, async (tx) => {
      const txClient = tx as unknown as TenantPrismaClient
      return fn({
        invoiceRepo: new InvoiceRepository(txClient),
        paymentRepo: new PaymentRepository(txClient),
        transactionRepo: new PaymentTransactionRepository(txClient),
      })
    })
  }

  return new FinanceService(
    new InvoiceRepository(routingDb),
    new PaymentRepository(routingDb),
    new PaymentProviderAccountRepository(routingDb),
    new SepayAdapter(),
    eventBus,
    encryptionKey,
    undefined,
    tenantContextRunner,
  )
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const rawBody = Buffer.from(await req.arrayBuffer())
    const hdrs: Record<string, string> = {}
    req.headers.forEach((value, key) => { hdrs[key] = value })

    const service = createSystemFinanceService()
    const result = await service.handleSepayWebhook(rawBody, hdrs)

    if (result.outcome === 'paid' && result.invoiceId) {
      // The settlement transaction already committed PAYMENT_CONFIRMED. Inline
      // fulfillment improves latency; the outbox and recovery scan survive a crash.
      const invoice = await platformPrisma.invoice.findUnique({
        where: { id: result.invoiceId }, select: { organizationId: true },
      })
      if (invoice) {
        await withTenantContext(invoice.organizationId, tx => fulfillSettledClassInvoice(tx, {
          organizationId: invoice.organizationId, invoiceId: result.invoiceId!,
        })).catch(() => {
          console.error('[SePay Webhook] Booking fulfillment deferred to the durable payment command')
        })
      }
    }

    return Response.json({ success: true, ...result }, { status: 200 })
  } catch (err: unknown) {
    if (err instanceof PaymentWebhookConfigurationError) {
      return Response.json({ error: 'Payment webhook unavailable' }, { status: 503 })
    }
    console.error('[Sepay Webhook Route Error]:', err)
    if (err instanceof Error && err.name === 'WebhookSecurityError') {
      return Response.json({ error: err.message }, { status: 400 })
    }
    return handleApiError(err)
  }
}
