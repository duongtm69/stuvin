export interface StudioScope {
  readonly organizationId: string
  readonly viewerUserId: string
}

export const STUDIO_SCOPE_HEADERS = {
  organization: 'x-stuvin-expected-organization-id',
  viewer: 'x-stuvin-expected-user-id',
} as const

export function sameStudioScope(left: StudioScope | null, right: StudioScope): boolean {
  return left !== null && left.organizationId === right.organizationId && left.viewerUserId === right.viewerUserId
}

/** The expected scope prevents stale tabs from writing to a different signed-in context. */
export function studioScopeHeaders(scope: StudioScope): Record<string, string> {
  return { [STUDIO_SCOPE_HEADERS.organization]: scope.organizationId, [STUDIO_SCOPE_HEADERS.viewer]: scope.viewerUserId }
}
