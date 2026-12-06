import { type NextRequest } from 'next/server'
import { planAuthority, planResponse, planFailure } from '@/lib/payment-plan-api'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try { const { organizationId,actorId,service } = await planAuthority(req,true), { id } = await params
    return planResponse(await service.funding(organizationId,actorId,id))
  } catch (error) { return planFailure(error) }
}
