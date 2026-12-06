import { describe, it, expect, beforeEach, vi } from 'vitest'
import { InventoryService } from '../src/inventory.service.ts'
import type { TenantContext } from '../src/types.ts'

const ctx: TenantContext = {
  organizationId: 'org_test_1',
  userId: 'usr_test_1',
  permissions: ['inventory.read', 'inventory.manage'],
}

describe('InventoryService Unit Tests', () => {
  let db: any
  let service: InventoryService

  beforeEach(() => {
    db = {
      location: {
        findFirst: vi.fn(),
      },
      inventoryItem: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      offering: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'off_1' }),
      },
      inventoryLedgerEntry: {
        create: vi.fn(),
        findUnique: vi.fn(),
      },
      $transaction: vi.fn((cb) => cb(db)),
    }
    service = new InventoryService(db)
  })

  it('creates inventory item with initial stock and ledger entry', async () => {
    db.location.findFirst.mockResolvedValue({ id: 'loc_1', status: 'ACTIVE', name: 'Main Studio' })
    db.inventoryItem.findUnique.mockResolvedValue(null)
    db.inventoryItem.create.mockResolvedValue({
      id: 'inv_1',
      organizationId: 'org_test_1',
      locationId: 'loc_1',
      sku: 'SKU-001',
      name: 'Yoga Mat',
      currentStock: 10,
      version: 1,
    })

    const item = await service.createInventoryItem(ctx, {
      locationId: 'loc_1',
      sku: 'SKU-001',
      name: 'Yoga Mat',
      initialStock: 10,
      costPrice: 100000,
      retailPrice: 200000,
    })

    expect(item.id).toBe('inv_1')
    expect(db.inventoryLedgerEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          movementType: 'PURCHASE_RECEIPT',
          quantityChange: 10,
          balanceAfter: 10,
        }),
      }),
    )
  })

  it('rejects duplicate SKU per location', async () => {
    db.location.findFirst.mockResolvedValue({ id: 'loc_1', status: 'ACTIVE', name: 'Main Studio' })
    db.inventoryItem.findUnique.mockResolvedValue({ id: 'inv_existing', sku: 'SKU-001' })

    await expect(
      service.createInventoryItem(ctx, {
        locationId: 'loc_1',
        sku: 'SKU-001',
        name: 'Yoga Mat',
      }),
    ).rejects.toThrow(/already exists/)
  })

  it('adjusts stock and creates ledger entry', async () => {
    db.inventoryItem.findFirst.mockResolvedValue({
      id: 'inv_1',
      organizationId: 'org_test_1',
      sku: 'SKU-001',
      currentStock: 10,
      status: 'ACTIVE',
      costPrice: 100000,
      allowBackorder: false,
    })
    db.inventoryItem.update.mockResolvedValue({
      id: 'inv_1',
      currentStock: 15,
      version: 2,
    })
    db.inventoryLedgerEntry.create.mockResolvedValue({
      id: 'ent_1',
      quantityChange: 5,
      balanceAfter: 15,
    })

    const res = await service.adjustStock(ctx, {
      inventoryItemId: 'inv_1',
      movementType: 'ADJUSTMENT_IN',
      quantityChange: 5,
      notes: 'Inventory count adjustment',
    })

    expect(res.item.currentStock).toBe(15)
  })

  it('throws InsufficientStockError when deduction exceeds stock without backorder', async () => {
    db.inventoryItem.findFirst.mockResolvedValue({
      id: 'inv_1',
      organizationId: 'org_test_1',
      sku: 'SKU-001',
      currentStock: 3,
      status: 'ACTIVE',
      allowBackorder: false,
    })

    await expect(
      service.adjustStock(ctx, {
        inventoryItemId: 'inv_1',
        movementType: 'ADJUSTMENT_OUT',
        quantityChange: -5,
      }),
    ).rejects.toThrow(/Insufficient stock/)
  })
})
