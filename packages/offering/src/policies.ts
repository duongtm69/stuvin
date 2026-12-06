import { requirePermission } from '@stuvin/auth'
import type { TenantContext } from './types'

export const OfferingPolicies = {
  canRead: async (ctx: TenantContext) => {
    return requirePermission(ctx.userId, ctx.organizationId, 'offering.read')
  },
  canManage: async (ctx: TenantContext) => {
    return requirePermission(ctx.userId, ctx.organizationId, 'offering.manage')
  },
}

export const PricingPolicies = {
  canRead: async (ctx: TenantContext) => {
    return requirePermission(ctx.userId, ctx.organizationId, 'pricing.read')
  },
  canManage: async (ctx: TenantContext) => {
    return requirePermission(ctx.userId, ctx.organizationId, 'pricing.manage')
  },
}
