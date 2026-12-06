import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { CustomDomainService, setTenantCacheInvalidator } from '../src/custom-domain.service'
import { prisma } from '@stuvin/db'

vi.mock('@stuvin/db', () => ({
  prisma: {
    customDomain: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}))

describe('CustomDomainService Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setTenantCacheInvalidator(async () => undefined)
  })

  afterEach(() => {
    setTenantCacheInvalidator(null)
  })

  it('normalizes domains properly', () => {
    expect(CustomDomainService.normalizeDomain('https://Portal.YogaLife.vn/dashboard')).toBe('portal.yogalife.vn')
    expect(CustomDomainService.normalizeDomain('http://app.studio.com:4000')).toBe('app.studio.com')
  })

  it('validates domain format and rejects reserved domains', () => {
    expect(CustomDomainService.isValidDomain('portal.yogalife.vn')).toBe(true)
    expect(CustomDomainService.isValidDomain('app.pilates.co.uk')).toBe(true)
    expect(CustomDomainService.isValidDomain('stuvin.com')).toBe(false)
    expect(CustomDomainService.isValidDomain('test.stuvin.com')).toBe(false)
    expect(CustomDomainService.isValidDomain('localhost')).toBe(false)
    expect(CustomDomainService.isValidDomain('invalid_domain')).toBe(false)
  })

  it('adds custom domain and generates verification token', async () => {
    vi.mocked(prisma.customDomain.findFirst).mockResolvedValueOnce(null)
    vi.mocked(prisma.customDomain.create).mockResolvedValueOnce({
      id: 'dom_1',
      organizationId: 'org_1',
      domain: 'portal.yogalife.vn',
      verificationToken: 'stuvin_verify_123',
      status: 'PENDING_VERIFICATION',
      sslStatus: 'PENDING',
      verifiedAt: null,
      deletedAt: null,
      deletedBy: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any)

    const result = await CustomDomainService.addDomain('org_1', 'portal.yogalife.vn')
    expect(result.domain).toBe('portal.yogalife.vn')
    expect(result.status).toBe('PENDING_VERIFICATION')
  })

  it('verifies custom domain with mock DNS resolver', async () => {
    const mockDomain = {
      id: 'dom_1',
      organizationId: 'org_1',
      domain: 'portal.yogalife.vn',
      status: 'PENDING_VERIFICATION',
      verificationToken: 'stuvin_verify_12345',
      verifiedAt: null,
      sslStatus: 'PENDING',
      deletedAt: null,
      deletedBy: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }

    vi.mocked(prisma.customDomain.findFirst).mockResolvedValueOnce(mockDomain as any)
    vi.mocked(prisma.customDomain.update).mockResolvedValueOnce({
      ...mockDomain,
      status: 'ACTIVE',
      sslStatus: 'ISSUED',
      verifiedAt: new Date(),
    } as any)

    const mockDnsChecker = async () => ({
      txt: [['stuvin_verify_12345']],
    })

    const res = await CustomDomainService.verifyDomain('org_1', 'dom_1', mockDnsChecker)
    expect(res.success).toBe(true)
    expect(res.domain.status).toBe('ACTIVE')
    expect(res.domain.sslStatus).toBe('ISSUED')
  })
})
