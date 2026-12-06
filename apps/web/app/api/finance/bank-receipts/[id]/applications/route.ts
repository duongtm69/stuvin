import type { NextRequest } from 'next/server'
import { bankApplicationAuthority, bankApplicationBody, bankApplicationFailure, bankApplicationResponse } from '@/lib/bank-application-api'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { organizationId, actorId, service } = await bankApplicationAuthority(req, true)
    const result = await service.apply(organizationId, actorId, (await params).id, await bankApplicationBody(req))
    return bankApplicationResponse({ data: result }, result.replayed ? 200 : 201)
  } catch (error) { return bankApplicationFailure(error) }
}
