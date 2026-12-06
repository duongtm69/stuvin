import type { NextRequest } from 'next/server'
import { bankApplicationAuthority, bankApplicationFailure, bankApplicationResponse } from '@/lib/bank-application-api'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { organizationId, actorId, service } = await bankApplicationAuthority(req)
    return bankApplicationResponse(await service.options(organizationId, actorId, (await params).id, Object.fromEntries(req.nextUrl.searchParams)))
  } catch (error) { return bankApplicationFailure(error) }
}
