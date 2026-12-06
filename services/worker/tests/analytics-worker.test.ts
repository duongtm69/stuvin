import { describe, it, expect, vi, beforeEach } from 'vitest'
import { processAnalyticsJob } from '../src/analytics-worker'

vi.mock('@stuvin/analytics', () => {
  return {
    AnalyticsService: vi.fn().mockImplementation(function () {
      return {
        computeDailySnapshot: vi.fn().mockResolvedValue({})
      }
    })
  }
})

describe('Analytics Worker Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('processes analytics for all organizations when no orgId is specified', async () => {
    const mockPrisma = {
      organization: {
        findMany: vi.fn().mockResolvedValue([{ id: 'org_1' }, { id: 'org_2' }])
      }
    } as any

    const mockJob = {
      id: 'job_1',
      data: {}
    } as any

    const result = await processAnalyticsJob(mockJob, mockPrisma)
    
    expect(result.processed).toBe(2)
    expect(result.errors).toBe(0)
    expect(mockPrisma.organization.findMany).toHaveBeenCalled()
  })

  it('processes analytics for specific organization when orgId is provided', async () => {
    const mockPrisma = {
      organization: {
        findMany: vi.fn()
      }
    } as any

    const mockJob = {
      id: 'job_2',
      data: { organizationId: 'org_specific' }
    } as any

    const result = await processAnalyticsJob(mockJob, mockPrisma)
    
    expect(result.processed).toBe(1)
    expect(result.errors).toBe(0)
    expect(mockPrisma.organization.findMany).not.toHaveBeenCalled()
  })
})
