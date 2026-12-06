import { type NextRequest } from 'next/server'
import { planAuthority, planBody, planResponse, planFailure } from '@/lib/payment-plan-api'

export async function GET(req: NextRequest) {
  try { const { organizationId,actorId,service } = await planAuthority(req)
    return planResponse(await service.list(organizationId,actorId,Object.fromEntries(req.nextUrl.searchParams)))
  } catch (error) { return planFailure(error) }
}
export async function POST(req: NextRequest) {
  try { const { organizationId,actorId,service } = await planAuthority(req,true)
    const result = await service.create(organizationId,actorId,await planBody(req))
    return planResponse({ data: result },result.replayed ? 200 : 201)
  } catch (error) { return planFailure(error) }
}
