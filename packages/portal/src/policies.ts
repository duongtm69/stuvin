import { PortalAccessDeniedError, type TenantContext } from './types.ts'

function hasWildcard(ctx: TenantContext): boolean {
  return ctx.permissions.includes('*') || ctx.permissions.includes('org.admin')
}

export function assertCanAccessPortal(ctx: TenantContext): void {
  if (hasWildcard(ctx) || ctx.permissions.includes('customer_portal.access') || ctx.permissions.includes('customer.read')) {
    return
  }
  throw new PortalAccessDeniedError('Permission denied: "customer_portal.access" required')
}

export function assertCanCreateBooking(ctx: TenantContext): void {
  if (hasWildcard(ctx) || ctx.permissions.includes('customer_booking.create') || ctx.permissions.includes('class.write')) {
    return
  }
  throw new PortalAccessDeniedError('Permission denied: "customer_booking.create" required')
}

export function assertCanCancelBooking(ctx: TenantContext): void {
  if (hasWildcard(ctx) || ctx.permissions.includes('customer_booking.cancel') || ctx.permissions.includes('class.write')) {
    return
  }
  throw new PortalAccessDeniedError('Permission denied: "customer_booking.cancel" required')
}

export function canSettlePayments(ctx: TenantContext): boolean {
  if (hasWildcard(ctx)) {
    return true
  }
  if (ctx.role === 'OWNER' || ctx.role === 'ADMIN') {
    return true
  }
  return ctx.permissions.includes('finance.write') || ctx.permissions.includes('finance.manual_confirm')
}
