import { test, expect } from '@playwright/test'

test.describe('E2E-06: Invoice PENDING → Manual Payment Confirmation → PAID', () => {
  test('confirms manual payment for PENDING invoice inv_e2e_1 and updates status to PAID', async ({ request }) => {
    // Read the server's outstanding balance before attesting an actual receipt.
    const quoteRes = await request.get('http://studio1.localhost:4000/api/finance/invoices/inv_e2e_1/confirm-payment', { headers: { Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D', 'X-Tenant-Id': 'org_e2e_studio1' } })
    expect(quoteRes.status()).toBe(200)
    const quote = await quoteRes.json(), commandKey = crypto.randomUUID()
    const confirmRes = await request.post('http://studio1.localhost:4000/api/finance/invoices/inv_e2e_1/confirm-payment', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
        Origin: 'http://studio1.localhost:4000',
        'Idempotency-Key': commandKey,
      },
      data: {
        amount: quote.maximumAmount, currency: quote.currency, quoteHash: quote.quoteHash, commandKey, paymentMethod: 'BANK_TRANSFER_MANUAL', confirmed: true,
        note: 'Xác nhận chuyển khoản E2E manual',
      },
    })
    expect(confirmRes.status()).toBe(200)

    // 2. Fetch invoice and verify status is PAID
    const invRes = await request.get('http://studio1.localhost:4000/api/finance/invoices/inv_e2e_1', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
      },
    })
    expect(invRes.status()).toBe(200)
    const invoice = await invRes.json()
    expect(invoice.status).toBe('PAID')
  })
})
