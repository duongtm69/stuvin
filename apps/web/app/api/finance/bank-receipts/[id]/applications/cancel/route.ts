import type { NextRequest } from 'next/server'
import { bankApplicationAuthority, bankApplicationBody, bankApplicationFailure, bankApplicationResponse } from '@/lib/bank-application-api'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { organizationId, actorId, service } = await bankApplicationAuthority(req, true)
    const result = await service.cancel(organizationId, actorId, (await params).id, await bankApplicationBody(req))
    return bankApplicationResponse(result, result.state === 'CANCELLED' && !result.data.replayed ? 201 : 200)
  } catch (error) { return bankApplicationFailure(error) }
}
