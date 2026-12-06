import type { NextRequest } from 'next/server'
import { handleClassCheckoutReview } from '@/lib/class-checkout-review-api'
export async function GET(req: NextRequest) { return handleClassCheckoutReview(req, 'LIST') }
