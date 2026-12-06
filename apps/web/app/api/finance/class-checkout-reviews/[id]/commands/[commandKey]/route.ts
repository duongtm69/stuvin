import type { NextRequest } from 'next/server'
import { handleClassCheckoutReview } from '@/lib/class-checkout-review-api'
export async function GET(req: NextRequest, context: { params: Promise<{ id: string; commandKey: string }> }) {
  const { id, commandKey } = await context.params
  return handleClassCheckoutReview(req, 'COMMAND', id, commandKey)
}
