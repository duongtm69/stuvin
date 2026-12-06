import { ForbiddenError } from '@stuvin/auth'
import type { TenantContext } from './types.ts'

export class PosPolicies {
  static assertCanReadPos(ctx: TenantContext): void {
    this.assertPermission(ctx, 'pos.read')
  }

  static assertCanWritePos(ctx: TenantContext): void {
    this.assertPermission(ctx, 'pos.write')
  }

  static assertCanRefundPos(ctx: TenantContext): void {
    this.assertPermission(ctx, 'pos.refund')
  }

  static assertCanReadInventory(ctx: TenantContext): void {
    this.assertPermission(ctx, 'inventory.read')
  }

  static assertCanManageInventory(ctx: TenantContext): void {
    this.assertPermission(ctx, 'inventory.manage')
  }

  static assertCanManageGiftCards(ctx: TenantContext): void {
    this.assertPermission(ctx, 'gift_card.manage')
  }

  private static assertPermission(ctx: TenantContext, permission: string): void {
    if (!ctx || !Array.isArray(ctx.permissions)) throw new ForbiddenError(permission)
    const hasWildcard = ctx.permissions.includes('*') || ctx.permissions.includes('org.admin')
    if (hasWildcard) {
      return
    }

    if (!ctx.permissions.includes(permission)) {
      throw new ForbiddenError(permission)
    }
  }
}
