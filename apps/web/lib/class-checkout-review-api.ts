import { hasSameRequestOrigin } from './request-origin'
import type { NextRequest } from 'next/server'
import { ZodError, z } from 'zod'
import { auth, ForbiddenError } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { ClassCheckoutReviewError, listClassCheckoutReviews, getClassCheckoutReview, getClassCheckoutReviewCommand, retryClassCheckoutReview } from '@stuvin/class'
import { getTenantContext } from './tenant'
import { STUDIO_SCOPE_HEADERS } from './studio-scope-contract'
import { classReviewListResponse, classReviewDetailResponse, classReviewDecisionResponse, classReviewCommandResponse } from './class-checkout-review-contract'

const privateHeaders = { 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer' }
const decisionSchema = z.object({ commandKey: z.string(), expectedVersion: z.number(), note: z.string() }).strict()
async function readDecision(req: NextRequest) {
  if (req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') throw new ClassCheckoutReviewError('CLASS_REVIEW_INPUT_INVALID', 400, 'A JSON decision is required.')
  const reader = req.body?.getReader()
  if (!reader) throw new ClassCheckoutReviewError('CLASS_REVIEW_INPUT_INVALID', 400, 'A decision is required.')
  const chunks: Uint8Array[] = []; let bytes = 0
  try {
    while (true) {
      const next = await reader.read(); if (next.done) break
      bytes += next.value.byteLength
      if (bytes > 16384) { await reader.cancel(); throw new ClassCheckoutReviewError('CLASS_REVIEW_INPUT_INVALID', 400, 'The decision is too large.') }
      chunks.push(next.value)
    }
  } finally { reader.releaseLock() }
  try { return decisionSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8'))) }
  catch { throw new ClassCheckoutReviewError('CLASS_REVIEW_INPUT_INVALID', 400, 'The decision is invalid.') }
}

export async function handleClassCheckoutReview(req: NextRequest, operation: 'LIST' | 'GET' | 'RETRY' | 'COMMAND', caseId?: string, commandKey?: string) {
  try {
    const session = await auth.api.getSession({ headers: req.headers })
    if (!session?.user) return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401, headers: privateHeaders })
    const tenant = await getTenantContext()
    if (!tenant?.organizationId) return Response.json({ error: 'Studio context is required.', code: 'STUDIO_CONTEXT_REQUIRED' }, { status: 403, headers: privateHeaders })
    if (req.headers.get(STUDIO_SCOPE_HEADERS.organization) !== tenant.organizationId || req.headers.get(STUDIO_SCOPE_HEADERS.viewer) !== session.user.id) return Response.json({ error: 'Studio or signed-in user changed. Reload before continuing.', code: 'STUDIO_CONTEXT_CHANGED' }, { status: 409, headers: privateHeaders })
    if (operation === 'RETRY' && !hasSameRequestOrigin(req)) return Response.json({ error: 'Forbidden request origin.', code: 'ORIGIN_FORBIDDEN' }, { status: 403, headers: privateHeaders })
    if (operation !== 'LIST') z.string().min(1).max(200).parse(caseId)
    const decision = operation === 'RETRY' ? await readDecision(req) : null
    const params = Object.fromEntries(req.nextUrl.searchParams)
    const data = await withTenantContext(tenant.organizationId, async tx => {
      if (operation === 'LIST') return listClassCheckoutReviews(tx, tenant.organizationId, session.user.id, params)
      if (operation === 'COMMAND') return getClassCheckoutReviewCommand(tx, tenant.organizationId, session.user.id, caseId!, z.string().min(1).parse(commandKey))
      if (operation === 'GET') {
        const query = z.object({ beforeVersion: z.coerce.number().int().min(2).max(2147483647).optional() }).strict().parse(params)
        return getClassCheckoutReview(tx, tenant.organizationId, session.user.id, caseId!, query.beforeVersion === undefined ? {} : { beforeVersion: query.beforeVersion })
      }
      return retryClassCheckoutReview(tx, { organizationId: tenant.organizationId, actorUserId: session.user.id, caseId: caseId!, ...decision! })
    })
    const schema = operation === 'LIST' ? classReviewListResponse : operation === 'GET' ? classReviewDetailResponse : operation === 'COMMAND' ? classReviewCommandResponse : classReviewDecisionResponse
    const output = schema.safeParse({ success: true, organizationId: tenant.organizationId, viewerUserId: session.user.id, data })
    if (!output.success) throw new Error('CLASS_REVIEW_RESPONSE_INVALID')
    return Response.json(output.data, { headers: privateHeaders })
  } catch (error) {
    if (error instanceof ClassCheckoutReviewError) return Response.json({ error: error.message, code: error.code }, { status: error.status, headers: privateHeaders })
    if (error instanceof ZodError) return Response.json({ error: 'The review request is invalid.', code: 'CLASS_REVIEW_INPUT_INVALID' }, { status: 400, headers: privateHeaders })
    if (error instanceof ForbiddenError) return Response.json({ error: 'Forbidden', code: 'FORBIDDEN' }, { status: 403, headers: privateHeaders })
    console.error('[class-checkout-review] Request failed', error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : 'UNEXPECTED_ERROR')
    return Response.json({ error: 'The review request could not be completed. Check its status before retrying.', code: 'CLASS_REVIEW_UNAVAILABLE' }, { status: 500, headers: privateHeaders })
  }
}
