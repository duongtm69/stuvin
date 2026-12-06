/**
 * apps/web/lib/tenant.ts — Tenant Context Reader
 *
 * Đọc tenant context từ headers được inject bởi middleware.ts.
 * Dùng trong Server Components, Server Actions, Route Handlers.
 *
 * KHÔNG query DB — middleware đã làm rồi.
 */

import { headers } from 'next/headers'
import { requirePermission } from '@stuvin/auth'

export interface TenantContext {
  organizationId: string
  slug: string
  name: string
  timezone: string
  currency: string
  planTier: string
  subscriptionStatus?: string
}

/**
 * Đọc tenant context từ request headers.
 * Trả về null nếu request từ root domain (marketing page).
 */
export async function getTenantContext(): Promise<TenantContext | null> {
  const headersList = await headers()

  const organizationId = headersList.get('x-org-id')
  if (!organizationId) return null

  return {
    organizationId,
    slug: headersList.get('x-org-slug') ?? '',
    name: (() => {
      const raw = headersList.get('x-org-name') ?? ''
      try {
        return decodeURIComponent(raw)
      } catch {
        return raw
      }
    })(),
    timezone: headersList.get('x-org-timezone') ?? 'Asia/Ho_Chi_Minh',
    currency: headersList.get('x-org-currency') ?? 'VND',
    planTier: headersList.get('x-org-plan') ?? 'FREE',
    subscriptionStatus: headersList.get('x-org-sub-status') ?? 'ACTIVE',
  }
}


/**
 * Require tenant context — throw nếu không có.
 * Dùng trong các trang chỉ accessible từ subdomain.
 */
export async function requireTenant(): Promise<TenantContext> {
  const ctx = await getTenantContext()
  if (!ctx) {
    throw new Error(
      'Tenant context required but not found. ' +
      'This page must be accessed via a subdomain (e.g., studio1.stuvin.com)',
    )
  }
  return ctx
}

// ----------------------------------------------------------------
// Multi-permission check (require ALL)
// ----------------------------------------------------------------

/**
 * requireAllPermissions — require user to have EVERY permission in the list.
 * Throws ForbiddenError at the first missing permission.
 * Used for cross-domain endpoints (e.g., /api/students/:id/enrollments
 * requires both student.read AND class.read).
 */
export async function requireAllPermissions(
  userId: string,
  organizationId: string,
  keys: string[],
): Promise<void> {
  for (const key of keys) {
    await requirePermission(userId, organizationId, key)
  }
}
