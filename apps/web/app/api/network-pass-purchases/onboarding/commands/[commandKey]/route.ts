import type { NextRequest } from 'next/server'
import {
  networkBuyerOnboardingAuthority,
  networkBuyerOnboardingErrorResponse,
  networkBuyerOnboardingJson,
  networkBuyerOnboardingRequest,
  networkPassBuyerOnboarding,
} from '@/lib/network-pass-buyer-onboarding-api'

type Context = { params: Promise<{ commandKey: string }> }

export async function GET(request: NextRequest, context: Context) {
  try {
    networkBuyerOnboardingRequest(request)
    const authority = await networkBuyerOnboardingAuthority(request)
    const { commandKey } = await context.params
    return networkBuyerOnboardingJson({
      data: await networkPassBuyerOnboarding.recover(authority, commandKey),
    })
  } catch (error) {
    return networkBuyerOnboardingErrorResponse(error)
  }
}
