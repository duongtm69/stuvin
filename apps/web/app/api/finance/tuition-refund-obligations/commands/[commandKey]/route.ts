import type { NextRequest } from 'next/server'
import {
  tuitionObligationAuthority,
  tuitionObligationErrorResponse,
  tuitionObligationJson,
  tuitionObligationRequest,
  tuitionRefundObligationService,
} from '@/lib/tuition-refund-obligation-api'

type Context = { params: Promise<{ commandKey: string }> }

export async function GET(request: NextRequest, context: Context) {
  try {
    tuitionObligationRequest(request)
    const authority = await tuitionObligationAuthority(request)
    const { commandKey } = await context.params
    return tuitionObligationJson({
      data: await tuitionRefundObligationService.recover(authority, commandKey),
    })
  } catch (error) {
    return tuitionObligationErrorResponse(error)
  }
}
