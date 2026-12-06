import type { NextRequest } from 'next/server'
import { readTuitionRefundObligationBody } from '@stuvin/finance'
import {
  tuitionObligationAuthority,
  tuitionObligationErrorResponse,
  tuitionObligationJson,
  tuitionObligationRequest,
  tuitionRefundObligationService,
} from '@/lib/tuition-refund-obligation-api'

export async function POST(request: NextRequest) {
  try {
    tuitionObligationRequest(request, true)
    const authority = await tuitionObligationAuthority(request)
    const body = await readTuitionRefundObligationBody(request)
    return tuitionObligationJson({
      data: await tuitionRefundObligationService.applyDisposition(authority, body),
    })
  } catch (error) {
    return tuitionObligationErrorResponse(error)
  }
}
