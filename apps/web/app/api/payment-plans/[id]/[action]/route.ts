import { type NextRequest } from 'next/server'
import { planAuthority, planBody, planResponse, planFailure } from '@/lib/payment-plan-api'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; action: string }> }) {
  try { const { organizationId,actorId,service } = await planAuthority(req,true), { id,action } = await params
    if (action !== 'activate' && action !== 'cancel') return planResponse({ error: 'Thao tác không hợp lệ.',code: 'PAYMENT_PLAN_ACTION_INVALID' },400)
    return planResponse({ data: await service.action(organizationId,actorId,id,action,await planBody(req)) })
  } catch (error) { return planFailure(error) }
}
