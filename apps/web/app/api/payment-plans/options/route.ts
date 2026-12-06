import { type NextRequest } from 'next/server'
import { planAuthority, planResponse, planFailure } from '@/lib/payment-plan-api'

export async function GET(req: NextRequest) {
  try { const { organizationId,actorId,service } = await planAuthority(req,true)
    return planResponse(await service.options(organizationId,actorId,Object.fromEntries(req.nextUrl.searchParams)))
  } catch (error) { return planFailure(error) }
}
