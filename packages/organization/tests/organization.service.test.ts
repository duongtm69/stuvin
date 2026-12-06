import { describe, it, expect, vi, beforeEach } from 'vitest'
import { OrganizationService } from '../src/organization.service'
import { prisma, withTenantContext } from '@stuvin/db'

const { mockPrisma } = vi.hoisted(() => {
  const mockPrisma = {
    organization: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    auditLogBusiness: {
      create: vi.fn(),
    },
  }
  return { mockPrisma }
})

describe('OrganizationService - saved studio policies', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns empty policy sections without inventing legal or financial terms', async () => {
    mockPrisma.organization.findFirst.mockResolvedValueOnce({ settings: { business: { name: 'Studio A' } } })

    expect(await OrganizationService.getPolicies('org_1')).toEqual({
      freezePolicy: null,
      cancellationPolicy: null,
      waivers: null,
      taxAndTipping: null,
    })
    expect(withTenantContext).toHaveBeenCalledWith('org_1', expect.any(Function))
    expect(mockPrisma.organization.findFirst).toHaveBeenCalledWith({
      where: { id: 'org_1', deletedAt: null },
      select: { settings: true },
    })
    expect(mockPrisma.organization.findUnique).not.toHaveBeenCalled()
  })

  it('merges one policy section and preserves all other organization settings', async () => {
    mockPrisma.organization.findFirst.mockResolvedValueOnce({
      settings: {
        business: { name: 'Studio A' },
        freezePolicy: { enabled: true, allowedPerYear: 2, freezeFee: 500 },
        waivers: { required: true, waiverText: 'Approved by owner' },
      },
    })

    const updated = await OrganizationService.updatePolicies('org_1', {
      freezePolicy: { allowedPerYear: 3 },
    })

    expect(updated).toEqual({
      business: { name: 'Studio A' },
      freezePolicy: { enabled: true, allowedPerYear: 3, freezeFee: 500 },
      waivers: { required: true, waiverText: 'Approved by owner' },
    })
    expect(mockPrisma.organization.update).toHaveBeenCalledWith({
      where: { id: 'org_1' },
      data: { settings: updated },
    })
    expect(mockPrisma.organization.findUnique).not.toHaveBeenCalled()
  })
})

vi.mock('@stuvin/db', () => ({
  prisma: mockPrisma,
  withTenantContext: vi.fn((_orgId, fn) => fn(mockPrisma)),
}))

describe('OrganizationService - Tenant Isolation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should fetch preferences specific to the requested organization', async () => {
    const mockOrg = {
      id: 'org_1',
      locale: 'en-US',
      timezone: 'America/New_York',
      currency: 'USD',
      settings: {
        country: 'US',
        dateFormat: 'MM/DD/YYYY',
        timeFormat: '12h',
        terminologyPreset: 'yoga_center',
      },
    }

    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce(mockOrg as never)

    const prefs = await OrganizationService.getPreferences('org_1')

    expect(prisma.organization.findUnique).toHaveBeenCalledWith({
      where: { id: 'org_1', deletedAt: null },
      select: expect.any(Object),
    })

    expect(prefs.country).toBe('US')
    expect(prefs.currency).toBe('USD')
    expect(prefs.terminology.preset).toBe('yoga_center')
  })

  it('should update preferences specifically for the requested organization', async () => {
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({} as never)
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({
      id: 'org_2',
      country: 'VN',
    } as never)

    await OrganizationService.updatePreferences('org_2', { country: 'VN' })

    expect(prisma.organization.update).toHaveBeenCalledWith({
      where: { id: 'org_2' },
      data: expect.objectContaining({ country: 'VN' }),
    })
  })
})
