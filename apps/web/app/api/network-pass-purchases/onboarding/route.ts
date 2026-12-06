import type { NextRequest } from 'next/server'
import { readNetworkPassBuyerOnboardingBody } from '@stuvin/organization'
import {
  networkBuyerOnboardingAuthority,
  networkBuyerOnboardingErrorResponse,
  networkBuyerOnboardingJson,
  networkBuyerOnboardingRequest,
  networkPassBuyerOnboarding,
} from '@/lib/network-pass-buyer-onboarding-api'

export async function POST(request: NextRequest) {
  try {
    networkBuyerOnboardingRequest(request, true)
    const authority = await networkBuyerOnboardingAuthority(request)
    const body = await readNetworkPassBuyerOnboardingBody(request)
    return networkBuyerOnboardingJson({
      data: await networkPassBuyerOnboarding.onboard(authority, body),
    })
  } catch (error) {
    return networkBuyerOnboardingErrorResponse(error)
  }
}
