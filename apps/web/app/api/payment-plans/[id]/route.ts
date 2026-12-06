import { type NextRequest } from 'next/server'
import { planAuthority, planResponse, planFailure } from '@/lib/payment-plan-api'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try { const { organizationId,actorId,service } = await planAuthority(req), { id } = await params
    return planResponse({ data: await service.get(organizationId,actorId,id) })
  } catch (error) { return planFailure(error) }
}
