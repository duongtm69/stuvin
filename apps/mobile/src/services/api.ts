/**
 * Mobile API Client Integration
 *
 * Configures @stuvin/api-client with secure storage token injection,
 * tenant context headers, and single-flight 401 refresh handlers.
 */

import { createApiClient, type ApiClient } from '@stuvin/api-client'
import { env } from '../config/env'
import { secureStorage } from './storage'
import { authService } from './auth'
import { nativeSessionCookie } from './native-auth-transport'
import { nativeTenantOrigin } from './tenant-origin'

export const mobileApiClient: ApiClient = createApiClient({
  baseUrl: env.API_BASE_URL,
  credentials: 'omit',
  timeoutMs: 12_000,
  getContextVersion: () => `${authService.getActiveGeneration()}:${authService.getActiveTenantId() ?? ''}`,
  getSignal: () => authService.getAbortSignal(),
  getBaseUrl: () => {
    const tenant = authService.getMemberships().find(row => row.id === authService.getActiveTenantId())
    return nativeTenantOrigin(env.API_BASE_URL, tenant?.slug)
  },
  getHeaders: async () => {
    const headers: Record<string, string> = { Origin: 'stuvin://' }
    const token = await secureStorage.getAuthToken()
    if (token) {
      const cookie = nativeSessionCookie(token)
      if (cookie) headers.Cookie = cookie
    }

    const tenantId = authService.getActiveTenantId()
    if (tenantId) {
      headers['x-tenant-id'] = tenantId
      headers['x-org-id'] = tenantId
      headers['x-organization-id'] = tenantId
      const tenant = authService.getMemberships().find((m) => m.id === tenantId)
      if (tenant?.slug) {
        headers['x-tenant-slug'] = tenant.slug
      }
    }

    return headers
  },
  refreshToken: async () => {
    return authService.refreshSession()
  },
  onUnauthenticated: () => {
    void authService.logout().catch(() => {})
  },
})

export function getApiClient(): ApiClient {
  return mobileApiClient
}
