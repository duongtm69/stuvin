import { networkPassAgreements, networkPassAuthority, handleNetworkPassError } from '@/lib/network-pass-commerce'
export async function GET(_request: Request, { params }: { params: Promise<{ commandKey: string }> }) {
  try { return Response.json({ data: await networkPassAgreements.commandStatus(await networkPassAuthority(), (await params).commandKey) }) }
  catch (error) { return handleNetworkPassError(error) }
}
