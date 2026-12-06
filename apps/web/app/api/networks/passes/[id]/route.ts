import { networkPassAgreements, networkPassAuthority, handleNetworkPassError } from '@/lib/network-pass-commerce'
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { return Response.json({ data: await networkPassAgreements.get(await networkPassAuthority(), (await params).id) }) }
  catch (error) { return handleNetworkPassError(error) }
}
