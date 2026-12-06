import { withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import {
  type TenantContext,
  type CreateInventoryItemInput,
  type UpdateInventoryItemInput,
  type AdjustStockInput,
  type ListInventoryItemsFilter,
  PosNotFoundError,
  PosConcurrencyError,
  InsufficientStockError,
  PosDomainError,
} from './types.ts'
import { PosPolicies } from './policies.ts'

export class InventoryService {
  constructor(private readonly db: TenantPrismaClient) {}

  async createInventoryItem(ctx: TenantContext, input: CreateInventoryItemInput) {
    PosPolicies.assertCanManageInventory(ctx)

    return await this.db.$transaction(async (tx) => {
      await (tx as unknown as { $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<unknown> }).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)

      // Validate location
      const location = await tx.location.findFirst({
        where: { id: input.locationId, organizationId: ctx.organizationId, deletedAt: null },
      })
      if (!location) {
        throw new PosNotFoundError('Location', input.locationId)
      }

      // Check SKU uniqueness per location
      const existing = await tx.inventoryItem.findUnique({
        where: {
          organizationId_locationId_sku: {
            organizationId: ctx.organizationId,
            locationId: input.locationId,
            sku: input.sku.trim(),
          },
        },
      })
      if (existing) {
        throw new PosDomainError(`SKU "${input.sku}" already exists at this location`, 'DUPLICATE_SKU', 409)
      }

      const initialStock = input.initialStock ?? 0
      if (initialStock < 0 && !input.allowBackorder) {
        throw new PosDomainError('Initial stock cannot be negative', 'INVALID_INITIAL_STOCK', 400)
      }

      let offeringId = input.offeringId ?? null
      if (!offeringId) {
        const existingOffering = await tx.offering.findUnique({
          where: { organizationId_name: { organizationId: ctx.organizationId, name: input.name.trim() } },
          select: { id: true, type: true },
        })
        if (existingOffering) {
          if (existingOffering.type !== 'RETAIL_PRODUCT') {
            throw new PosDomainError(`Offering name "${input.name}" belongs to another product type`, 'OFFERING_NAME_CONFLICT', 409)
          }
          offeringId = existingOffering.id
        } else {
          const off = await tx.offering.create({
            data: {
              organizationId: ctx.organizationId,
              name: input.name.trim(),
              description: input.description?.trim() ?? null,
              type: 'RETAIL_PRODUCT',
              status: 'ACTIVE',
              prices: {
                create: {
                  organizationId: ctx.organizationId,
                  amount: input.retailPrice ?? 0,
                  currency: 'VND',
                  pricingModel: 'FLAT_FEE',
                  status: 'ACTIVE',
                  effectiveFrom: new Date(),
                },
              },
            },
          })
          offeringId = off.id
        }
      }

      const item = await tx.inventoryItem.create({
        data: {
          organizationId: ctx.organizationId,
          locationId: input.locationId,
          offeringId,
          sku: input.sku.trim(),
          barcode: input.barcode?.trim() ?? null,
          name: input.name.trim(),
          unit: input.unit ?? 'cái',
          costPrice: input.costPrice ?? 0,
          retailPrice: input.retailPrice ?? 0,
          currentStock: initialStock,
          reorderPoint: input.reorderPoint ?? 0,
          allowBackorder: input.allowBackorder ?? false,
          imageUrl: input.imageUrl ?? null,
          category: input.category?.trim() ?? null,
          displayInOnlineStore: input.displayInOnlineStore ?? false,
          allowShipping: input.allowShipping ?? false,
          taxRate: input.taxRate ?? 0,
          manageInventoryPerLocation: input.manageInventoryPerLocation ?? false,
          supplier: input.supplier?.trim() ?? null,
          tags: input.tags ?? [],
          status: 'ACTIVE',
          version: 1,
        },
      })

      if (initialStock > 0) {
        await tx.inventoryLedgerEntry.create({
          data: {
            organizationId: ctx.organizationId,
            inventoryItemId: item.id,
            movementType: 'PURCHASE_RECEIPT',
            quantityChange: initialStock,
            balanceAfter: initialStock,
            unitCost: input.costPrice ?? 0,
            totalCost: (input.costPrice ?? 0) * initialStock,
            referenceType: 'INITIAL_STOCK',
            referenceId: item.id,
            notes: 'Initial stock on creation',
            performedBy: ctx.userId,
          },
        })
      }

      return item
    })
  }

  async updateInventoryItem(ctx: TenantContext, id: string, input: UpdateInventoryItemInput) {
    PosPolicies.assertCanManageInventory(ctx)

    return await this.db.$transaction(async (tx) => {
      await (tx as unknown as { $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<unknown> }).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)
      const lockKey = `org:${ctx.organizationId}:inventory:${id}`
      if ('$executeRaw' in tx && typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
      }

      const existing = await tx.inventoryItem.findFirst({
        where: { id, organizationId: ctx.organizationId, deletedAt: null },
      })
      if (!existing) {
        throw new PosNotFoundError('InventoryItem', id)
      }

      if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
        throw new PosConcurrencyError(`Version conflict for InventoryItem "${id}". Expected ${input.expectedVersion}, found ${existing.version}`)
      }

      const updateData: Record<string, unknown> = {
        version: { increment: 1 },
      }
      if (input.name !== undefined) updateData.name = input.name.trim()
      if (input.barcode !== undefined) updateData.barcode = input.barcode.trim()
      if (input.unit !== undefined) updateData.unit = input.unit
      if (input.costPrice !== undefined) updateData.costPrice = input.costPrice
      if (input.retailPrice !== undefined) updateData.retailPrice = input.retailPrice
      if (input.reorderPoint !== undefined) updateData.reorderPoint = input.reorderPoint
      if (input.allowBackorder !== undefined) updateData.allowBackorder = input.allowBackorder
      if (input.imageUrl !== undefined) updateData.imageUrl = input.imageUrl
      if (input.category !== undefined) updateData.category = input.category.trim()
      if (input.displayInOnlineStore !== undefined) updateData.displayInOnlineStore = input.displayInOnlineStore
      if (input.allowShipping !== undefined) updateData.allowShipping = input.allowShipping
      if (input.taxRate !== undefined) updateData.taxRate = input.taxRate
      if (input.manageInventoryPerLocation !== undefined) updateData.manageInventoryPerLocation = input.manageInventoryPerLocation
      if (input.supplier !== undefined) updateData.supplier = input.supplier.trim()
      if (input.tags !== undefined) updateData.tags = input.tags
      if (input.status !== undefined) updateData.status = input.status

      return await tx.inventoryItem.update({
        where: { id },
        data: updateData as never,
      })
    })
  }

  async adjustStock(ctx: TenantContext, input: AdjustStockInput) {
    PosPolicies.assertCanManageInventory(ctx)

    if (input.quantityChange === 0) {
      throw new PosDomainError('Stock adjustment quantity cannot be zero', 'INVALID_QUANTITY_CHANGE', 400)
    }

    return await this.db.$transaction(async (tx) => {
      await (tx as unknown as { $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<unknown> }).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)
      // Advisory transaction lock
      const lockKey = `org:${ctx.organizationId}:inventory:${input.inventoryItemId}`
      if ('$executeRaw' in tx && typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
      }

      const item = await tx.inventoryItem.findFirst({
        where: { id: input.inventoryItemId, organizationId: ctx.organizationId, deletedAt: null },
      })
      if (!item) {
        throw new PosNotFoundError('InventoryItem', input.inventoryItemId)
      }
      if (item.status !== 'ACTIVE') {
        throw new PosDomainError(`Cannot adjust stock for non-active inventory item "${item.name}" (status: ${item.status})`, 'ITEM_INACTIVE', 400)
      }

      const newBalance = item.currentStock + input.quantityChange
      if (newBalance < 0 && !item.allowBackorder) {
        throw new InsufficientStockError(item.sku, Math.abs(input.quantityChange), item.currentStock)
      }

      // Check idempotency if key provided
      if (input.idempotencyKey) {
        const existingEntry = await tx.inventoryLedgerEntry.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        })
        if (existingEntry) {
          return { item, entry: existingEntry }
        }
      }

      const entry = await tx.inventoryLedgerEntry.create({
        data: {
          organizationId: ctx.organizationId,
          inventoryItemId: item.id,
          movementType: input.movementType,
          quantityChange: input.quantityChange,
          balanceAfter: newBalance,
          unitCost: input.unitCost ?? item.costPrice,
          totalCost: input.unitCost ? Number(input.unitCost) * Math.abs(input.quantityChange) : null,
          referenceType: input.referenceType ?? 'MANUAL_ADJUSTMENT',
          referenceId: input.referenceId ?? null,
          notes: input.notes ?? null,
          idempotencyKey: input.idempotencyKey ?? null,
          performedBy: ctx.userId,
        },
      })

      const updatedItem = await tx.inventoryItem.update({
        where: { id: item.id },
        data: {
          currentStock: newBalance,
          version: { increment: 1 },
        },
      })

      return { item: updatedItem, entry }
    })
  }

  async getInventoryItem(ctx: TenantContext, id: string) {
    PosPolicies.assertCanReadInventory(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      const item = await tx.inventoryItem.findFirst({
        where: { id, organizationId: ctx.organizationId, deletedAt: null },
        include: {
          location: { select: { id: true, name: true } },
          offering: { select: { id: true, name: true, type: true } },
          ledgerEntries: {
            orderBy: { createdAt: 'desc' },
            take: 50,
          },
        },
      })
      if (!item) {
        throw new PosNotFoundError('InventoryItem', id)
      }
      return item
    })
  }

  async listInventoryItems(ctx: TenantContext, filter: ListInventoryItemsFilter = {}) {
    PosPolicies.assertCanReadInventory(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      const where: Record<string, unknown> = {
        organizationId: ctx.organizationId,
        deletedAt: null,
      }

      if (filter.locationId) {
        where.locationId = filter.locationId
      }

      if (filter.status) {
        where.status = filter.status
      }

      if (filter.search) {
        where.OR = [
          { name: { contains: filter.search, mode: 'insensitive' } },
          { sku: { contains: filter.search, mode: 'insensitive' } },
          { barcode: { contains: filter.search, mode: 'insensitive' } },
        ]
      }

      const items = await tx.inventoryItem.findMany({
        where,
        include: {
          location: { select: { id: true, name: true, code: true } },
          offering: { select: { id: true, name: true, type: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: filter.limit ?? 50,
        skip: filter.offset ?? 0,
      })

      if (filter.lowStockOnly) {
        return items.filter((item) => item.currentStock <= item.reorderPoint)
      }

      return items
    })
  }
}
