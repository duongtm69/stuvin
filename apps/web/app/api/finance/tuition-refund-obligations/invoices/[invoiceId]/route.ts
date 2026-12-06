import type { NextRequest } from 'next/server'
import {
  tuitionObligationErrorResponse,
  tuitionObligationJson,
  tuitionObligationRequest,
  tuitionObligationSessionScope,
  tuitionRefundObligationService,
} from '@/lib/tuition-refund-obligation-api'

type Context = { params: Promise<{ invoiceId: string }> }

export async function GET(request: NextRequest, context: Context) {
  try {
    tuitionObligationRequest(request)
    const authority = await tuitionObligationSessionScope()
    const { invoiceId } = await context.params
    return tuitionObligationJson({
      data: await tuitionRefundObligationService.optionsForInvoice(authority, invoiceId),
    })
  } catch (error) {
    return tuitionObligationErrorResponse(error)
  }
}
