import { type NextRequest } from 'next/server'
import crypto from 'node:crypto'
import { handleApiError } from '@/lib/api-response'
import { createCommunitySchedulerService } from '@/lib/service-factory'

function verifyCronSecret(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret && process.env.NODE_ENV === 'production') {
    return false
  }
  const resolvedSecret = cronSecret || 'dev-cron-secret-change-in-prod'
  const authHeader = req.headers.get('authorization') || req.headers.get('x-cron-secret')
  if (!authHeader) return false

  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim()
  if (!token) return false

  try {
    const a = Buffer.from(token)
    const b = Buffer.from(resolvedSecret)
    if (a.length !== b.length) return false
    return crypto.timingSafeEqual(a, b)
  } catch {
    return false
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    if (!verifyCronSecret(req)) {
      return Response.json(
        { error: 'Unauthorized', message: 'Invalid or missing CRON_SECRET authorization token' },
        { status: 401 },
      )
    }

    const workerId = req.headers.get('x-worker-id') || `worker_${Date.now()}`
    const service = createCommunitySchedulerService()
    const result = await service.processDuePosts(workerId, 50, 30000)
    return Response.json({ data: result }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
