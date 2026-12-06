/** STUVIN member pass issuance. GET/POST are private and non-cacheable. */
import type { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { PortalAccessService, PortalAccessDeniedError, PortalDomainError, lockCurrentPortalSession } from '@stuvin/portal'
import { signMemberCheckInQrToken } from '@stuvin/crypto'
import type { MemberQrTokenView } from '@stuvin/api-client'
import { hasSameRequestOrigin } from '@/lib/request-origin'

export const dynamic = 'force-dynamic'
const NO_CACHE_HEADERS = { 'Cache-Control': 'no-store, private', Pragma: 'no-cache', Vary: 'Cookie' }
const access = new PortalAccessService()
function fail(message: string, code: string, status: number): never { throw new PortalDomainError(message, code, status) }
const response = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_CACHE_HEADERS })

function selectedOrganization(request: NextRequest): string {
  const query = new URL(request.url).searchParams
  if (query.getAll('organizationId').length > 1 || [...query.keys()].some(key => key !== 'organizationId'))
    fail('Lựa chọn studio không hợp lệ.', 'QR_INVALID_SCOPE', 400)
  const selected = [query.get('organizationId'), ...['x-org-id', 'x-tenant-id', 'x-organization-id', 'x-stuvin-expected-organization-id'].map(key => request.headers.get(key))].filter((value): value is string => value !== null)
  if (!selected.length || selected.some(value => !value.trim() || value.length > 200 || value !== value.trim()))
    fail('Vui lòng chọn studio hiện hành.', 'QR_ORGANIZATION_REQUIRED', 400)
  if (new Set(selected).size !== 1) fail('Studio đã thay đổi. Vui lòng mở lại mã check-in.', 'QR_SCOPE_CHANGED', 409)
  return selected[0]!
}

async function issue(request: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user.id || !session.session.id) fail('Vui lòng đăng nhập lại.', 'UNAUTHORIZED', 401)
    const organizationId = selectedOrganization(request), userId = session.user.id, sessionId = session.session.id
    if (['x-stuvin-expected-user-id', 'x-stuvin-expected-session-id'].some((key, index) => request.headers.has(key) && request.headers.get(key) !== [userId, sessionId][index]))
      fail('Tài khoản hoặc phiên đăng nhập đã thay đổi.', 'QR_SCOPE_CHANGED', 409)
    if (request.method === 'POST' && request.headers.get('origin') !== 'stuvin://' && !hasSameRequestOrigin(request))
      fail('Nguồn yêu cầu không hợp lệ.', 'QR_ORIGIN_REQUIRED', 403)
    const secret = process.env.QR_SIGNING_SECRET
    if (!secret || Buffer.byteLength(secret.trim(), 'utf8') < 32)
      fail('Dịch vụ tạo mã QR chưa được cấu hình khóa bảo mật.', 'QR_SIGNING_SECRET_UNAVAILABLE', 503)

    const result = await withTenantContext(organizationId, async tx => {
      await lockCurrentPortalSession(tx, { userId, sessionId })
      const profiles = await tx.customerProfile.findMany({
        where: { organizationId, userId, status: 'ACTIVE', deletedAt: null, archivedAt: null,
          portalAccesses: { some: { organizationId, userId, accessRole: 'SELF', status: 'ACTIVE', deletedAt: null } } },
        select: { id: true }, orderBy: { id: 'asc' }, take: 2,
      })
      if (!profiles.length) fail('Bạn không còn quyền lấy mã check-in cho studio này.', 'QR_ACCESS_DENIED', 403)
      if (profiles.length !== 1) fail('Studio cần đối chiếu hồ sơ check-in của tài khoản.', 'QR_PROFILE_REVIEW_REQUIRED', 409)
      const profileId = profiles[0]!.id
      await access.assertDependentAuthorized({ organizationId, userId, permissions: [] }, profileId, profileId, tx)
      await tx.$queryRaw`SELECT id FROM feature_flags WHERE "organizationId"=${organizationId} AND key IN ('feature_customer_portal_enabled','feature_mobile_qr_attendance_enabled') ORDER BY key FOR SHARE`
      const [profile, organization, grant, flags] = await Promise.all([
        tx.customerProfile.findFirst({ where: { id: profileId, organizationId, userId, status: 'ACTIVE', deletedAt: null, archivedAt: null }, select: { id: true, fullName: true } }),
        tx.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { name: true } }),
        tx.customerPortalAccess.findFirst({ where: { organizationId, userId, customerProfileId: profileId, accessRole: 'SELF', status: 'ACTIVE', deletedAt: null }, select: { id: true } }),
        tx.featureFlag.findMany({ where: { organizationId, key: { in: ['feature_customer_portal_enabled', 'feature_mobile_qr_attendance_enabled'] } }, select: { key: true, enabled: true } }),
      ])
      if (!profile || !organization || !grant) fail('Bạn không còn quyền lấy mã check-in cho studio này.', 'QR_ACCESS_DENIED', 403)
      if (!['feature_customer_portal_enabled', 'feature_mobile_qr_attendance_enabled'].every(key => flags.some(flag => flag.key === key && flag.enabled)))
        fail('Studio chưa bật check-in bằng mã QR.', 'FEATURE_DISABLED', 403)
      // Session expiry must be checked after waiting on profile/grant/feature locks.
      await lockCurrentPortalSession(tx, { userId, sessionId })
      const signed = signMemberCheckInQrToken({ organizationId, customerId: profile.id, studentId: profile.id }, secret, { ttlSeconds: 90 })
      return { success: true, organizationId, viewerUserId: userId, viewerSessionId: sessionId, customerProfileId: profile.id,
        token: signed.token, expiresAt: signed.expiresAt.toISOString(), issuedAt: new Date(signed.payload.issuedAt).toISOString(),
        ttlSeconds: 90, customerName: profile.fullName, organizationName: organization.name } satisfies MemberQrTokenView
    })
    return response(result)
  } catch (error) {
    if (error instanceof PortalAccessDeniedError) return response({ error: 'Bạn không còn quyền lấy mã check-in cho studio này.', code: 'QR_ACCESS_DENIED' }, 403)
    if (error instanceof PortalDomainError) return response({ error: error.message, code: error.code }, error.statusCode)
    console.error('[STUVIN Member QR] Issuance failed', { code: 'QR_ISSUANCE_UNAVAILABLE' })
    return response({ error: 'Chưa thể tạo mã check-in. Vui lòng thử lại.', code: 'QR_ISSUANCE_UNAVAILABLE' }, 503)
  }
}
export async function GET(request: NextRequest) { return issue(request) }
export async function POST(request: NextRequest) { return issue(request) }
