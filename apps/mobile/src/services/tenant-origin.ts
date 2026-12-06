/** IP literals and native local development hosts carry tenant context in headers. */
export function nativeTenantOrigin(baseUrl: string, tenantSlug?: string): string {
  const url = new URL(baseUrl)
  const host = url.hostname.toLowerCase()
  const isIp = host.startsWith('[') || /^\d+\.\d+\.\d+\.\d+$/.test(host)
  const isLocal = host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')
  if (tenantSlug && !isIp && !isLocal) url.hostname = `${tenantSlug}.${host}`
  return url.origin
}
