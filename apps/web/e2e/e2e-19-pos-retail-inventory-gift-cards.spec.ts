import { test, expect } from '@playwright/test'

test.describe.serial('e2e-19 POS, Retail, Inventory & Gift Cards (Automated UAT)', () => {
  const BASE_URL = 'http://studio1.localhost:4000'
  const ORG_B_URL = 'http://studio2.localhost:4000'

  const ownerHeaders = {
    Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio1',
  }

  const restrictedHeaders = {
    Cookie: 'better-auth.session_token=dSvJgtQXyZt1zk5jSC9s3ciBwtoLK3uP.oUIDZtUyusiv%2F6N89TsPtWksGFCd60F%2FiPsmXpX1tuw%3D',
    'X-Tenant-Id': 'org_e2e_studio1',
  }

  const orgBHeaders = {
    Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio2',
  }

  let retailOfferingId: string
  let inventoryItemId: string
  let giftCardId: string
  let giftCardCode: string
  let posOrderId: string
  let firstOrderLineId: string
  const locationId = 'loc_uat_active'

  test('1. Setup: Create Retail Product Offering, Price, Activation & Location Stock', async ({ request }) => {
    // 1.1 Create Retail Offering
    const offRes = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: {
        name: `Yoga Mat Pro ${Date.now()}`,
        type: 'RETAIL_PRODUCT',
        description: 'Eco-friendly non-slip yoga mat',
      },
    })
    expect(offRes.status()).toBe(201)
    const offBody = await offRes.json()
    retailOfferingId = offBody.data.id

    // 1.2 Create Price for Offering
    const priceRes = await request.post(`${BASE_URL}/api/offerings/${retailOfferingId}/prices`, {
      headers: ownerHeaders,
      data: {
        amount: 350000,
        currency: 'VND',
        pricingModel: 'FLAT_FEE',
        effectiveFrom: new Date(Date.now() - 3600000).toISOString(),
        expectedVersion: 1,
      },
    })
    expect(priceRes.status()).toBe(201)

    // 1.3 Activate Offering
    const actRes = await request.post(`${BASE_URL}/api/offerings/${retailOfferingId}/activate`, {
      headers: ownerHeaders,
      data: { expectedVersion: 2 },
    })
    expect(actRes.status()).toBe(200)

    // 1.4 Create Inventory Item with Initial Stock = 10
    const invRes = await request.post(`${BASE_URL}/api/inventory`, {
      headers: ownerHeaders,
      data: {
        locationId,
        offeringId: retailOfferingId,
        sku: `SKU-MAT-${Date.now()}`,
        name: 'Yoga Mat Pro',
        costPrice: 180000,
        retailPrice: 350000,
        initialStock: 10,
        reorderPoint: 2,
        allowBackorder: false,
      },
    })
    expect(invRes.status()).toBe(201)
    const invBody = await invRes.json()
    inventoryItemId = invBody.data.id
    expect(invBody.data.currentStock).toBe(10)
    expect(invBody.data.status).toBe('ACTIVE')
  })

  test('2. Permission Gate: Restricted user without pos.write gets 403 Forbidden', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/pos/orders`, {
      headers: restrictedHeaders,
      data: {
        locationId,
        lines: [
          {
            inventoryItemId,
            itemType: 'RETAIL_PRODUCT',
            itemName: 'Yoga Mat Pro',
            unitPrice: 350000,
            quantity: 1,
          },
        ],
      },
    })
    expect(res.status()).toBe(403)
    const body = await res.json()
    expect(body.error).toMatch(/permission denied|forbidden/i)
  })

  test('3. Create POS Order: Add 2x Retail Products to Cart (OPEN)', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/pos/orders`, {
      headers: ownerHeaders,
      data: {
        locationId,
        customerId: 'cust_e2e_sarah',
        notes: 'In-store retail purchase',
        lines: [
          {
            offeringId: retailOfferingId,
            inventoryItemId,
            itemType: 'RETAIL_PRODUCT',
            itemName: 'Yoga Mat Pro',
            sku: 'SKU-MAT',
            unitPrice: 350000,
            quantity: 2,
            discountAmount: 0,
            taxAmount: 0,
          },
        ],
        idempotencyKey: `pos_req_${Date.now()}`,
      },
    })

    expect(res.status()).toBe(201)
    const body = await res.json()
    posOrderId = body.data.id
    firstOrderLineId = body.data.lines[0].id
    expect(body.data.status).toBe('OPEN')
    expect(Number(body.data.subtotalAmount)).toBe(700000)
    expect(Number(body.data.totalAmount)).toBe(700000)
    expect(body.data.version).toBe(1)
  })

  test('4. Issue Gift Card: Activate voucher with 500,000 VND stored liability', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/gift-cards`, {
      headers: ownerHeaders,
      data: {
        initialBalance: 500000,
        currency: 'VND',
        recipientName: 'Sarah Customer',
        notes: 'Birthday Gift Voucher',
      },
    })

    expect(res.status()).toBe(201)
    const body = await res.json()
    giftCardId = body.data.id
    giftCardCode = body.data.code
    expect(Number(body.data.initialBalance)).toBe(500000)
    expect(Number(body.data.currentBalance)).toBe(500000)
    expect(body.data.status).toBe('ACTIVE')
  })

  test('5. Multi-Tender Checkout: Pay 500k with Gift Card + 200k Cash -> COMPLETED', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/pos/orders/${posOrderId}/checkout`, {
      headers: ownerHeaders,
      data: {
        expectedVersion: 1,
        tenders: [
          {
            provider: 'GIFT_CARD',
            amount: 500000,
            giftCardCode,
          },
          {
            provider: 'CASH',
            amount: 200000,
            notes: 'Cash received at register',
          },
        ],
        idempotencyKey: `pos_chk_${Date.now()}`,
      },
    })

    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.data.status).toBe('COMPLETED')
    expect(body.data.version).toBe(2)
    expect(Number(body.data.paidAmount)).toBe(700000)
    expect(body.data.receiptSnapshot).toBeDefined()
    expect(body.data.payments.length).toBe(2)

    // Verify Gift Card balance became 0 and status REDEEMED
    const gcRes = await request.get(`${BASE_URL}/api/gift-cards/${giftCardId}`, {
      headers: ownerHeaders,
    })
    const gcBody = await gcRes.json()
    expect(Number(gcBody.data.currentBalance)).toBe(0)
    expect(gcBody.data.status).toBe('REDEEMED')

    // Verify Inventory deducted from 10 to 8
    const invRes = await request.get(`${BASE_URL}/api/inventory/${inventoryItemId}`, {
      headers: ownerHeaders,
    })
    const invBody = await invRes.json()
    expect(invBody.data.currentStock).toBe(8)
  })

  test('6. Concurrent Stock Deduction Race: Exactly 1 succeeds (200), 1 conflicts (409)', async ({ request }) => {
    // 6.1 Create item with 1 remaining stock
    const limitedInvRes = await request.post(`${BASE_URL}/api/inventory`, {
      headers: ownerHeaders,
      data: {
        locationId,
        sku: `SKU-RACE-${Date.now()}`,
        name: 'Limited Water Bottle',
        costPrice: 50000,
        retailPrice: 100000,
        initialStock: 1,
        allowBackorder: false,
      },
    })
    expect(limitedInvRes.status()).toBe(201)
    const limitedItem = (await limitedInvRes.json()).data

    // 6.2 Create two separate orders each wanting 1 item
    const [ord1Res, ord2Res] = await Promise.all([
      request.post(`${BASE_URL}/api/pos/orders`, {
        headers: ownerHeaders,
        data: {
          locationId,
          lines: [
            {
              inventoryItemId: limitedItem.id,
              itemType: 'RETAIL_PRODUCT',
              itemName: limitedItem.name,
              sku: limitedItem.sku,
              unitPrice: 100000,
              quantity: 1,
            },
          ],
        },
      }),
      request.post(`${BASE_URL}/api/pos/orders`, {
        headers: ownerHeaders,
        data: {
          locationId,
          lines: [
            {
              inventoryItemId: limitedItem.id,
              itemType: 'RETAIL_PRODUCT',
              itemName: limitedItem.name,
              sku: limitedItem.sku,
              unitPrice: 100000,
              quantity: 1,
            },
          ],
        },
      }),
    ])

    const ord1Id = (await ord1Res.json()).data.id
    const ord2Id = (await ord2Res.json()).data.id

    // 6.3 Simultaneous checkout race
    const [chk1, chk2] = await Promise.all([
      request.post(`${BASE_URL}/api/pos/orders/${ord1Id}/checkout`, {
        headers: ownerHeaders,
        data: {
          expectedVersion: 1,
          tenders: [{ provider: 'CASH', amount: 100000 }],
        },
      }),
      request.post(`${BASE_URL}/api/pos/orders/${ord2Id}/checkout`, {
        headers: ownerHeaders,
        data: {
          expectedVersion: 1,
          tenders: [{ provider: 'CASH', amount: 100000 }],
        },
      }),
    ])

    const statuses = [chk1.status(), chk2.status()].sort()
    expect(statuses[0]).toBe(200)
    expect([409, 422]).toContain(statuses[1])

    // Final stock must be exactly 0
    const finalInv = await (
      await request.get(`${BASE_URL}/api/inventory/${limitedItem.id}`, { headers: ownerHeaders })
    ).json()
    expect(finalInv.data.currentStock).toBe(0)
  })

  test('7. Gift Card Policy Invariant: Buying gift card using gift card tender is rejected (400)', async ({ request }) => {
    // Create new active gift card
    const cardRes = await request.post(`${BASE_URL}/api/gift-cards`, {
      headers: ownerHeaders,
      data: { initialBalance: 200000 },
    })
    const card = (await cardRes.json()).data

    // Create order with GIFT_CARD line item
    const orderRes = await request.post(`${BASE_URL}/api/pos/orders`, {
      headers: ownerHeaders,
      data: {
        locationId,
        lines: [
          {
            itemType: 'GIFT_CARD',
            itemName: 'Gift Voucher 200k',
            unitPrice: 200000,
            quantity: 1,
          },
        ],
      },
    })
    const orderId = (await orderRes.json()).data.id

    // Attempt checkout using gift card tender
    const chkRes = await request.post(`${BASE_URL}/api/pos/orders/${orderId}/checkout`, {
      headers: ownerHeaders,
      data: {
        expectedVersion: 1,
        tenders: [
          {
            provider: 'GIFT_CARD',
            amount: 200000,
            giftCardCode: card.code,
          },
        ],
      },
    })

    expect(chkRes.status()).toBe(400)
    const errBody = await chkRes.json()
    expect(errBody.error).toMatch(/Using a gift card to purchase another gift card is prohibited/i)
  })

  test('8. Partial Refund with Restock: Return 1x Yoga Mat (350k) -> PARTIALLY_REFUNDED', async ({ request }) => {
    const refRes = await request.post(`${BASE_URL}/api/pos/orders/${posOrderId}/refund`, {
      headers: ownerHeaders,
      data: {
        expectedVersion: 2,
        refundLines: [
          {
            orderLineId: firstOrderLineId,
            quantity: 1,
            restockToInventory: true,
          },
        ],
        refundTenders: [
          {
            provider: 'CASH',
            amount: 350000,
            notes: 'Cash refund given at counter',
          },
        ],
        reason: 'Customer returned 1 item in unopened condition',
      },
    })

    expect(refRes.status()).toBe(200)
    const body = await refRes.json()
    expect(body.data.status).toBe('PARTIALLY_REFUNDED')
    expect(Number(body.data.refundedAmount)).toBe(350000)
    expect(body.data.version).toBe(3)

    // Verify inventory restocked by 1 (8 -> 9)
    const invRes = await request.get(`${BASE_URL}/api/inventory/${inventoryItemId}`, {
      headers: ownerHeaders,
    })
    const invBody = await invRes.json()
    expect(invBody.data.currentStock).toBe(9)
  })

  test('9. Void Order: Cancel open draft transaction with audit reason (VOIDED)', async ({ request }) => {
    const createRes = await request.post(`${BASE_URL}/api/pos/orders`, {
      headers: ownerHeaders,
      data: {
        locationId,
        lines: [
          {
            inventoryItemId,
            itemType: 'RETAIL_PRODUCT',
            itemName: 'Yoga Mat Pro',
            unitPrice: 350000,
            quantity: 1,
          },
        ],
      },
    })
    const voidOrdId = (await createRes.json()).data.id

    const voidRes = await request.post(`${BASE_URL}/api/pos/orders/${voidOrdId}/void`, {
      headers: ownerHeaders,
      data: {
        expectedVersion: 1,
        reason: 'Cashier entered wrong customer account',
      },
    })

    expect(voidRes.status()).toBe(200)
    const voidBody = await voidRes.json()
    expect(voidBody.data.status).toBe('VOIDED')
    expect(voidBody.data.voidReason).toContain('Cashier entered wrong customer')
  })

  test('10. Tenant Isolation: Studio 2 cannot access Studio 1 POS order (404 Not Found)', async ({ request }) => {
    const res = await request.get(`${ORG_B_URL}/api/pos/orders/${posOrderId}`, {
      headers: orgBHeaders,
    })
    expect(res.status()).toBe(404)
  })
})
