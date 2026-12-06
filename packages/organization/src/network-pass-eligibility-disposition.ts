/** Only these controlled pre-transaction or rolled-back business rejections may release a first intent. */
const rejectedBeforeCommit = new Set([
  'INPUT_INVALID', 'BODY_TOO_LARGE', 'CONTENT_TYPE_REQUIRED', 'JSON_INVALID', 'BINDING_CHANGED',
  'CATALOG_CHANGED', 'CATALOG_UNAVAILABLE', 'CONFIG_CHANGED', 'LINK_UNAVAILABLE', 'VERSION_CONFLICT', 'VERSION_CHANGED',
].map(code => 'NETWORK_PASS_C2_' + code))
export function networkPassC2DefinitiveRejectionCode(status: number, code: unknown): boolean {
  return status >= 400 && status < 500 && typeof code === 'string' && rejectedBeforeCommit.has(code)
}
/** Caller must additionally retain any uncertainty from an earlier attempt or a restored journal. */
export function isNetworkPassC2DefinitiveRejection(status: number, body: unknown): boolean {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const value = body as Record<string, unknown>
  return value.definitiveRejection === true && networkPassC2DefinitiveRejectionCode(status, value.code)
}
