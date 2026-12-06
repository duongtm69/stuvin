import { describe, it, expect, vi, beforeEach } from 'vitest'
import { InventoryService } from '@stuvin/pos'
import type { TenantContext } from '@stuvin/pos'

describe('POS Create Product Parity', () => {
  let mockPrisma: any
  let service: InventoryService

  beforeEach(() => {
    mockPrisma = {
      $transaction: vi.fn(async (cb: any) => {
        return cb(mockPrisma)
      }),
      location: {
        findFirst: vi.fn(),
      },
      inventoryLedgerEntry: {
        create: vi.fn(),
      },
      inventoryItem: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        findMany: vi.fn(),
      },
      offering: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn(),
        update: vi.fn(),
      },
    }
    service = new InventoryService(mockPrisma as any)
  })

  it('creates an inventory item and linked offering with all STUVIN parity fields', async () => {
    const ctx: TenantContext = {
      organizationId: 'org-123',
      userId: 'user-123',
      roles: ['OWNER'],
      permissions: ['inventory.manage'],
    }

    const input = {
      locationId: 'loc-1',
      name: 'Custom hat',
      description: 'Official studio trucker hat',
      sku: 'HAT-001',
      barcode: '123456789012',
      costPrice: 15,
      retailPrice: 25,
      initialStock: 50,
      imageUrl: 'https://images.example.com/hat.jpg',
      category: 'Apparel',
      displayInOnlineStore: true,
      allowShipping: true,
      taxRate: 8.5,
      manageInventoryPerLocation: true,
      supplier: 'Acme Apparel Co.',
      tags: ['Merch', 'Summer', 'Hat'],
    }

    mockPrisma.location.findFirst.mockResolvedValue({
      id: 'loc-1',
      organizationId: 'org-123',
    })

    mockPrisma.inventoryItem.findUnique.mockResolvedValue(null)

    mockPrisma.offering.create.mockResolvedValue({
      id: 'off-1',
      organizationId: 'org-123',
      name: input.name,
      price: input.retailPrice,
      type: 'RETAIL_PRODUCT',
    })

    mockPrisma.inventoryItem.create.mockResolvedValue({
      id: 'item-1',
      organizationId: 'org-123',
      locationId: 'loc-1',
      offeringId: 'off-1',
      sku: input.sku,
      barcode: input.barcode,
      costPrice: input.costPrice,
      retailPrice: input.retailPrice,
      currentStock: 50,
      imageUrl: input.imageUrl,
      category: input.category,
      displayInOnlineStore: input.displayInOnlineStore,
      allowShipping: input.allowShipping,
      taxRate: input.taxRate,
      manageInventoryPerLocation: input.manageInventoryPerLocation,
      supplier: input.supplier,
      tags: input.tags,
      isActive: true,
    })

    const result = await service.createInventoryItem(ctx, input as any)

    expect(mockPrisma.location.findFirst).toHaveBeenCalledWith({
      where: { id: 'loc-1', organizationId: 'org-123', deletedAt: null },
    })

    expect(mockPrisma.offering.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-123',
        name: 'Custom hat',
        description: 'Official studio trucker hat',
        type: 'RETAIL_PRODUCT',
        status: 'ACTIVE',
        prices: {
          create: expect.objectContaining({
            organizationId: 'org-123',
            amount: 25,
            currency: 'VND',
            pricingModel: 'FLAT_FEE',
            status: 'ACTIVE',
          }),
        },
      }),
    })

    expect(mockPrisma.inventoryItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-123',
        locationId: 'loc-1',
        offeringId: 'off-1',
        sku: 'HAT-001',
        barcode: '123456789012',
        costPrice: 15,
        retailPrice: 25,
        currentStock: 50,
        imageUrl: 'https://images.example.com/hat.jpg',
        category: 'Apparel',
        displayInOnlineStore: true,
        allowShipping: true,
        taxRate: 8.5,
        manageInventoryPerLocation: true,
        supplier: 'Acme Apparel Co.',
        tags: ['Merch', 'Summer', 'Hat'],
      }),
    })

    expect(result.id).toBe('item-1')
    expect(result.tags).toEqual(['Merch', 'Summer', 'Hat'])
    expect(result.category).toBe('Apparel')
    expect(result.displayInOnlineStore).toBe(true)
  })

  it('updates an inventory item with STUVIN fields', async () => {
    const ctx: TenantContext = {
      organizationId: 'org-123',
      userId: 'user-123',
      roles: ['OWNER'],
      permissions: ['inventory.manage'],
    }

    mockPrisma.inventoryItem.findFirst.mockResolvedValue({
      id: 'item-1',
      organizationId: 'org-123',
      version: 1,
    })

    mockPrisma.inventoryItem.update.mockResolvedValue({
      id: 'item-1',
      organizationId: 'org-123',
      category: 'Footwear',
      supplier: 'Nike Direct',
      taxRate: 10,
      tags: ['Shoes', 'Sale'],
      version: 2,
    })

    const result = await service.updateInventoryItem(ctx, 'item-1', {
      category: 'Footwear',
      supplier: 'Nike Direct',
      taxRate: 10,
      tags: ['Shoes', 'Sale'],
    })

    expect(mockPrisma.inventoryItem.update).toHaveBeenCalledWith({
      where: { id: 'item-1' },
      data: expect.objectContaining({
        category: 'Footwear',
        supplier: 'Nike Direct',
        taxRate: 10,
        tags: ['Shoes', 'Sale'],
      }),
    })

    expect(result.category).toBe('Footwear')
    expect(result.supplier).toBe('Nike Direct')
  })
})
