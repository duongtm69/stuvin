import { requirePermission, ForbiddenError } from '@stuvin/auth'
import type { TenantContext } from './appointment.types.ts'

export const AppointmentPolicies = {
  canRead: async (ctx: TenantContext) => {
    if (ctx.permissions) {
      if (ctx.permissions.includes('*') || ctx.permissions.includes('org.admin') || ctx.permissions.includes('appointment.read')) {
        return
      }
      throw new ForbiddenError('appointment.read')
    }
    return requirePermission(ctx.userId, ctx.organizationId, 'appointment.read')
  },
  canManage: async (ctx: TenantContext) => {
    if (ctx.permissions) {
      if (ctx.permissions.includes('*') || ctx.permissions.includes('org.admin') || ctx.permissions.includes('appointment.manage')) {
        return
      }
      throw new ForbiddenError('appointment.manage')
    }
    return requirePermission(ctx.userId, ctx.organizationId, 'appointment.manage')
  },
}

export const ResourcePolicies = {
  canRead: async (ctx: TenantContext) => {
    if (ctx.permissions) {
      if (ctx.permissions.includes('*') || ctx.permissions.includes('org.admin') || ctx.permissions.includes('appointment.read')) {
        return
      }
      throw new ForbiddenError('appointment.read')
    }
    return requirePermission(ctx.userId, ctx.organizationId, 'appointment.read')
  },
  canManage: async (ctx: TenantContext) => {
    if (ctx.permissions) {
      if (ctx.permissions.includes('*') || ctx.permissions.includes('org.admin') || ctx.permissions.includes('appointment_resource.manage')) {
        return
      }
      throw new ForbiddenError('appointment_resource.manage')
    }
    return requirePermission(ctx.userId, ctx.organizationId, 'appointment_resource.manage')
  },
}
