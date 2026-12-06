import { NextRequest } from 'next/server'
import { accountTwoFactor } from '@/lib/account-two-factor'

export const dynamic = 'force-dynamic'
export async function POST(request: NextRequest) {
  return accountTwoFactor(request, 'disable')
}
