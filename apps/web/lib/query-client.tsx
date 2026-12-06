'use client'

/**
 * apps/web/lib/query-client.tsx
 *
 * TanStack Query v5 setup for STUVIN Admin Console.
 *
 * Cache isolation:
 * - QueryClient is keyed per orgSlug.
 * - On org switch (subdomain redirect), browser does full page reload
 *   → React tree unmounts → new QueryClient created for new org.
 * - Within the same session, explicit queryClient.clear() ensures
 *   no cross-tenant data leaks if orgSlug changes without full reload.
 *
 * Query key conventions:
 *   Teachers:  ['teachers', { filters }]
 *   Classes:   ['classes', { filters }]
 *   Sessions:  ['class-sessions', from, to, { filters }]
 *   Attendance: ['attendance', sessionId]
 */

import { QueryClient, QueryClientProvider, isServer } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Cache data for 2 minutes by default (operational data changes frequently)
        staleTime: 2 * 60 * 1000,
        // Keep in cache for 5 minutes after unmount
        gcTime: 5 * 60 * 1000,
        // Retry once on failure, not on 403/404
        retry: (failureCount, error) => {
          const status = (error as { status?: number }).status
          if (status === 401 || status === 403 || status === 404) return false
          return failureCount < 1
        },
        refetchOnWindowFocus: false,
      },
      mutations: {
        // Don't retry mutations by default — they may not be idempotent
        retry: false,
      },
    },
  })
}

// Browser: singleton per page load.
// Server: new instance per request (never share between requests).
let browserQueryClient: QueryClient | undefined = undefined

export function getQueryClient() {
  if (isServer) {
    return makeQueryClient()
  }
  if (!browserQueryClient) {
    browserQueryClient = makeQueryClient()
  }
  return browserQueryClient
}

interface StuvinQueryProviderProps {
  children: React.ReactNode
  /**
   * orgSlug — used to detect org switch and clear cache.
   * Org switch = subdomain redirect (full reload), so this is mainly
   * a safety net for any edge cases where slug changes without reload.
   */
  orgSlug?: string | undefined
}

export function StuvinQueryProvider({ children, orgSlug }: StuvinQueryProviderProps) {
  const queryClient = getQueryClient()
  const prevOrgSlugRef = useRef<string | undefined>(orgSlug)

  // Clear cache if orgSlug changes (safety net — normally handled by full page reload)
  useEffect(() => {
    if (prevOrgSlugRef.current !== undefined && prevOrgSlugRef.current !== orgSlug) {
      queryClient.clear()
    }
    prevOrgSlugRef.current = orgSlug
  }, [orgSlug, queryClient])

  return (
    <QueryClientProvider client={queryClient}>
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      {children as any}
    </QueryClientProvider>
  )
}
