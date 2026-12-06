/**
 * packages/auth/tests/permission-cache.test.ts
 *
 * Test: Permission cache invalidation on role change event (member.role_changed).
 * Verifies that role changes invalidate the cache instantly via Event Bus subscriber.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  checkPermission,
  invalidatePermissionCache,
  registerPermissionCacheSubscriber,
  requestPermissionStore,
} from '../src/permission'
import { EventBus } from '@stuvin/events'
import { prisma, withTenantContext } from '@stuvin/db'

const { mockPrisma } = vi.hoisted(() => {
  const mockPrisma = {
    membership: {
      findFirst: vi.fn(),
    },
    rolePermission: {
      findMany: vi.fn(),
    },
    organization: {
      findUnique: vi.fn().mockResolvedValue(null),
    },
  }
  return { mockPrisma }
})

vi.mock('@stuvin/db', () => {
  return {
    prisma: mockPrisma,
    withTenantContext: vi.fn(async (_orgId: string, fn: any) => fn(mockPrisma)),
  }
})

describe('Permission Cache & Event Bus Invalidation', () => {
  const userId = 'user_admin_123'
  const organizationId = 'org_studio1_123'
  let eventBus: EventBus

  beforeEach(() => {
    vi.clearAllMocks()
    requestPermissionStore.enterWith(new Map())
    invalidatePermissionCache(userId, organizationId)
    eventBus = new EventBus()
    registerPermissionCacheSubscriber(eventBus)
  })

  it('instantly invalidates permission cache when member.role_changed event is published', async () => {
    // 1. Setup mock: user is ADMIN with student.delete permission
    vi.mocked(prisma.membership.findFirst).mockResolvedValue({
      role: 'ADMIN',
    } as any)

    vi.mocked(prisma.rolePermission.findMany).mockResolvedValue([
      { permissionKey: 'student.read' },
      { permissionKey: 'student.write' },
      { permissionKey: 'student.delete' },
    ] as any)

    // First check: user has student.delete -> returns true and caches
    const initialCheck = await checkPermission(userId, organizationId, 'student.delete')
    expect(initialCheck).toBe(true)
    expect(prisma.membership.findFirst).toHaveBeenCalledTimes(1)

    // 2. Owner downgrades user role from ADMIN to TEACHER (lacks student.delete)
    vi.mocked(prisma.membership.findFirst).mockResolvedValue({
      role: 'TEACHER',
    } as any)

    vi.mocked(prisma.rolePermission.findMany).mockResolvedValue([
      { permissionKey: 'student.read' },
      { permissionKey: 'attendance.read' },
    ] as any)

    // Before event: checkPermission returns cached value (true)
    const cachedCheck = await checkPermission(userId, organizationId, 'student.delete')
    expect(cachedCheck).toBe(true)
    expect(prisma.membership.findFirst).toHaveBeenCalledTimes(1) // Still 1 (cached!)

    // 3. Publish member.role_changed event on Event Bus
    await eventBus.publish({
      type: 'member.role_changed',
      organizationId,
      actorId: 'owner_user_1',
      timestamp: new Date(),
      payload: {
        userId,
        oldRole: 'ADMIN',
        newRole: 'TEACHER',
        changedBy: 'owner_user_1',
      },
    })

    // 4. After event: cache is invalidated! Next checkPermission queries DB and returns false
    const postEventCheck = await checkPermission(userId, organizationId, 'student.delete')
    expect(postEventCheck).toBe(false)
    expect(prisma.membership.findFirst).toHaveBeenCalledTimes(2) // Re-queried DB!
  })

  it('does not bypass tenant context when the membership lookup fails', async () => {
    vi.mocked(withTenantContext).mockRejectedValueOnce(new Error('RLS context unavailable'))

    await expect(checkPermission(userId, organizationId, 'finance.read')).rejects.toThrow('RLS context unavailable')
    expect(prisma.membership.findFirst).not.toHaveBeenCalled()
  })
})
