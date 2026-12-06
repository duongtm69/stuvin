import type { NextRequest } from 'next/server'
import { Prisma } from '@stuvin/db'
import { auth, requirePermission } from '@stuvin/auth'
import { BankApplicationService, BankApplicationError, InvoiceCollectionError, TuitionCollectionError } from '@stuvin/finance'
import { z } from 'zod'
import { requireTenant } from './tenant'
import { hasSameRequestOrigin } from './request-origin'
import { handleApiError } from './api-response'
import { STUDIO_SCOPE_HEADERS } from './studio-scope-contract'

export const bankApplicationResponse = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
export async function bankApplicationAuthority(req: NextRequest, write = false) {
  const session = await auth.api.getSession({ headers: req.headers })
  if (!session?.user) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const { organizationId } = await requireTenant(), actorId = session.user.id
  if (req.headers.get(STUDIO_SCOPE_HEADERS.organization) !== organizationId || req.headers.get(STUDIO_SCOPE_HEADERS.viewer) !== actorId)
    throw new BankApplicationError('STUDIO_CONTEXT_CHANGED', 409, 'Studio hoặc tài khoản đã thay đổi. Vui lòng tải lại trước khi tiếp tục.')
  if (write && !hasSameRequestOrigin(req)) throw new BankApplicationError('ORIGIN_FORBIDDEN', 403, 'Yêu cầu không hợp lệ.')
  await requirePermission(actorId, organizationId, 'finance.write')
  return { organizationId, actorId, service: new BankApplicationService((tx, permission) => requirePermission(actorId, organizationId, permission, tx)) }
}
export async function bankApplicationBody(req: NextRequest) {
  if (req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json')
    throw new BankApplicationError('BANK_APPLICATION_CONTENT_TYPE_INVALID', 415, 'Yêu cầu phải dùng dữ liệu JSON.')
  const reader = req.body?.getReader()
  if (!reader) throw new BankApplicationError('BANK_APPLICATION_BODY_REQUIRED', 400, 'Thiếu thông tin xác nhận.')
  const chunks: Uint8Array[] = []; let bytes = 0
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      bytes += part.value.byteLength
      if (bytes > 8192) { await reader.cancel(); throw new BankApplicationError('BANK_APPLICATION_BODY_TOO_LARGE', 413, 'Yêu cầu quá lớn.') }
      chunks.push(part.value)
    }
  } finally { reader.releaseLock() }
  let body: unknown
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new BankApplicationError('BANK_APPLICATION_JSON_INVALID', 400, 'Thông tin xác nhận không hợp lệ.') }
  const key = body && typeof body === 'object' && !Array.isArray(body) && 'commandKey' in body ? body.commandKey : null
  if (typeof key !== 'string' || key !== req.headers.get('idempotency-key'))
    throw new BankApplicationError('BANK_APPLICATION_COMMAND_MISMATCH', 400, 'Mã xác nhận yêu cầu không khớp.')
  return body
}
export function bankApplicationFailure(error: unknown) {
  if (error instanceof BankApplicationError || error instanceof InvoiceCollectionError || error instanceof TuitionCollectionError)
    return bankApplicationResponse({ error: error.message, code: error.code }, error.status)
  if (error instanceof z.ZodError) return bankApplicationResponse({ error: 'Thông tin phân bổ tiền không hợp lệ.', code: 'BANK_APPLICATION_INPUT_INVALID' }, 400)
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const databaseCode = typeof error.meta?.code === 'string' ? error.meta.code : ''
    const retry = ['P1000','P1001','P1002','P1008','P1017','P2024','P2028','P2034'].includes(error.code) || /^(08|53|57)/.test(databaseCode)
    return bankApplicationResponse({ error: retry ? 'Chưa xác định được kết quả. Kiểm tra lại hoặc thử lại yêu cầu đã lưu.' : 'Chứng từ hoặc công nợ cần được đối soát trước khi phân bổ.',
      code: retry ? 'BANK_APPLICATION_RETRY_REQUIRED' : 'BANK_APPLICATION_REVIEW_REQUIRED' }, retry ? 503 : 409)
  }
  if (error instanceof Error && ['PrismaClientInitializationError','PrismaClientRustPanicError','PrismaClientUnknownRequestError'].includes(error.name))
    return bankApplicationResponse({ error: 'Chưa thể kiểm tra kết quả. Vui lòng thử lại yêu cầu đã lưu.', code: 'BANK_APPLICATION_RETRY_REQUIRED' }, 503)
  const response = handleApiError(error); response.headers.set('Cache-Control', 'private, no-store'); return response
}
