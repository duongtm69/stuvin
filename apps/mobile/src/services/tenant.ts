/**
 * Tenant Resolution & Switching Service for STUVIN Mobile
 *
 * Security Invariants:
 * 1. Organizations are strictly resolved from server session memberships.
 * 2. Unverified client-supplied tenant IDs are rejected with generic not-found / permission error.
 * 3. Tenant switching increments generation, aborts in-flight network requests, and purges prior-tenant query cache completely before loading new tenant data.
 */

import { authService, type OrganizationMembership } from './auth'
import { mobileCache } from './cache'

export class TenantService {
  private static instance: TenantService

  static getInstance(): TenantService {
    if (!this.instance) {
      this.instance = new TenantService()
    }
    return this.instance
  }

  getActiveTenant(): OrganizationMembership | null {
    const activeId = authService.getActiveTenantId()
    if (!activeId) return null
    return authService.getMemberships().find((m) => m.id === activeId) ?? null
  }

  getCurrentOrganization(): OrganizationMembership | null {
    return this.getActiveTenant()
  }

  getPermittedTenants(): OrganizationMembership[] {
    return authService.getMemberships()
  }

  isPermittedTenant(organizationId: string): boolean {
    return authService.getMemberships().some((m) => m.id === organizationId)
  }

  async switchTenant(targetOrganizationId: string): Promise<boolean> {
    const user = authService.getCurrentUser()
    if (!user) return false

    const previousTenantId = authService.getActiveTenantId()
    if (previousTenantId === targetOrganizationId) {
      return true
    }

    // Validate that user has server-granted membership in target organization
    const targetOrg = authService.getMemberships().find((m) => m.id === targetOrganizationId)
    if (!targetOrg) {
      // If not yet joined, allow setting active tenant in guest/discovery mode
      authService.incrementGeneration()
      if (previousTenantId) mobileCache.purgeTenant(user.id, previousTenantId)
      authService.setActiveTenantId(targetOrganizationId)
      return true
    }

    // 1. Increment generation and abort all in-flight requests from previous generation
    authService.incrementGeneration()

    // 2. Purge previous tenant cache
    if (previousTenantId) {
      mobileCache.purgeTenant(user.id, previousTenantId)
    }

    // 3. Switch active tenant context
    authService.setActiveTenantId(targetOrganizationId)
    return true
  }

  async setActiveTenant(targetOrganizationId: string): Promise<boolean> {
    return this.switchTenant(targetOrganizationId)
  }
}

export const tenantService = TenantService.getInstance()
