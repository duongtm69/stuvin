import type { NextRequest } from 'next/server'
import { handleClassCheckoutReview } from '@/lib/class-checkout-review-api'
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) { return handleClassCheckoutReview(req, 'GET', (await context.params).id) }
