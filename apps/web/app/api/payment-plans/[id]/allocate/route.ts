import { type NextRequest } from 'next/server'
import { planAuthority, planBody, planResponse, planFailure } from '@/lib/payment-plan-api'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try { const { organizationId,actorId,service } = await planAuthority(req,true), { id } = await params
    return planResponse({ data: await service.allocate(organizationId,actorId,id,await planBody(req)) })
  } catch (error) { return planFailure(error) }
}
