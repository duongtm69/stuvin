import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { platformPrisma } from '@stuvin/db'
import { OperationsHealthService, ScheduledJobRegistryService } from '../src/platform-operations'

afterEach(() => vi.restoreAllMocks())
beforeEach(() => {
  vi.spyOn(platformPrisma, '$queryRaw').mockResolvedValue([{ healthy: 1 }])
  vi.spyOn(platformPrisma.platformIncident, 'findMany').mockResolvedValue([])
  vi.spyOn(platformPrisma.notificationDelivery, 'count').mockResolvedValue(0)
  vi.spyOn(platformPrisma.platformPaymentEvent, 'count').mockResolvedValue(0)
  vi.spyOn(ScheduledJobRegistryService, 'getSchedules').mockResolvedValue([])
})

describe('Operations health does not invent infrastructure observations', () => {
  it('keeps unprobed Redis, Web and Worker unknown even when PostgreSQL responds', async () => {
    const health = await OperationsHealthService.getSystemHealth()
    expect(health.status).toBe('UNKNOWN')
    expect(health.components.database.status).toBe('HEALTHY')
    expect(health.components.redis).toEqual({ status: 'UNKNOWN', mode: null })
    expect(health.components.web.status).toBe('UNKNOWN')
    expect(health.components.worker.status).toBe('UNKNOWN')
  })

  it('reports a database failure with no fabricated zero latency', async () => {
    vi.mocked(platformPrisma.$queryRaw).mockRejectedValueOnce(new Error('Database unavailable'))
    const health = await OperationsHealthService.getSystemHealth()
    expect(health.status).toBe('UNHEALTHY')
    expect(health.components.database).toEqual({ status: 'UNHEALTHY', latencyMs: null })
  })
})
