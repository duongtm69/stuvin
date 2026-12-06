import { queryOptions } from '@tanstack/react-query'
import { studioScopeHeaders, type StudioScope } from '@/lib/studio-scope-contract'

// Reconstructed from the qualified November 10 v3 frontend specification; original temp tree expired.
export interface TeacherListScope extends StudioScope { readonly viewerSessionId: string; readonly origin: string }
export interface TeacherScopedRow { id: string; organizationId: string }
export function resolveTeacherListScope(identity: StudioScope | null, session: { userId: string; sessionId: string } | null, origin: string | null, canRead: boolean): TeacherListScope | null {
  if (!identity?.organizationId || !identity.viewerUserId || !session?.sessionId || session.userId !== identity.viewerUserId || !canRead || !origin) return null
  try { const url = new URL(origin); if (!['https:', 'http:'].includes(url.protocol) || url.origin !== origin) return null } catch { return null }
  return { ...identity, viewerSessionId: session.sessionId, origin }
}
export const teacherListScopeKey = (scope: TeacherListScope) => JSON.stringify([scope.origin, scope.organizationId, scope.viewerUserId, scope.viewerSessionId])
export const teacherListQueryKey = (scope: TeacherListScope) => ['teachers', 'scope', scope.origin, scope.organizationId, scope.viewerUserId, scope.viewerSessionId] as const
export const teacherDrawerQueryKey = (scope: TeacherListScope, teacherId: string) => ['teacher', teacherId, 'scope', scope.origin, scope.organizationId, scope.viewerUserId, scope.viewerSessionId] as const
export const teacherListHeaders = (scope: TeacherListScope) => ({ ...studioScopeHeaders(scope), 'x-stuvin-expected-session-id': scope.viewerSessionId })
function scopedRow(scope: TeacherListScope, row: unknown): row is TeacherScopedRow {
  return !!row && typeof row === 'object' && 'organizationId' in row && row.organizationId === scope.organizationId && 'id' in row && typeof row.id === 'string' && row.id.length > 0
}
export function teacherListQueryOptions<T extends TeacherScopedRow>(scope: TeacherListScope, fetcher: typeof fetch = (...args) => fetch(...args)) {
  return queryOptions({ queryKey: teacherListQueryKey(scope), staleTime: 0, retry: false, refetchOnMount: 'always' as const,
    queryFn: async ({ signal }): Promise<{ data: T[] }> => {
      const response = await fetcher(new URL('/api/teachers', scope.origin).toString(), { signal, cache: 'no-store', headers: teacherListHeaders(scope) })
      if (!response.ok) throw new Error('Không tải được danh sách giáo viên. Vui lòng kiểm tra lại quyền truy cập.')
      const body: unknown = await response.json()
      if (!body || typeof body !== 'object' || !('data' in body) || !Array.isArray(body.data) || !body.data.every(row => scopedRow(scope, row))) throw new Error('Danh sách giáo viên không khớp studio hiện tại.')
      return { data: body.data as T[] }
    } })
}
/** Retained cache is withheld until this exact scope has a fresh successful idle response. */
export function visibleTeacherListRows<T extends TeacherScopedRow>(scope: TeacherListScope, query: { status: string; fetchStatus: string; data?: { data: T[] } | undefined; isPlaceholderData?: boolean }): T[] {
  return query.status === 'success' && query.fetchStatus === 'idle' && !query.isPlaceholderData && query.data?.data.every(row => scopedRow(scope, row)) ? query.data.data : []
}
