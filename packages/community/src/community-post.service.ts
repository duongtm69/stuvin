import { withTenantContext } from '@stuvin/db'
import {
  type TenantContext,
  type CreateCommunityPostDTO,
  type CreatePostRevisionDTO,
  type SchedulePostDTO,
  PostNotFoundError,
  PostArchivedError,
  TierNotFoundError,
  TierArchivedError,
  ConcurrencyConflictError,
  RevisionImmutableError,
} from './types'
import { sanitizeContent } from './sanitizer'
import { normalizePublishAt } from './policies'

export class CommunityPostService {
  /**
   * Creates a new Studio-Authored Community Post in DRAFT status with initial revision 1.
   */
  async createPostDraft(ctx: TenantContext, dto: CreateCommunityPostDTO) {
    const { organizationId, staffProfileId, userId } = ctx
    const authorId = staffProfileId || userId || 'staff_author'

    return withTenantContext(organizationId, async (tx) => {
      // 1. Validate audience access tiers
      for (const aud of dto.audiences) {
        if (aud.audienceType === 'ACCESS_TIER') {
          if (!aud.accessTierId) {
            throw new TierNotFoundError('accessTierId is required for ACCESS_TIER audience')
          }
          const tier = await tx.communityAccessTier.findFirst({
            where: { id: aud.accessTierId, organizationId, deletedAt: null },
          })
          if (!tier) {
            throw new TierNotFoundError(`Access tier ${aud.accessTierId} not found`)
          }
          if (tier.status === 'ARCHIVED') {
            throw new TierArchivedError(`Access tier ${tier.name} is archived`)
          }
        }
      }

      // 2. Sanitize title and body + compute SHA-256 checksum
      const { sanitizedTitle, sanitizedBody, checksum } = sanitizeContent(
        dto.title,
        dto.body,
        dto.bodyFormat,
      )

      // Create Post
      const post = await tx.communityPost.create({
        data: {
          organizationId,
          authorStaffProfileId: authorId,
          status: 'DRAFT',
          timezone: dto.timezone || 'UTC',
          publishAt: dto.publishAt ? normalizePublishAt(dto.publishAt, dto.timezone) : null,
          version: 1,
        },
      })

      // Create Initial Revision (Revision 1)
      const revision = await tx.communityPostRevision.create({
        data: {
          organizationId,
          postId: post.id,
          revisionNumber: 1,
          title: sanitizedTitle,
          body: sanitizedBody,
          bodyFormat: dto.bodyFormat || 'TEXT',
          checksum,
          createdByStaffProfileId: authorId,
        },
      })

      // Link currentRevisionId
      await tx.communityPost.update({
        where: { id: post.id },
        data: { currentRevisionId: revision.id },
      })

      // Create Audiences
      for (const aud of dto.audiences) {
        await tx.communityPostAudience.create({
          data: {
            organizationId,
            postId: post.id,
            audienceType: aud.audienceType,
            accessTierId: aud.audienceType === 'ACCESS_TIER' ? (aud.accessTierId ?? null) : null,
          },
        })
      }

      return tx.communityPost.findUnique({
        where: { id: post.id },
        include: {
          revisions: true,
          audiences: true,
        },
      })
    })
  }

  /**
   * Creates a new immutable revision for a post with OCC check.
   */
  async createRevision(ctx: TenantContext, postId: string, dto: CreatePostRevisionDTO) {
    const { organizationId, staffProfileId, userId } = ctx
    const authorId = staffProfileId || userId || 'staff_author'

    return withTenantContext(organizationId, async (tx) => {
      const post = await tx.communityPost.findFirst({
        where: { id: postId, organizationId },
        include: {
          revisions: {
            orderBy: { revisionNumber: 'desc' },
            take: 1,
          },
          audiences: true,
        },
      })

      if (!post) {
        throw new PostNotFoundError()
      }

      if (post.status === 'ARCHIVED') {
        throw new PostArchivedError()
      }

      if (post.version !== dto.expectedVersion) {
        throw new ConcurrencyConflictError()
      }

      // Validate updated audiences if provided
      if (dto.audiences) {
        for (const aud of dto.audiences) {
          if (aud.audienceType === 'ACCESS_TIER') {
            if (!aud.accessTierId) {
              throw new TierNotFoundError('accessTierId is required for ACCESS_TIER audience')
            }
            const tier = await tx.communityAccessTier.findFirst({
              where: { id: aud.accessTierId, organizationId, deletedAt: null },
            })
            if (!tier) {
              throw new TierNotFoundError()
            }
            if (tier.status === 'ARCHIVED') {
              throw new TierArchivedError()
            }
          }
        }
      }

      // Sanitize new revision
      const { sanitizedTitle, sanitizedBody, checksum } = sanitizeContent(
        dto.title,
        dto.body,
        dto.bodyFormat,
      )

      const nextRevisionNumber = (post.revisions[0]?.revisionNumber ?? 0) + 1

      // Atomic OCC check
      const updateCheck = await tx.communityPost.updateMany({
        where: { id: post.id, version: dto.expectedVersion },
        data: { version: { increment: 1 } },
      })
      if (updateCheck.count === 0) {
        throw new ConcurrencyConflictError()
      }

      const revision = await tx.communityPostRevision.create({
        data: {
          organizationId,
          postId: post.id,
          revisionNumber: nextRevisionNumber,
          title: sanitizedTitle,
          body: sanitizedBody,
          bodyFormat: dto.bodyFormat || 'TEXT',
          checksum,
          createdByStaffProfileId: authorId,
        },
      })

      // If audiences updated, replace them
      if (dto.audiences) {
        await tx.communityPostAudience.deleteMany({
          where: { postId: post.id },
        })
        for (const aud of dto.audiences) {
          await tx.communityPostAudience.create({
            data: {
              organizationId,
              postId: post.id,
              audienceType: aud.audienceType,
              accessTierId: aud.audienceType === 'ACCESS_TIER' ? (aud.accessTierId ?? null) : null,
            },
          })
        }
      }

      // Update post currentRevisionId
      await tx.communityPost.update({
        where: { id: post.id },
        data: {
          currentRevisionId: revision.id,
        },
      })

      return tx.communityPost.findUniqueOrThrow({
        where: { id: post.id },
        include: {
          revisions: {
            orderBy: { revisionNumber: 'desc' },
          },
          audiences: true,
        },
      })
    })
  }

  /**
   * Schedules a post for future publishing.
   */
  async schedulePost(ctx: TenantContext, postId: string, dto: SchedulePostDTO) {
    const { organizationId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      const post = await tx.communityPost.findFirst({
        where: { id: postId, organizationId },
        include: {
          audiences: true,
        },
      })

      if (!post) {
        throw new PostNotFoundError()
      }

      if (post.status === 'ARCHIVED') {
        throw new PostArchivedError()
      }

      if (post.status === 'PUBLISHED') {
        throw new RevisionImmutableError('Published posts cannot be rescheduled; create a new revision')
      }

      if (post.version !== dto.expectedVersion) {
        throw new ConcurrencyConflictError()
      }

      // Verify all target tiers are active
      for (const aud of post.audiences) {
        if (aud.audienceType === 'ACCESS_TIER' && aud.accessTierId) {
          const tier = await tx.communityAccessTier.findFirst({
            where: { id: aud.accessTierId, organizationId, deletedAt: null },
          })
          if (!tier || tier.status === 'ARCHIVED') {
            throw new TierArchivedError(`Target access tier ${tier?.name ?? aud.accessTierId} is archived`)
          }
        }
      }

      const publishAtUtc = normalizePublishAt(dto.publishAt, dto.timezone)

      const updateCheck = await tx.communityPost.updateMany({
        where: { id: postId, version: dto.expectedVersion },
        data: {
          status: 'SCHEDULED',
          publishAt: publishAtUtc,
          timezone: dto.timezone || 'UTC',
          version: { increment: 1 },
        },
      })

      if (updateCheck.count === 0) {
        throw new ConcurrencyConflictError()
      }

      return tx.communityPost.findUniqueOrThrow({
        where: { id: postId },
        include: {
          revisions: true,
          audiences: true,
        },
      })
    })
  }

  /**
   * Unschedules a scheduled post back to DRAFT.
   */
  async unschedulePost(ctx: TenantContext, postId: string, expectedVersion: number) {
    const { organizationId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      const post = await tx.communityPost.findFirst({
        where: { id: postId, organizationId },
      })

      if (!post) {
        throw new PostNotFoundError()
      }

      if (post.status === 'ARCHIVED') {
        throw new PostArchivedError()
      }

      if (post.version !== expectedVersion) {
        throw new ConcurrencyConflictError()
      }

      const updateCheck = await tx.communityPost.updateMany({
        where: { id: postId, version: expectedVersion },
        data: {
          status: 'DRAFT',
          publishAt: null,
          version: { increment: 1 },
        },
      })

      if (updateCheck.count === 0) {
        throw new ConcurrencyConflictError()
      }

      return tx.communityPost.findUniqueOrThrow({
        where: { id: postId },
        include: {
          revisions: true,
          audiences: true,
        },
      })
    })
  }

  /**
   * Publishes a post immediately.
   */
  async publishPost(ctx: TenantContext, postId: string, expectedVersion: number) {
    const { organizationId } = ctx
    const now = new Date()

    return withTenantContext(organizationId, async (tx) => {
      const post = await tx.communityPost.findFirst({
        where: { id: postId, organizationId },
        include: {
          audiences: true,
          revisions: {
            orderBy: { revisionNumber: 'desc' },
            take: 1,
          },
        },
      })

      if (!post) {
        throw new PostNotFoundError()
      }

      if (post.status === 'ARCHIVED') {
        throw new PostArchivedError()
      }

      if (post.version !== expectedVersion) {
        throw new ConcurrencyConflictError()
      }

      // Verify all target tiers are active
      for (const aud of post.audiences) {
        if (aud.audienceType === 'ACCESS_TIER' && aud.accessTierId) {
          const tier = await tx.communityAccessTier.findFirst({
            where: { id: aud.accessTierId, organizationId, deletedAt: null },
          })
          if (!tier || tier.status === 'ARCHIVED') {
            throw new TierArchivedError(`Target access tier ${tier?.name ?? aud.accessTierId} is archived`)
          }
        }
      }

      const updateCheck = await tx.communityPost.updateMany({
        where: { id: postId, version: expectedVersion },
        data: {
          status: 'PUBLISHED',
          publishedAt: now,
          version: { increment: 1 },
        },
      })

      if (updateCheck.count === 0) {
        throw new ConcurrencyConflictError()
      }

      return tx.communityPost.findUniqueOrThrow({
        where: { id: postId },
        include: {
          revisions: {
            orderBy: { revisionNumber: 'desc' },
          },
          audiences: true,
        },
      })
    })
  }

  /**
   * Archives a post.
   */
  async archivePost(ctx: TenantContext, postId: string, expectedVersion: number) {
    const { organizationId, userId } = ctx
    const now = new Date()

    return withTenantContext(organizationId, async (tx) => {
      const post = await tx.communityPost.findFirst({
        where: { id: postId, organizationId },
      })

      if (!post) {
        throw new PostNotFoundError()
      }

      if (post.version !== expectedVersion) {
        throw new ConcurrencyConflictError()
      }

      const updateCheck = await tx.communityPost.updateMany({
        where: { id: postId, version: expectedVersion },
        data: {
          status: 'ARCHIVED',
          archivedAt: now,
          version: { increment: 1 },
        },
      })

      if (updateCheck.count === 0) {
        throw new ConcurrencyConflictError()
      }

      // Record moderation event for post archive
      await tx.communityModerationEvent.create({
        data: {
          organizationId,
          entityType: 'POST',
          entityId: postId,
          action: 'ARCHIVE',
          reason: 'Post archived by staff',
          actorId: userId || 'system',
          occurredAt: now,
          postId,
        },
      })

      return tx.communityPost.findUniqueOrThrow({ where: { id: postId } })
    })
  }

  /**
   * Gets a post by ID for staff administration.
   */
  async getPostById(ctx: TenantContext, postId: string) {
    const { organizationId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      const post = await tx.communityPost.findFirst({
        where: { id: postId, organizationId },
        include: {
          revisions: {
            orderBy: { revisionNumber: 'desc' },
          },
          audiences: {
            include: {
              accessTier: true,
            },
          },
          _count: {
            select: {
              comments: true,
              reactions: true,
            },
          },
        },
      })

      if (!post) {
        throw new PostNotFoundError()
      }

      return post
    })
  }

  /**
   * Lists posts for staff management.
   */
  async listPosts(ctx: TenantContext, filter?: { status?: string }) {
    const { organizationId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      return tx.communityPost.findMany({
        where: {
          organizationId,
          ...(filter?.status ? { status: filter.status as import('./types').CommunityPostStatus } : {}),
        },
        include: {
          revisions: {
            orderBy: { revisionNumber: 'desc' },
            take: 1,
          },
          audiences: {
            include: {
              accessTier: true,
            },
          },
          _count: {
            select: {
              comments: true,
              reactions: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      })
    })
  }
}

export const defaultCommunityPostService = new CommunityPostService()
