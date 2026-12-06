import { type NextRequest } from 'next/server'
import { auth, requirePermission } from '@stuvin/auth'
import { PaymentPlanCommandService, PaymentPlanCommandError, AllocationError } from '@stuvin/finance'
import { z } from 'zod'
import { requireTenant } from './tenant'
import { hasSameRequestOrigin } from './request-origin'
import { handleApiError } from './api-response'

const privateHeaders = { 'Cache-Control': 'private, no-store' }
export const planResponse = (data: unknown, status = 200) => Response.json(data,{ status,headers: privateHeaders })
export function planFailure(error: unknown) {
  if (error instanceof PaymentPlanCommandError || error instanceof AllocationError)
    return planResponse({ error: error.message,code: error.code },error.status)
  if (error instanceof z.ZodError) return planResponse({ error: 'Thông tin lịch trả góp không hợp lệ.',code: 'PAYMENT_PLAN_INPUT_INVALID' },400)
  if (error instanceof Error) {
    const prefix = error.message.split(':')[0] ?? ''
    if (['INVOICE_NOT_FOUND','PAYMENT_PLAN_NOT_FOUND','PAYMENT_NOT_FOUND'].includes(prefix)) return planResponse({ error: 'Không tìm thấy dữ liệu trong studio này.',code: prefix },404)
    if (/^(INVALID_|UNSAFE_NUMERIC_AMOUNT)/.test(prefix)) return planResponse({ error: 'Thông tin lịch trả góp không hợp lệ.',code: prefix },prefix === 'INVALID_STATUS' ? 409 : 400)
    if (/^(INVOICE_|PAYMENT_PLAN_|CONCURRENCY_|INVOICE_INSTALLMENT_)/.test(prefix)) return planResponse({ error: 'Dữ liệu đã thay đổi hoặc cần đối soát. Vui lòng tải lại.',code: prefix },409)
    if (['InvalidCurrencyPrecisionError','UnsupportedCurrencyError'].includes(error.name)) return planResponse({ error: 'Số tiền hoặc tiền tệ không hợp lệ.',code: 'PAYMENT_PLAN_MONEY_INVALID' },400)
  }
  const response = handleApiError(error)
  response.headers.set('Cache-Control','private, no-store')
  return response
}
export async function planAuthority(req: NextRequest, write = false) {
  const session = await auth.api.getSession({ headers: req.headers })
  if (!session?.user) throw Object.assign(new Error('Unauthorized'),{ statusCode: 401 })
  const { organizationId } = await requireTenant(), actorId = session.user.id
  if (write) {
    if (req.method !== 'GET' && !hasSameRequestOrigin(req)) throw new PaymentPlanCommandError('ORIGIN_FORBIDDEN',403,'Yêu cầu không hợp lệ.')
    // Reject unauthorized body work early; the service rechecks under locked transaction authority.
    await requirePermission(actorId,organizationId,'finance.write')
  }
  return { organizationId,actorId,service: new PaymentPlanCommandService((tx,permission) => requirePermission(actorId,organizationId,permission,tx)) }
}
export async function planBody(req: NextRequest) {
  const reader = req.body?.getReader()
  if (!reader) throw new PaymentPlanCommandError('PAYMENT_PLAN_BODY_REQUIRED',400,'Thiếu thông tin xác nhận.')
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      bytes += part.value.byteLength
      if (bytes > 8192) { await reader.cancel(); throw new PaymentPlanCommandError('PAYMENT_PLAN_BODY_TOO_LARGE',413,'Yêu cầu quá lớn.') }
      chunks.push(part.value)
    }
  } finally { reader.releaseLock() }
  let body: unknown
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new PaymentPlanCommandError('PAYMENT_PLAN_JSON_INVALID',400,'Thông tin xác nhận không hợp lệ.') }
  const key = body && typeof body === 'object' && !Array.isArray(body) && 'commandKey' in body ? body.commandKey : null
  if (typeof key !== 'string' || key !== req.headers.get('idempotency-key'))
    throw new PaymentPlanCommandError('PAYMENT_PLAN_COMMAND_MISMATCH',400,'Mã xác nhận yêu cầu không khớp.')
  return body
}
