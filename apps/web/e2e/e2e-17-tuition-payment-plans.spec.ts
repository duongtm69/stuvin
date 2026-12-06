/** STUVIN HTTP UAT: actual session, tenant proxy, PostgreSQL and financial commands. */
import { randomUUID } from 'node:crypto'
import { test, expect, type APIRequestContext } from '@playwright/test'
import { loadPaymentPlanFixture, type PaymentPlanUatFixture } from './helpers/payment-plan-fixture'
import type { PaymentPlanView, PaymentPlanCommandResult, PaymentPlanOptions } from '@stuvin/finance/payment-plan-contract'

test.describe.serial('STUVIN payment plans and recorded tuition receipts', () => {
  let fixture: PaymentPlanUatFixture, invoiceId = '', paymentPlanId = '', paymentId = ''
  test.beforeAll(() => { fixture = loadPaymentPlanFixture() })
  const headers = () => ({ Cookie: fixture.cookie, 'X-Tenant-Slug': fixture.slug, Origin: fixture.origin })
  const url = (path: string) => fixture.origin + path
  async function command(request: APIRequestContext, path: string, body: Record<string, unknown> & { commandKey: string }) {
    return request.post(url(path), { headers: { ...headers(), 'Idempotency-Key': body.commandKey }, data: body })
  }
  async function detail(request: APIRequestContext, id: string): Promise<PaymentPlanView> {
    const response = await request.get(url(`/api/payment-plans/${id}`), { headers: headers() })
    expect(response.status()).toBe(200)
    return (await response.json()).data
  }
  async function invoice(request: APIRequestContext, amount: string) {
    const quoted = await request.get(url('/api/finance/invoices/manual-creation'), {
      headers: headers(), params: { customerProfileId: fixture.customerProfileId, currency: 'VND' },
    })
    expect(quoted.status()).toBe(200)
    const quote = await quoted.json()
    expect(quote).toMatchObject({ organizationId: fixture.organizationId, customerProfileId: fixture.customerProfileId, currency: 'VND' })
    const response = await command(request, '/api/finance/invoices', { customerProfileId: fixture.customerProfileId, amount, currency: 'VND',
      description: 'STUVIN declared UAT installment obligation', quoteHash: quote.quoteHash, commandKey: randomUUID(), confirmed: true })
    expect(response.status()).toBe(201)
    const value = (await response.json()).data
    expect(value).toMatchObject({ amount, currency: 'VND', status: 'PENDING' })
    return value.id as string
  }
  async function plan(request: APIRequestContext, id: string, count: number) {
    const options = await request.get(url('/api/payment-plans/options'), { headers: headers() })
    expect(options.status()).toBe(200)
    const quote = await options.json() as PaymentPlanOptions
    expect(quote.organizationId).toBe(fixture.organizationId)
    const row = quote.data.find(item => item.id === id)
    expect(row).toBeDefined()
    const body = { invoiceId: id, quoteHash: row!.quoteHash, numberOfInstallments: count, frequency: 'MONTHLY', depositAmount: '0',
      firstDueDate: new Date(Date.now() + 7 * 86400000).toISOString(), commandKey: randomUUID(), confirmed: true }
    const response = await command(request, '/api/payment-plans', body)
    expect(response.status()).toBe(201)
    const result = (await response.json()).data as PaymentPlanCommandResult
    expect(result).toMatchObject({ invoiceId: id, status: 'DRAFT', version: 1, replayed: false })
    const replay = await command(request, '/api/payment-plans', body)
    expect(replay.status()).toBe(200)
    expect((await replay.json()).data).toEqual({ ...result, replayed: true })
    return result
  }
  async function recordReceipt(request: APIRequestContext, id: string, amount: string) {
    const path = `/api/finance/invoices/${id}/confirm-payment`, quoted = await request.get(url(path), { headers: headers() })
    expect(quoted.status()).toBe(200)
    const quote = await quoted.json()
    const body = { amount, currency: quote.currency, quoteHash: quote.quoteHash, commandKey: randomUUID(), paymentMethod: 'BANK_TRANSFER_MANUAL', confirmed: true }
    const response = await command(request, path, body)
    expect(response.status()).toBe(200)
    const result = await response.json(), replay = await command(request, path, body)
    expect(replay.status()).toBe(200)
    expect(await replay.json()).toMatchObject({ replayed: true, payment: { id: result.payment.id } })
    return result
  }

  test('1. Issues an actual invoice and creates one durable three-installment schedule', async ({ request }) => {
    invoiceId = await invoice(request, '3000000'); paymentPlanId = (await plan(request, invoiceId, 3)).id
    const value = await detail(request, paymentPlanId)
    expect(value.installments).toHaveLength(3)
    expect(value.installments.map(row => row.amount)).toEqual(['1000000.0000', '1000000.0000', '1000000.0000'])
    expect(value).toMatchObject({ collectedAmount: '0.0000', outstandingAmount: '3000000.0000', requiresReview: false })
  })
  test('2. Activates the confirmed schedule and replays the original activation result', async ({ request }) => {
    const body = { version: 1, commandKey: randomUUID(), confirmed: true }, path = `/api/payment-plans/${paymentPlanId}/activate`
    const response = await command(request, path, body)
    expect(response.status()).toBe(200)
    const result = (await response.json()).data
    expect(result).toMatchObject({ status: 'ACTIVE', version: 2 })
    const replay = await command(request, path, body)
    expect(replay.status()).toBe(200); expect((await replay.json()).data).toEqual({ ...result, replayed: true })
    const value = await detail(request, paymentPlanId)
    expect(value.status).toBe('ACTIVE'); expect(value.installments[0]?.status).toBe('UPCOMING')
  })
  test('3. Records 500000 VND once and atomically partially pays the first installment', async ({ request }) => {
    const receipt = await recordReceipt(request, invoiceId, '500000'); paymentId = receipt.payment.id
    expect(paymentId).toBeTruthy(); expect(receipt.invoice.status).toBe('PENDING')
    const value = await detail(request, paymentPlanId)
    expect(value.installments[0]).toMatchObject({ status: 'PARTIALLY_PAID', remainingAmount: '500000.0000' })
    expect(value).toMatchObject({ status: 'ACTIVE', version: 3, collectedAmount: '500000.0000', outstandingAmount: '2500000.0000' })
    const stale = await command(request, `/api/payment-plans/${paymentPlanId}/cancel`, { version: 2, commandKey: randomUUID(), confirmed: true })
    expect(stale.status()).toBe(409)
  })
  test('4. Records the remaining 2500000 VND once and completes every installment', async ({ request }) => {
    const receipt = await recordReceipt(request, invoiceId, '2500000')
    expect(receipt.payment.id).not.toBe(paymentId); expect(receipt.invoice.status).toBe('PAID')
    const value = await detail(request, paymentPlanId)
    expect(value).toMatchObject({ status: 'COMPLETED', version: 4, collectedAmount: '3000000.0000', outstandingAmount: '0.0000', requiresReview: false })
    expect(value.installments.every(row => row.status === 'PAID' && row.remainingAmount === '0.0000')).toBe(true)
    expect(value.invoice.status).toBe('PAID')
  })
  test('5. Cancels an active schedule, keeps the invoice debt and refuses stale reactivation', async ({ request }) => {
    const invId = await invoice(request, '2000000'), planId = (await plan(request, invId, 2)).id
    const activated = await command(request, `/api/payment-plans/${planId}/activate`, { version: 1, commandKey: randomUUID(), confirmed: true })
    expect(activated.status()).toBe(200)
    const body = { version: 2, reason: 'STUVIN declared UAT cancellation', commandKey: randomUUID(), confirmed: true }, path = `/api/payment-plans/${planId}/cancel`
    const response = await command(request, path, body)
    expect(response.status()).toBe(200)
    const original = (await response.json()).data
    expect(original).toMatchObject({ status: 'CANCELLED', version: 3 })
    const replay = await command(request, path, body)
    expect(replay.status()).toBe(200); expect((await replay.json()).data).toEqual({ ...original, replayed: true })
    const value = await detail(request, planId)
    expect(value).toMatchObject({ status: 'CANCELLED', outstandingAmount: '2000000.0000', invoice: { status: 'PENDING', amount: '2000000.0000' } })
    expect(value.installments.every(row => row.status === 'CANCELLED')).toBe(true)
    const stale = await command(request, `/api/payment-plans/${planId}/activate`, { version: 2, commandKey: randomUUID(), confirmed: true })
    expect(stale.status()).toBe(409)
  })
  test('6. Requires a real session and ignores client-supplied organization headers', async ({ request }) => {
    const unauthenticated = await request.get(url('/api/payment-plans'), { headers: { 'X-Tenant-Slug': fixture.slug } })
    expect(unauthenticated.status()).toBe(401)
    const response = await request.get(url('/api/payment-plans'), { headers: { ...headers(), 'X-Org-Id': fixture.organizationId + '_forged' } })
    expect(response.status()).toBe(200)
    const result = await response.json()
    expect(result.organizationId).toBe(fixture.organizationId)
    expect(result.data).toHaveLength(2)
  })
})
