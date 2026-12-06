import type { NextRequest } from 'next/server'
import { bankApplicationAuthority, bankApplicationFailure, bankApplicationResponse } from '@/lib/bank-application-api'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; key: string }> }) {
  try {
    const { organizationId, actorId, service } = await bankApplicationAuthority(req)
    const { id, key } = await params
    return bankApplicationResponse(await service.status(organizationId, actorId, id, key))
  } catch (error) { return bankApplicationFailure(error) }
}
