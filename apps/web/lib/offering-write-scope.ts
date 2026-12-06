import { ForbiddenError } from '@stuvin/auth'
import { OfferingCatalogError } from '@stuvin/offering'
import { STUDIO_SCOPE_HEADERS } from './studio-scope-contract'

export function requireOfferingWriteScope(request: Request, ctx: { organizationId: string; userId: string }) {
  if (request.headers.get('origin') !== new URL(request.url).origin) throw new ForbiddenError('offering.manage')
  if (request.headers.get(STUDIO_SCOPE_HEADERS.organization) !== ctx.organizationId || request.headers.get(STUDIO_SCOPE_HEADERS.viewer) !== ctx.userId) {
    throw new OfferingCatalogError('CONCURRENCY_CONFLICT', 'Studio hoặc tài khoản đã thay đổi. Tải lại trang trước khi lưu.')
  }
}
