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
  } catch {
    dbStatus = 'unhealthy'
  }

  const memory = process.memoryUsage()
  const totalLatencyMs = Date.now() - startTime

  const isOk = dbStatus === 'healthy'

  return NextResponse.json(
    {
      status: isOk ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      environment: process.env.NODE_ENV ?? 'development',
      checks: {
        database: {
          status: dbStatus,
          latencyMs: dbLatencyMs,
        },
        memory: {
          rssMb: Math.round(memory.rss / (1024 * 1024)),
          heapUsedMb: Math.round(memory.heapUsed / (1024 * 1024)),
          heapTotalMb: Math.round(memory.heapTotal / (1024 * 1024)),
        },
      },
      responseTimeMs: totalLatencyMs,
    },
    {
      status: isOk ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}
