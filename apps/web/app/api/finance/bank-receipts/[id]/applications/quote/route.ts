import type { NextRequest } from 'next/server'
import { bankApplicationQuoteQuery } from '@stuvin/finance/bank-application-contract'
import { bankApplicationAuthority, bankApplicationFailure, bankApplicationResponse } from '@/lib/bank-application-api'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { organizationId, actorId, service } = await bankApplicationAuthority(req)
    const { invoiceId } = bankApplicationQuoteQuery.parse(Object.fromEntries(req.nextUrl.searchParams))
    return bankApplicationResponse(await service.quote(organizationId, actorId, (await params).id, invoiceId))
  } catch (error) { return bankApplicationFailure(error) }
}
