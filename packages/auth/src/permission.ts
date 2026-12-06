/**
 * packages/auth/src/permission.ts — Permission Engine
 *
 * Dùng bảng RolePermission (role, permissionKey) thay vì Better Auth RBAC.
 * Permission keys theo format: "{domain}.{action}"
 * Ví dụ: "student.read", "student.delete", "finance.refund"
 *
 * Xem ARCHITECTURE.md Section 5 và seed.ts cho danh sách permissions.
 */

import { prisma, platformPrisma, withTenantContext, type Role, type Prisma } from '@stuvin/db'
import { matchesScopedPermission } from './permission-match.ts'

interface IAsyncLocalStorage<T> {
  getStore(): T | undefined
  run<R>(store: T, fn: () => R): R
  enterWith(store: T): void
}

class BrowserFallbackStore<T> implements IAsyncLocalStorage<T> {
  private _store: T | undefined
  getStore(): T | undefined { return this._store }
  run<R>(store: T, fn: () => R): R {
    this._store = store
    try {
      return fn()
    } finally {
      this._store = undefined
    }
  }
  enterWith(store: T): void {
    this._store = store
  }
}

function resolveAsyncLocalStorageClass(): new <T>() => IAsyncLocalStorage<T> {
  try {
    if (typeof window === 'undefined' && typeof process !== 'undefined' && process.versions?.node) {
      // Use dynamic require via Function constructor to prevent bundlers (Turbopack, Webpack)
      // from attempting to bundle 'node:async_hooks' into browser/client chunks.
      const getModule = new Function('mod', 'return require(mod)')
      const asyncHooks = getModule('node:async_hooks')
      if (asyncHooks?.AsyncLocalStorage) {
        return asyncHooks.AsyncLocalStorage
      }
    }
  } catch {
    // Fall back to BrowserFallbackStore
  }
  return BrowserFallbackStore
}

const AsyncLocalStorageClass = resolveAsyncLocalStorageClass()

export class ForbiddenError extends Error {
  constructor(permissionKey: string) {
    super(`Permission denied: "${permissionKey}" required`)
    this.name = 'ForbiddenError'
  }
}

// ----------------------------------------------------------------
// Request-scoped permission memoization (AsyncLocalStorage)
// Prevents cross-request / cross-process stale permission bleed.
// Every HTTP request gets its own isolated store or queries the DB.
// ----------------------------------------------------------------
export const requestPermissionStore: IAsyncLocalStorage<Map<string, string[]>> = new AsyncLocalStorageClass<Map<string, string[]>>()
export const requestSubscriptionStatusStore: IAsyncLocalStorage<Map<string, string>> = new AsyncLocalStorageClass<Map<string, string>>()

export async function getAuthoritativeSubscriptionStatus(organizationId: string, transaction?: Prisma.TransactionClient): Promise<string> {
  const store = transaction ? undefined : requestSubscriptionStatusStore.getStore()
  if (store?.has(organizationId)) {
    return store.get(organizationId)!
  }

  try {
    const sub = await (transaction ?? platformPrisma).platformSubscription.findUnique({
      where: { organizationId },
      select: { status: true },
    })
    const status = (sub?.status ?? 'ACTIVE') as string
    store?.set(organizationId, status)
    return status
  } catch (error) {
    if (transaction) throw error
    return 'ACTIVE'
  }
}

export const SUSPENDED_ALLOWED_PERMISSION_PREFIXES = [
  'finance.',
  'billing.',
  'settings.export',
  'analytics.export',
  'audit.read',
  'data.export',
]

export function isPermittedUnderSuspension(permissionKey: string): boolean {
  return SUSPENDED_ALLOWED_PERMISSION_PREFIXES.some(
    prefix => permissionKey === prefix || permissionKey.startsWith(prefix),
  )
}

/**
 * Execute an async operation within an isolated request-scoped permission store.
 * Each HTTP request receives its own isolated store, preventing any cross-request
 * or cross-process permission bleed.
 */
export function runWithRequestPermissionScope<T>(fn: () => Promise<T>): Promise<T> {
  return requestPermissionStore.run(new Map(), () => {
    return requestSubscriptionStatusStore.run(new Map(), fn)
  })
}

function getCacheKey(userId: string, organizationId: string): string {
  return `${userId}:${organizationId}`
}

// ----------------------------------------------------------------
// Core functions & Role Architecture (Founder-Approved 4 Roles)
// ----------------------------------------------------------------

export type FounderStudioRole = 'ADMIN' | 'OPERATOR' | 'FRONT_DESK' | 'INSTRUCTOR'

export const DEFAULT_STUDIO_ROLES: FounderStudioRole[] = [
  'ADMIN',
  'OPERATOR',
  'FRONT_DESK',
  'INSTRUCTOR',
]

export const ALL_STUDIO_PERMISSIONS = [
  'student.read', 'student.write', 'student.delete',
  'customer.read', 'customer.write', 'customer.manage', 'customer.delete',
  'customer_document.read', 'customer_document.manage',
  'class.read', 'class.write', 'class.delete',
  'attendance.read', 'attendance.write', 'attendance.lock',
  'appointment.read', 'appointment.write', 'appointment.manage', 'appointment.delete',
  'appointment_resource.manage',
  'pos.read', 'pos.write', 'pos.manage', 'pos.refund',
  'inventory.read', 'inventory.manage',
  'gift_card.manage',
  'membership.read', 'membership.write', 'membership.delete',
  'team.read', 'team.write', 'team.manage',
  'marketing.read', 'marketing.write', 'marketing.manage',
  'community.read', 'community.write', 'community.manage',
  'media.read', 'media.write', 'media.manage',
  'inbox.read', 'inbox.reply', 'inbox.manage', 'inbox.internal_note', 'inbox.assign', 'inbox.redact', 'inbox.reconcile',
  'analytics.read', 'analytics.export',
  'payroll.view', 'payroll.process',
  'finance.read', 'finance.write', 'finance.refund',
  'org.settings.read', 'org.settings.write', 'org.settings.update',
  'org.members.manage',
  'org.apps.read', 'org.apps.manage',
  'audit.read', 'notification.read', 'notification.write',
  'offering.read', 'offering.manage',
  'pricing.read', 'pricing.manage',
  'lead.read', 'lead.write', 'lead.manage',
  'spot.manage',
  'location.read', 'location.manage',
  'room.read', 'room.manage',
  'spot_layout.read', 'spot_layout.manage',
  'roles.manage',
]

/**
 * Settings boundary permissions (exclusive to ADMIN by default).
 * OPERATOR = ADMIN - settings.*
 */
export const SETTINGS_PERMISSIONS = [
  '*',
  'org.admin',
  'org.settings.read',
  'org.settings.write',
  'org.settings.update',
  'org.members.manage',
  'org.apps.read',
  'org.apps.manage',
  'roles.manage',
  'team.manage',
  'appointment_resource.manage',
] as const

export function isSettingsPermission(permission: string): boolean {
  return (
    permission === '*' ||
    permission === 'org.admin' ||
    permission.startsWith('org.settings') ||
    permission.startsWith('org.apps') ||
    permission.startsWith('org.members') ||
    permission.startsWith('settings.') ||
    permission === 'roles.manage' ||
    permission === 'team.manage' ||
    permission === 'appointment_resource.manage'
  )
}

/**
 * ADMIN: Owner-equivalent.
 * Full permissions across the studio including Studio Settings.
 */
export const ADMIN_PERMISSIONS: string[] = [
  '*',
  'org.admin',
  ...ALL_STUDIO_PERMISSIONS,
]

/**
 * OPERATOR: Admin-equivalent for operational modules.
 * OPERATOR = ADMIN - settings.*
 * Explicitly includes: analytics, team (read/write), payroll, POS, marketing, customer, booking, classes, appointments, etc.
 * Excludes: Studio Settings (org.settings.*, org.apps.*, org.members.*, roles.manage, team.manage).
 */
export const OPERATOR_PERMISSIONS: string[] = ALL_STUDIO_PERMISSIONS.filter(
  (perm) => !isSettingsPermission(perm),
)

/**
 * FRONT_DESK: Default reception/operations preset.
 * Access to: customers, booking, check-in / attendance, appointments, POS, membership sales, inbox, schedule operations.
 * Excluded: Studio Settings and sensitive operations (payroll, finance refunds, high-level admin).
 */
export const FRONT_DESK_PERMISSIONS: string[] = [
  'customer.read', 'customer.write', 'customer.manage',
  'customer_document.read', 'customer_document.manage',
  'student.read', 'student.write',
  'class.read', 'class.write',
  'attendance.read', 'attendance.write',
  'appointment.read', 'appointment.write',
  'pos.read', 'pos.write',
  'inventory.read',
  'membership.read', 'membership.write',
  'inbox.read', 'inbox.reply', 'inbox.assign',
  'lead.read', 'lead.write',
  'offering.read',
  'pricing.read',
  'location.read',
  'room.read',
  'spot_layout.read',
  'notification.read',
]

/**
 * INSTRUCTOR: Teaching access preset on the same dashboard.
 * Access to: classes / schedules (read), appointments (read/write where relevant), attendance (read/write),
 * relevant customer/student information, offerings, notifications.
 * Decoupled from teaching capability (any staff with InstructorProfile can teach).
 */
export const INSTRUCTOR_PERMISSIONS: string[] = [
  'class.read',
  'appointment.read', 'appointment.write',
  'attendance.read', 'attendance.write',
  'customer.read',
  'student.read',
  'offering.read',
  'location.read',
  'room.read',
  'notification.read',
]

export const DEFAULT_ROLE_PERMISSIONS: Record<FounderStudioRole, string[]> = {
  ADMIN: ADMIN_PERMISSIONS,
  OPERATOR: OPERATOR_PERMISSIONS,
  FRONT_DESK: FRONT_DESK_PERMISSIONS,
  INSTRUCTOR: INSTRUCTOR_PERMISSIONS,
}

/**
 * Normalizes legacy or aliases to canonical FounderStudioRole
 */
export function normalizeStudioRole(rawRole: string): FounderStudioRole | string {
  const upper = rawRole ? rawRole.trim().toUpperCase() : ''
  if (upper === 'OWNER' || upper === 'ADMIN') return 'ADMIN'
  if (upper === 'OPERATOR' || upper === 'MANAGER') return 'OPERATOR'
  if (upper === 'FRONT_DESK' || upper === 'FRONTDESK' || upper === 'RECEPTIONIST' || upper === 'STAFF') return 'FRONT_DESK'
  if (upper === 'INSTRUCTOR' || upper === 'TEACHER') return 'INSTRUCTOR'
  return upper
}

/**
 * Lấy tất cả permission keys của một user trong một organization.
 * Lấy Role từ Membership → query RolePermission.
 */
export async function getUserPermissions(
  userId: string,
  organizationId: string,
  transaction?: Prisma.TransactionClient,
): Promise<string[]> {
  const cacheKey = getCacheKey(userId, organizationId)
  const reqStore = transaction ? undefined : requestPermissionStore.getStore()

  if (reqStore && reqStore.has(cacheKey)) {
    return [...reqStore.get(cacheKey)!]
  }

  let rawRole: string | null = null
  let customRoleId: string | null = null

  const inTenant = <T>(run: (tx: Prisma.TransactionClient) => Promise<T>) => transaction ? run(transaction) : withTenantContext(organizationId, run)
  const membership = await inTenant(async (tx) => {
    return tx.membership.findFirst({
      where: { userId, organizationId, deletedAt: null },
      select: { role: true, customRoleId: true },
    })
  })

  if (membership) {
    rawRole = membership.role
    customRoleId = membership.customRoleId
  }
  // Note: UserWorkspace is strictly LEGACY_ACTIVE_COMPATIBILITY for navigation only.
  // It MUST NOT independently grant Studio authorization (USERWORKSPACE_AUTHORIZATION_AUTHORITY = false).

  if (!rawRole) {
    const portalAccess = await inTenant(async (tx) => {
      return tx.customerPortalAccess.findFirst({
        where: {
          userId,
          organizationId,
          status: 'ACTIVE',
          deletedAt: null,
        },
        select: { id: true },
      })
    })

    if (portalAccess) {
      const customerPermissions = [
        'customer_portal.access',
        'customer_booking.create',
        'customer_booking.cancel',
      ]
      if (reqStore) reqStore.set(cacheKey, customerPermissions)
      return customerPermissions
    }

    if (reqStore) reqStore.set(cacheKey, [])
    return []
  }

  // Check organization-level role overrides or custom roles in organization.settings
  const org = await (transaction ?? prisma).organization.findUnique({
    where: { id: organizationId },
    select: { settings: true },
  })
  const settings = (org?.settings && typeof org.settings === 'object' ? org.settings : {}) as Record<string, any>

  // 1. If membership has a customRoleId (or custom role in rawRole), resolve custom role from organization.settings.customRoles
  const isBuiltInOrLegacyRole = [
    'ADMIN', 'OPERATOR', 'FRONT_DESK', 'INSTRUCTOR',
    'OWNER', 'MANAGER', 'RECEPTIONIST', 'TEACHER',
  ].includes(rawRole.toUpperCase())

  const targetCustomRoleId =
    customRoleId ||
    (settings.customRoleAssignments && settings.customRoleAssignments[userId]) ||
    (!isBuiltInOrLegacyRole ? rawRole : null)
  if (targetCustomRoleId) {
    const customRolesList = Array.isArray(settings.customRoles) ? settings.customRoles : []
    const customRole = customRolesList.find(
      (cr: any) => cr.id === targetCustomRoleId || cr.key === targetCustomRoleId || cr.slug === targetCustomRoleId,
    )
    if (customRole) {
      let resolvedKeys: string[] = []
      const validCatalog = new Set([...ALL_STUDIO_PERMISSIONS, ...SETTINGS_PERMISSIONS, '*'])
      if (Array.isArray(customRole.permissions) && customRole.permissions.length > 0) {
        resolvedKeys = (customRole.permissions as string[]).filter((p) => validCatalog.has(p))
      } else if (Array.isArray(customRole.grantedGroups) && customRole.grantedGroups.length > 0) {
        const grantedGroups: string[] = customRole.grantedGroups
        resolvedKeys = ALL_STUDIO_PERMISSIONS.filter((p) =>
          grantedGroups.some(
            (g) =>
              p.startsWith(g + '.') ||
              p === g ||
              (g === 'org.members' && p.startsWith('team.')) ||
              (g === 'finance' && p.startsWith('finance.')) ||
              (g === 'payroll' && p.startsWith('payroll.')),
          ),
        )
      }
      const keys = [...new Set(resolvedKeys)]
      if (reqStore) reqStore.set(cacheKey, keys)
      return keys
    }

    // FAIL-CLOSED INVARIANT:
    // If membership has a customRoleId assigned, but the role definition is missing or deleted,
    // NEVER fall back to membership.role! That would risk privilege escalation (e.g. base ADMIN
    // assigned a restrictive custom role suddenly regaining full ADMIN access).
    // Return empty permissions set (deny all).
    if (reqStore) reqStore.set(cacheKey, [])
    return []
  }

  const role = normalizeStudioRole(rawRole)

  if (role === 'ADMIN') {
    const keys = [...new Set(['*', 'org.admin', ...ALL_STUDIO_PERMISSIONS])]
    if (reqStore) reqStore.set(cacheKey, keys)
    return keys
  }

  if (settings.roleOverrides && Array.isArray(settings.roleOverrides[role])) {
    const grantedGroups: string[] = settings.roleOverrides[role]
    const keys = [...new Set(
      ALL_STUDIO_PERMISSIONS.filter((p) =>
        grantedGroups.some(
          (g) =>
            p.startsWith(g + '.') ||
            p === g ||
            (g === 'org.members' && p.startsWith('team.')) ||
            (g === 'finance' && p.startsWith('finance.')) ||
            (g === 'payroll' && p.startsWith('payroll.')),
        ),
      ),
    )]
    if (reqStore) reqStore.set(cacheKey, keys)
    return keys
  }

  // Query database role_permissions
  const rolePermissions = await (transaction ?? prisma).rolePermission.findMany({
    where: { role: role as Role },
    select: { permissionKey: true },
  })

  let keys: string[]
  if (rolePermissions.length > 0) {
    keys = rolePermissions.map((rp) => rp.permissionKey)
  } else if (DEFAULT_ROLE_PERMISSIONS[role as FounderStudioRole]) {
    keys = DEFAULT_ROLE_PERMISSIONS[role as FounderStudioRole]
  } else {
    keys = []
  }

  const result = [...new Set(keys)]
  if (reqStore) reqStore.set(cacheKey, result)
  return result
}

/**
 * Matches a granted permission against a required permission supporting:
 * 1. Global wildcards: '*', 'org.admin'
 * 2. 2-part legacy format: 'customer.read', 'finance.manage'
 * 3. 3-part scoped format: 'customer.read.workspace', 'attendance.write.class'
 * 4. Hierarchical action matching: 'manage' covers 'read', 'write', 'delete'
 */
export { matchesScopedPermission } from './permission-match.ts'

/**
 * Kiểm tra một permission key cụ thể hoặc scoped permission (resource.action.scope).
 */
export async function checkPermission(
  userId: string,
  organizationId: string,
  permissionKey: string,
  transaction?: Prisma.TransactionClient,
): Promise<boolean> {
  const permissions = await getUserPermissions(userId, organizationId, transaction)
  if (permissions.includes('*') || permissions.includes('org.admin')) {
    return true
  }

  return permissions.some((granted) => matchesScopedPermission(granted, permissionKey))
}

export async function checkScopedPermission(
  userId: string,
  organizationId: string,
  resource: string,
  action: string,
  scope: string = 'workspace',
): Promise<boolean> {
  const permissionKey = `${resource}.${action}.${scope}`
  return checkPermission(userId, organizationId, permissionKey)
}

/** Enforce subscription lifecycle only; callers must also authorize their actor. */
export async function requireSubscriptionPermission(
  organizationId: string,
  permissionKey: string,
  transaction?: Prisma.TransactionClient,
): Promise<void> {
  // 1. Authoritative subscription lifecycle check (protects against stale proxy/cache)
  const subStatus = await getAuthoritativeSubscriptionStatus(organizationId, transaction)
  const normalizedStatus = subStatus.toUpperCase()
  if (
    normalizedStatus === 'SUSPENDED' ||
    normalizedStatus === 'CANCELLED' ||
    normalizedStatus === 'TRIAL_EXPIRED' ||
    normalizedStatus === 'ARCHIVED'
  ) {
    if (!isPermittedUnderSuspension(permissionKey)) {
      throw new ForbiddenError(`Subscription lifecycle restricted: Studio is ${normalizedStatus}`)
    }
  }
}

/** Require both studio lifecycle access and the actor's current tenant permission. */
export async function requirePermission(
  userId: string,
  organizationId: string,
  permissionKey: string,
  transaction?: Prisma.TransactionClient,
): Promise<void> {
  await requireSubscriptionPermission(organizationId, permissionKey, transaction)
  // User RBAC remains mandatory after the lifecycle check.
  const has = await checkPermission(userId, organizationId, permissionKey, transaction)
  if (!has) {
    throw new ForbiddenError(permissionKey)
  }
}

/**
 * Invalidate permission cache khi membership thay đổi.
 * Xóa memoized entry trong request store hiện tại (nếu có).
 */
export function invalidatePermissionCache(
  userId?: string,
  organizationId?: string,
): void {
  const reqStore = requestPermissionStore.getStore()
  if (reqStore) {
    if (userId && organizationId) {
      reqStore.delete(getCacheKey(userId, organizationId))
    } else {
      reqStore.clear()
    }
  }
  const subStore = requestSubscriptionStatusStore.getStore()
  if (subStore) {
    if (organizationId) {
      subStore.delete(organizationId)
    } else {
      subStore.clear()
    }
  }
}

export function invalidateSubscriptionStatusCache(organizationId?: string): void {
  const subStore = requestSubscriptionStatusStore.getStore()
  if (subStore) {
    if (organizationId) {
      subStore.delete(organizationId)
    } else {
      subStore.clear()
    }
  }
}

/**
 * Subscriber Event Bus tự động xóa cache permission của user ngay lập tức
 * khi nhận các sự kiện: member.registered, member.revoked, invitation.accepted
 */
 
export function registerPermissionCacheSubscriber(eventBus: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- EventBus subscriber handler receives runtime events; cannot type more specifically without @stuvin/events dependency cycle
  subscribe(eventType: string, handler: (event: any) => Promise<void> | void): void
}): void {
  eventBus.subscribe('member.registered', (event) => {
    if (event.payload?.userId && event.organizationId) {
      invalidatePermissionCache(event.payload.userId, event.organizationId)
    }
  })

  eventBus.subscribe('member.revoked', (event) => {
    if (event.payload?.userId && event.organizationId) {
      invalidatePermissionCache(event.payload.userId, event.organizationId)
    }
  })

  eventBus.subscribe('member.role_changed', (event) => {
    if (event.payload?.userId && event.organizationId) {
      invalidatePermissionCache(event.payload.userId, event.organizationId)
    }
  })

  eventBus.subscribe('invitation.accepted', (event) => {
    if (event.payload?.userId && event.organizationId) {
      invalidatePermissionCache(event.payload.userId, event.organizationId)
    }
  })
}

// ----------------------------------------------------------------
// PermissionEngine interface — for dependency injection in domain packages
// Usage: constructor(private readonly permissionEngine: PermissionEngine)
// ----------------------------------------------------------------
export interface PermissionEngine {
  checkPermission(
    userId: string,
    organizationId: string,
    permissionKey: string,
  ): Promise<boolean>
  requirePermission(
    userId: string,
    organizationId: string,
    permissionKey: string,
  ): Promise<void>
  /** Shorthand: require(ctx, permKey) — ctx has userId + organizationId */
  require(
    ctx: { userId: string; organizationId: string },
    permissionKey: string,
  ): Promise<void>
}
