import type { NextRequest } from 'next/server'
import { handleClassCheckoutReview } from '@/lib/class-checkout-review-api'
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) { return handleClassCheckoutReview(req, 'RETRY', (await context.params).id) }
