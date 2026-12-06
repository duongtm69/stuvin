import { useCallback, useEffect, useRef } from 'react'
import * as Linking from 'expo-linking'
import { authService } from '../services/auth'
import { deepLinkService } from '../services/deep-link'
import { resolveAuthorizedTarget } from './guard'
import type { NavigationTarget } from './routes'

/** Bind navigation to the live session, including callbacks from an older render. */
export function useSessionNavigation(restoring: boolean, onTarget: (target: NavigationTarget) => void) {
  const target = useRef(onTarget), restoration = useRef(restoring)
  target.current = onTarget
  restoration.current = restoring
  const revision = useRef(0), receivedEvent = useRef(false), queuedUrl = useRef<string | null>(null)
  const initialHandled = useRef(false)
  const initial = useRef<{
    promise: Promise<string | null>; generation: number; userId: string | null; tenantId: string | null; revision: number
  } | null>(null)

  const navigate = useCallback((next: NavigationTarget) => {
    revision.current++
    target.current(resolveAuthorizedTarget(authService.getCurrentUser(), next))
  }, [])
  const openUrl = useCallback((url: string) => navigate(deepLinkService.parseDeepLink(url)), [navigate])

  // Session changes must not re-register the listener or replay the launch URL.
  useEffect(() => {
    let active = true
    const subscription = Linking.addEventListener('url', event => {
      if (!active) return
      receivedEvent.current = true
      if (restoration.current) queuedUrl.current = event.url
      else openUrl(event.url)
    })
    return () => { active = false; subscription.remove() }
  }, [openUrl])

  useEffect(() => {
    if (restoring || initialHandled.current) return
    let active = true
    if (!initial.current) {
      initial.current = {
        promise: Promise.resolve().then(() => Linking.getInitialURL()),
        generation: authService.getActiveGeneration(), userId: authService.getCurrentUser()?.id ?? null,
        tenantId: authService.getActiveTenantId(), revision: revision.current,
      }
    }
    const request = initial.current
    if (queuedUrl.current !== null) {
      const url = queuedUrl.current
      queuedUrl.current = null
      openUrl(url)
    }
    void request.promise.then(url => {
      if (!active || initialHandled.current) return
      initialHandled.current = true
      if (!url || receivedEvent.current || revision.current !== request.revision
        || authService.getActiveGeneration() !== request.generation
        || (authService.getCurrentUser()?.id ?? null) !== request.userId
        || authService.getActiveTenantId() !== request.tenantId) return
      openUrl(url)
    }).catch(() => { if (active) initialHandled.current = true })
    return () => { active = false }
  }, [restoring, openUrl])

  return navigate
}
