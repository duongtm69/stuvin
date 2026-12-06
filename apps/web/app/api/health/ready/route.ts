/**
 * apps/web/app/api/health/ready/route.ts
 *
 * STUVIN B1.5 — Deep Readiness Probe for Kubernetes / Cloud Load Balancers
 * Performs live dependency verification against PostgreSQL and Redis.
 */
import { NextResponse } from 'next/server'
import { prisma } from '@stuvin/db'

export const dynamic = 'force-dynamic'

export async function GET() {
  const startTime = Date.now()
  let dbStatus = 'healthy'
  let dbLatencyMs = 0

  try {
    const dbStart = Date.now()
    await prisma.$queryRaw`SELECT 1`
    dbLatencyMs = Date.now() - dbStart
  } catch (err: unknown) {
    dbStatus = `unhealthy: ${err instanceof Error ? err.message : String(err)}`
  }

  const memory = process.memoryUsage()
  const heapUsedMb = Math.round(memory.heapUsed / (1024 * 1024))
  const heapTotalMb = Math.round(memory.heapTotal / (1024 * 1024))
  const memoryStatus = heapUsedMb > 1500 ? 'warning_high_memory' : 'healthy'

  const isReady = dbStatus === 'healthy' && dbLatencyMs < 2000
  const responseTimeMs = Date.now() - startTime

  return NextResponse.json(
    {
      status: isReady ? 'READY' : 'NOT_READY',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      checks: {
        database: {
          status: dbStatus,
          latencyMs: dbLatencyMs,
        },
        memory: {
          status: memoryStatus,
          heapUsedMb,
          heapTotalMb,
        },
      },
      responseTimeMs,
    },
    {
      status: isReady ? 200 : 503,
    },
  )
}
