import { randomBytes } from 'node:crypto'
import { prisma } from '@stuvin/db'

export type TenantCacheInvalidator = (options: { customDomain?: string; slug?: string }) => Promise<void>

let tenantCacheInvalidator: TenantCacheInvalidator | null = null

export function setTenantCacheInvalidator(fn: TenantCacheInvalidator | null): void {
  tenantCacheInvalidator = fn
}

async function triggerTenantCacheInvalidation(options: { customDomain?: string; slug?: string }): Promise<void> {
  if (tenantCacheInvalidator) {
    await tenantCacheInvalidator(options)
    return
  }
  if (typeof window === 'undefined') {
    try {
      const { invalidateTenantCache } = await import('@stuvin/redis')
      await invalidateTenantCache(options)
    } catch {
      // Non-fatal if redis package is unresolvable in non-server contexts
    }
  }
}

export interface CustomDomainRecord {
  id: string
  organizationId: string
  domain: string
  status: 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED'
  verificationToken: string
  verifiedAt: Date | null
  sslStatus: string
  createdAt: Date
  updatedAt: Date
}

export class CustomDomainService {
  /**
   * Normalize domain name (lowercase, trim, remove protocol/paths)
   */
  static normalizeDomain(input: string): string {
    let clean = input.trim().toLowerCase()
    clean = clean.replace(/^https?:\/\//, '')
    clean = clean.split('/')[0] ?? clean
    clean = clean.split(':')[0] ?? clean
    return clean
  }

  private static getAppDomain(): string {
    const envDomain = (process.env.APP_DOMAIN || process.env.NEXT_PUBLIC_APP_DOMAIN || 'stuvin.com').trim().toLowerCase()
    return envDomain === 'localhost' ? 'stuvin.com' : envDomain
  }

  /**
   * Validate domain format
   */
  static isValidDomain(domain: string): boolean {
    const domainRegex = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/
    if (!domainRegex.test(domain)) return false
    const appDomain = this.getAppDomain()
    if (
      domain.endsWith(`.${appDomain}`) ||
      domain === appDomain ||
      domain.endsWith('.stuvin.com') ||
      domain === 'stuvin.com' ||
      domain === 'localhost'
    ) return false
    return true
  }

  /**
   * List all custom domains for an organization
   */
  static async listDomains(organizationId: string): Promise<CustomDomainRecord[]> {
    const domains = await prisma.customDomain.findMany({
      where: { organizationId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
    })
    return domains as CustomDomainRecord[]
  }

  /**
   * Register a new custom domain
   */
  static async addDomain(organizationId: string, rawDomain: string): Promise<CustomDomainRecord> {
    const domain = this.normalizeDomain(rawDomain)

    if (!this.isValidDomain(domain)) {
      throw new Error('INVALID_DOMAIN_FORMAT: Tên miền không hợp lệ hoặc không được phép sử dụng.')
    }

    // Check if domain is already claimed by another active tenant
    const existing = await prisma.customDomain.findFirst({
      where: { domain, deletedAt: null },
    })

    if (existing) {
      if (existing.organizationId === organizationId) {
        return existing as CustomDomainRecord
      }
      throw new Error('DOMAIN_ALREADY_EXISTS: Tên miền này đã được đăng ký bởi một Studio khác.')
    }

    const randomSuffix = randomBytes(16).toString('hex')
    const verificationToken = `stuvin_verify_${randomSuffix}`

    const created = await prisma.customDomain.create({
      data: {
        organizationId,
        domain,
        verificationToken,
        status: 'PENDING_VERIFICATION',
        sslStatus: 'PENDING',
      },
    })

    return created as CustomDomainRecord
  }

  /**
   * Verify domain DNS records (TXT or CNAME)
   */
  static async verifyDomain(
    organizationId: string,
    domainId: string,
    customDnsChecker?: (domain: string) => Promise<{ txt?: string[][]; cname?: string[] }>,
  ): Promise<{ success: boolean; message: string; domain: CustomDomainRecord }> {
    const record = await prisma.customDomain.findFirst({
      where: { id: domainId, organizationId, deletedAt: null },
    })

    if (!record) {
      throw new Error('DOMAIN_NOT_FOUND: Không tìm thấy cấu hình tên miền.')
    }

    if (record.status === 'ACTIVE') {
      return { success: true, message: 'Tên miền đã được xác thực trước đó.', domain: record as CustomDomainRecord }
    }

    let isVerified = false
    const challengeHost = `_stuvin-challenge.${record.domain}`
    const appDomain = this.getAppDomain()
    const cnameTarget = `cname.${appDomain}`
    const isAllowedCname = (c: string) =>
      c === cnameTarget ||
      c.endsWith(`.${appDomain}`) ||
      c === 'cname.stuvin.com' ||
      c.endsWith('.stuvin.com')

    try {
      if (customDnsChecker) {
        const res = await customDnsChecker(record.domain)
        const txtMatch = res.txt?.flat().some((t) => t === record.verificationToken)
        const cnameMatch = res.cname?.some(isAllowedCname)
        if (txtMatch || cnameMatch) {
          isVerified = true
        }
      } else {
        // Dynamic import to avoid bundling node:dns in client component trees
        const dns = await import('node:dns/promises')
        try {
          const txtRecords = await dns.resolveTxt(challengeHost)
          if (txtRecords.flat().some((t) => t === record.verificationToken)) {
            isVerified = true
          }
        } catch {
          // TXT lookup failed, try CNAME
        }

        if (!isVerified) {
          try {
            const cnames = await dns.resolveCname(record.domain)
            if (cnames.some(isAllowedCname)) {
              isVerified = true
            }
          } catch {
            // CNAME lookup failed
          }
        }
      }
    } catch {
      isVerified = false
    }

    if (!isVerified) {
      return {
        success: false,
        message: `Chưa tìm thấy bản ghi DNS hợp lệ. Vui lòng tạo bản ghi TXT "${challengeHost}" với giá trị "${record.verificationToken}" hoặc CNAME trỏ về "${cnameTarget}".`,
        domain: record as CustomDomainRecord,
      }
    }

    // Mark as ACTIVE and SSL ISSUED
    const updated = await prisma.customDomain.update({
      where: { id: domainId },
      data: {
        status: 'ACTIVE',
        verifiedAt: new Date(),
        sslStatus: 'ISSUED',
      },
    })

    // Invalidate routing cache for this custom domain
    await triggerTenantCacheInvalidation({ customDomain: updated.domain })

    return {
      success: true,
      message: 'Xác thực tên miền thành công! Tên miền đã sẵn sàng hoạt động.',
      domain: updated as CustomDomainRecord,
    }
  }

  /**
   * Delete custom domain
   */
  static async deleteDomain(organizationId: string, domainId: string): Promise<void> {
    const existing = await prisma.customDomain.findFirst({
      where: { id: domainId, organizationId },
      select: { domain: true },
    })

    await prisma.customDomain.updateMany({
      where: { id: domainId, organizationId },
      data: {
        deletedAt: new Date(),
        status: 'SUSPENDED',
      },
    })

    if (existing?.domain) {
      await triggerTenantCacheInvalidation({ customDomain: existing.domain })
    }
  }

  /**
   * Resolve tenant info by custom domain
   */
  static async resolveTenantByCustomDomain(domain: string) {
    const clean = this.normalizeDomain(domain)
    const customDomain = await prisma.customDomain.findFirst({
      where: {
        domain: clean,
        status: 'ACTIVE',
        deletedAt: null,
      },
      include: {
        organization: {
          select: {
            id: true,
            slug: true,
            name: true,
            timezone: true,
            currency: true,
            planTier: true,
          },
        },
      },
    })

    if (!customDomain || !customDomain.organization) {
      return null
    }

    return {
      organizationId: customDomain.organization.id,
      slug: customDomain.organization.slug,
      name: customDomain.organization.name,
      timezone: customDomain.organization.timezone,
      currency: customDomain.organization.currency ?? 'VND',
      planTier: customDomain.organization.planTier,
    }
  }
}
