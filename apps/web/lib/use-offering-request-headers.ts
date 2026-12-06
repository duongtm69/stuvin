'use client'

import { useStudioIdentity } from '@/components/studio-permissions'
import { useRef } from 'react'
import { sameStudioScope, studioScopeHeaders } from './studio-scope-contract'

/** Bind configuration intent to the workspace and viewer shown when the form was opened. */
export function useOfferingRequestHeaders() {
  const scope = useStudioIdentity()
  const openedScope = useRef(scope)
  if (openedScope.current === null && scope) openedScope.current = scope
  return () => {
    if (!scope || !sameStudioScope(openedScope.current, scope)) throw new Error('Studio hoặc tài khoản đã thay đổi. Vui lòng tải lại trang.')
    return { 'Content-Type': 'application/json', ...studioScopeHeaders(scope) }
  }
}
