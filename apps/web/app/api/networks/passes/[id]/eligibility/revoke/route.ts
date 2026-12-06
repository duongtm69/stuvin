import { type NextRequest } from 'next/server'
import { networkPassC2Json, networkPassC2ErrorResponse, networkPassC2Mutation } from '@/lib/network-pass-eligibility-api'
type Context = { params: Promise<{ id: string }> }
export async function POST(request: NextRequest, context: Context) {
  try { return networkPassC2Json({ data: await networkPassC2Mutation(request, (await context.params).id, 'REVOKE_CONFIG') }) }
  catch (error) { return networkPassC2ErrorResponse(error) }
}
