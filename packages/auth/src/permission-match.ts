/** Pure permission matching shared by the STUVIN server and browser. */
export function matchesScopedPermission(granted: string, required: string): boolean {
  if (granted === '*' || granted === 'org.admin') return true
  if (granted === required) return true

  const grantedParts = granted.split('.')
  const requiredParts = required.split('.')

  const [gResource, gAction, gScope] = grantedParts
  const [rResource, rAction, rScope] = requiredParts

  // Normalize aliases (e.g. 'classes' -> 'class')
  const normalizeResource = (r?: string) => (r === 'classes' ? 'class' : r)
  if (normalizeResource(gResource) !== normalizeResource(rResource)) {
    return false
  }

  // Check action hierarchy
  const actionMatches =
    gAction === rAction ||
    gAction === '*' ||
    (gAction === 'manage' && ['read', 'write', 'delete', 'create', 'update', 'view'].includes(rAction || ''))

  if (!actionMatches) return false

  // Check scope if specified
  if (gScope && rScope) {
    if (gScope === '*' || gScope === 'workspace' || gScope === rScope) {
      return true
    }
    return false
  }

  return true
}
