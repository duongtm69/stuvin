import { withTenantContext, type CustomerStatus, type Gender } from '@stuvin/db'
import { normalizeEmail, normalizePhone } from './contact-normalization'

export interface CreateCustomerInput {
  organizationId: string
  fullName: string
  preferredName?: string | undefined
  email?: string | undefined
  phone?: string | undefined
  country?: string | undefined
  dateOfBirth?: Date | undefined
  gender?: Gender | undefined
  avatarUrl?: string | undefined
  code?: string | undefined
  userId?: string | undefined
  locale?: string | undefined
  timezone?: string | undefined
}

export interface UpdateCustomerInput {
  organizationId: string
  id: string
  version?: number | undefined
  expectedVersion?: number | undefined
  fullName?: string | undefined
  preferredName?: string | null | undefined
  email?: string | null | undefined
  phone?: string | null | undefined
  country?: string | undefined
  dateOfBirth?: Date | null | undefined
  gender?: Gender | null | undefined
  avatarUrl?: string | null | undefined
  locale?: string | undefined
  timezone?: string | undefined
  status?: CustomerStatus | undefined
}

export interface ListCustomersQuery {
  organizationId: string
  search?: string | undefined
  status?: CustomerStatus | undefined
  tagIds?: string[] | undefined
  page?: number | undefined
  pageSize?: number | undefined
}

export function isCustomerOperational(customer: { status: CustomerStatus; deletedAt?: Date | null }): boolean {
  return customer.status === 'ACTIVE' && customer.deletedAt === null
}

export function assertCustomerOperational(customer: { id?: string; status: CustomerStatus; deletedAt?: Date | null }): void {
  if (customer.status !== 'ACTIVE' || customer.deletedAt !== null) {
    throw new Error(
      `CUSTOMER_NOT_OPERATIONAL: Customer profile ${customer.id || ''} is not active (${customer.status}) or has been deleted`
    )
  }
}

export class CustomerProfileService {
  /**
   * Create a new CustomerProfile with strict tenant scoping, contact normalization,
   * and registered customer uniqueness protection.
   */
  static async createProfile(input: CreateCustomerInput, customTx?: any) {
    if (!input.organizationId) {
      throw new Error('organizationId is required')
    }
    if (!input.fullName || input.fullName.trim() === '') {
      throw new Error('fullName is required')
    }

    const code = input.code || `CUST-${Math.floor(100000 + Math.random() * 900000)}`
    const emailNormalized = normalizeEmail(input.email)
    const phoneNormalized = normalizePhone(input.phone, input.country)

    const execute = async (tx: any) => {
      // Enforce registered customer single-profile invariant with transaction-level advisory lock
      if (input.userId) {
        await tx.$executeRawUnsafe(
          'SELECT pg_advisory_xact_lock(hashtext($1))',
          `${input.organizationId}:${input.userId}:reg_cust_lock`
        )

        const existing = await tx.customerProfile.findFirst({
          where: {
            organizationId: input.organizationId,
            userId: input.userId,
            deletedAt: null,
          },
        })
        if (existing) {
          throw new Error('DUPLICATE_REGISTERED_CUSTOMER: User already has an active customer profile in this tenant')
        }
      }

      return tx.customerProfile.create({
        data: {
          organizationId: input.organizationId,
          fullName: input.fullName.trim(),
          preferredName: input.preferredName?.trim() || null,
          email: input.email?.trim() || null,
          emailNormalized,
          phone: input.phone?.trim() || null,
          phoneNormalized,
          dateOfBirth: input.dateOfBirth || null,
          gender: input.gender || null,
          avatarUrl: input.avatarUrl || null,
          code,
          userId: input.userId || null,
          locale: input.locale || 'vi-VN',
          timezone: input.timezone || 'Asia/Ho_Chi_Minh',
          status: 'ACTIVE',
          version: 1,
        },
      })
    }

    if (customTx) {
      return execute(customTx)
    }
    return withTenantContext(input.organizationId, execute)
  }

  /**
   * Get a CustomerProfile by ID with tenant isolation verification.
   */
  static async getProfileById(organizationId: string, id: string) {
    if (!organizationId || !id) {
      throw new Error('organizationId and id are required')
    }

    return withTenantContext(organizationId, async (tx) => {
      const profile = await tx.customerProfile.findFirst({
        where: {
          id,
          organizationId,
          deletedAt: null,
        },
        include: {
          tagAssignments: {
            include: {
              tag: true,
            },
          },
          customFieldValues: {
            include: {
              fieldDefinition: true,
            },
          },
          communicationPrefs: true,
          relationships: {
            include: {
              relatedCustomer: true,
            },
          },
          relatedRelationships: {
            include: {
              customer: true,
            },
          },
          notes: {
            where: { deletedAt: null },
            orderBy: { createdAt: 'desc' },
          },
          timelineEvents: {
            orderBy: { occurredAt: 'desc' },
          },
        },
      })

      if (!profile) {
        throw new Error('CustomerProfile not found or access denied')
      }

      return profile
    })
  }

  /**
   * List CustomerProfiles for an organization with pagination, search, and tag filtering.
   */
  static async listProfiles(query: ListCustomersQuery) {
    const page = query.page && query.page > 0 ? query.page : 1
    const pageSize = query.pageSize && query.pageSize > 0 ? query.pageSize : 20
    const skip = (page - 1) * pageSize

    const cleanSearch = query.search?.trim()
    const searchNormalizedEmail = normalizeEmail(cleanSearch)
    const searchCleanPhone = cleanSearch ? cleanSearch.replace(/[\s().-]/g, '') : undefined

    const whereClause: import('@stuvin/db').Prisma.CustomerProfileWhereInput = {
      organizationId: query.organizationId,
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(cleanSearch
        ? {
            OR: [
              { fullName: { contains: cleanSearch, mode: 'insensitive' } },
              { email: { contains: cleanSearch, mode: 'insensitive' } },
              ...(searchNormalizedEmail ? [{ emailNormalized: { contains: searchNormalizedEmail } }] : []),
              { phone: { contains: cleanSearch, mode: 'insensitive' } },
              ...(searchCleanPhone ? [{ phoneNormalized: { contains: searchCleanPhone } }] : []),
              { code: { contains: cleanSearch, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.tagIds && query.tagIds.length > 0
        ? {
            tagAssignments: {
              some: {
                tagId: { in: query.tagIds },
              },
            },
          }
        : {}),
    }

    return withTenantContext(query.organizationId, async (tx) => {
      const [items, total] = await Promise.all([
        tx.customerProfile.findMany({
          where: whereClause,
          include: {
            tagAssignments: {
              include: {
                tag: true,
              },
            },
            relationships: {
              include: {
                relatedCustomer: true,
              },
            },
            relatedRelationships: {
              include: {
                customer: true,
              },
            },
            notes: {
              where: { deletedAt: null },
              orderBy: { createdAt: 'desc' },
            },
            timelineEvents: {
              orderBy: { occurredAt: 'desc' },
            },
          },
          orderBy: { createdAt: 'desc' },
          skip,
          take: pageSize,
        }),
        tx.customerProfile.count({ where: whereClause }),
      ])

      return {
        items,
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      }
    })
  }

  /**
   * Update CustomerProfile with atomic Optimistic Concurrency Control (OCC).
   * Requires expectedVersion to prevent lost updates.
   */
  static async updateProfile(input: UpdateCustomerInput) {
    const { organizationId, id, version, expectedVersion: explicitExpectedVersion, country, ...data } = input
    const expectedVersion = explicitExpectedVersion ?? version

    if (expectedVersion === undefined || expectedVersion === null || Number.isNaN(expectedVersion)) {
      throw new Error('VERSION_REQUIRED: expectedVersion is required for updating CustomerProfile')
    }

    return withTenantContext(organizationId, async (tx) => {
      // Build atomic update payload
      const updateData: import('@stuvin/db').Prisma.CustomerProfileUpdateManyMutationInput = {
        version: { increment: 1 },
      }

      if (data.fullName !== undefined) updateData.fullName = data.fullName.trim()
      if (data.preferredName !== undefined) updateData.preferredName = data.preferredName?.trim() || null
      if (data.email !== undefined) {
        updateData.email = data.email?.trim() || null
        updateData.emailNormalized = normalizeEmail(data.email)
      }
      if (data.phone !== undefined) {
        updateData.phone = data.phone?.trim() || null
        updateData.phoneNormalized = normalizePhone(data.phone, country)
      }
      if (data.dateOfBirth !== undefined) updateData.dateOfBirth = data.dateOfBirth
      if (data.gender !== undefined) updateData.gender = data.gender
      if (data.avatarUrl !== undefined) updateData.avatarUrl = data.avatarUrl
      if (data.locale !== undefined) updateData.locale = data.locale
      if (data.timezone !== undefined) updateData.timezone = data.timezone
      if (data.status !== undefined) updateData.status = data.status

      const result = await tx.customerProfile.updateMany({
        where: {
          id,
          organizationId,
          version: expectedVersion,
          deletedAt: null,
        },
        data: updateData,
      })

      if (result.count === 0) {
        const existing = await tx.customerProfile.findFirst({
          where: { id, organizationId },
          select: { id: true, deletedAt: true, version: true },
        })

        if (!existing || existing.deletedAt !== null) {
          throw new Error('CustomerProfile not found or access denied')
        }

        throw new Error('CONCURRENCY_CONFLICT: CustomerProfile has been modified by another process')
      }

      return tx.customerProfile.findUniqueOrThrow({
        where: { id },
      })
    })
  }

  /**
   * Archive a CustomerProfile (Logical Archive).
   */
  static async archiveProfile(organizationId: string, id: string, actorUserId?: string) {
    return withTenantContext(organizationId, async (tx) => {
      const existing = await tx.customerProfile.findFirst({
        where: { id, organizationId, deletedAt: null },
      })

      if (!existing) {
        throw new Error('CustomerProfile not found or access denied')
      }

      const archived = await tx.customerProfile.update({
        where: { id },
        data: {
          status: 'ARCHIVED',
          archivedAt: new Date(),
          archivedBy: actorUserId || null,
        },
      })

      return archived
    })
  }

  /**
   * Soft-delete a CustomerProfile while guaranteeing ARCHIVED status consistency.
   */
  static async deleteProfile(organizationId: string, id: string, actorUserId?: string) {
    return withTenantContext(organizationId, async (tx) => {
      const existing = await tx.customerProfile.findFirst({
        where: { id, organizationId, deletedAt: null },
      })

      if (!existing) {
        throw new Error('CustomerProfile not found or access denied')
      }

      const deleted = await tx.customerProfile.update({
        where: { id },
        data: {
          status: 'ARCHIVED',
          deletedAt: new Date(),
          deletedBy: actorUserId || null,
        },
      })

      return deleted
    })
  }

  /**
   * Authoritative operational guard for booking / scheduling / checkout eligibility.
   */
  static async assertCustomerEligibleForBooking(organizationId: string, customerId: string) {
    return withTenantContext(organizationId, async (tx) => {
      const customer = await tx.customerProfile.findFirst({
        where: { id: customerId, organizationId },
        select: { id: true, status: true, deletedAt: true },
      })
      if (!customer) {
        throw new Error(`CUSTOMER_NOT_FOUND: Customer profile ${customerId} not found in organization`)
      }
      assertCustomerOperational(customer)
      return customer
    })
  }
}
