import { withTenantContext } from '@stuvin/db'
import {
  type TenantContext,
  type CreateCommentDTO,
  PostNotFoundError,
  PostArchivedError,
  InvalidReplyDepthError,
  InvalidParentCommentError,
  IdempotencyConflictError,
  CustomerPortalAccessInactiveError,
} from './types'
import {
  CommunityAccessEvaluatorService,
  defaultCommunityAccessEvaluatorService,
} from './access-evaluator.service'
import {
  DistributedRateLimiter,
  defaultCommunityRateLimiter,
  computePayloadHash,
} from './policies'

export class CommunityCommentService {
  constructor(
    private readonly accessEvaluator: CommunityAccessEvaluatorService = defaultCommunityAccessEvaluatorService,
    private readonly rateLimiter: DistributedRateLimiter = defaultCommunityRateLimiter,
  ) {}

  /**
   * Creates a top-level comment or a 1-level reply to a community post.
   */
  async createComment(ctx: TenantContext, postId: string, dto: CreateCommentDTO) {
    const { organizationId, customerProfileId, staffProfileId, isStaff, userId } = ctx
    const actorId = customerProfileId || staffProfileId || userId || 'unknown_actor'

    const payloadHash = computePayloadHash({
      postId,
      parentCommentId: dto.parentCommentId || null,
      body: dto.body.trim(),
    })

    return withTenantContext(organizationId, async (tx) => {
      if (!isStaff) await this.accessEvaluator.requireActiveCustomer(ctx, tx, true)
      await tx.$queryRaw`SELECT id FROM community_posts WHERE id=${postId} AND "organizationId"=${organizationId} FOR UPDATE`
      await this.accessEvaluator.requirePostAccess(ctx, postId, { allowArchived: true }, tx)
      const post = await tx.communityPost.findFirst({
        where: { id: postId, organizationId },
      })

      if (!post) {
        throw new PostNotFoundError()
      }

      if (post.status === 'ARCHIVED' || post.archivedAt) {
        throw new PostArchivedError()
      }

      // 2. If customer, verify active CustomerPortalAccess
      if (!isStaff && customerProfileId) {
        const portalAccess = await tx.customerPortalAccess.findFirst({
          where: {
            organizationId,
            customerProfileId,
            ...(userId ? { userId } : {}),
            status: 'ACTIVE',
            deletedAt: null,
          },
        })
        if (!portalAccess) {
          throw new CustomerPortalAccessInactiveError()
        }
      }

      // 3. Parent comment validation for 1-level reply limit
      if (dto.parentCommentId) {
        const parent = await tx.communityComment.findFirst({
          where: {
            id: dto.parentCommentId,
            organizationId,
            postId,
          },
        })

        if (!parent) {
          throw new InvalidParentCommentError('Parent comment does not exist in this post')
        }

        if (parent.parentCommentId !== null) {
          throw new InvalidReplyDepthError('Cannot reply to a reply; maximum nesting depth is 1')
        }
      }

      // 4. Idempotency check prior to rate limiting
      if (dto.idempotencyKey) {
        const existing = await tx.communityComment.findFirst({
          where: {
            organizationId,
            idempotencyKey: dto.idempotencyKey,
          },
          include: {
            customerProfile: {
              select: { id: true, fullName: true },
            },
          },
        })

        if (existing) {
          if (existing.payloadHash !== payloadHash || existing.postId !== postId || existing.customerProfileId !== (isStaff ? null : customerProfileId) || (isStaff && existing.staffProfileId !== (staffProfileId ?? userId))) {
            throw new IdempotencyConflictError()
          }
          return existing
        }
      }

      // 5. Distributed rate limit check (serialized via pg_advisory_xact_lock)
      await this.rateLimiter.checkRateLimit({
        organizationId,
        actorId,
        subjectId: postId,
        category: 'CREATE_COMMENT',
        maxLimit: 30,
        windowMs: 60 * 1000,
        transaction: tx,
      })

      // 6. Insert comment
      return tx.communityComment.create({
        data: {
          organizationId,
          postId,
          customerProfileId: isStaff ? null : (customerProfileId ?? null),
          staffProfileId: isStaff ? (staffProfileId ?? userId ?? null) : null,
          parentCommentId: dto.parentCommentId ?? null,
          body: dto.body.trim(),
          status: 'VISIBLE',
          idempotencyKey: dto.idempotencyKey,
          payloadHash,
        },
        include: {
          customerProfile: {
            select: { id: true, fullName: true },
          },
        },
      })
    })
  }

  /**
   * Lists comments for a post, structured as top-level comments with 1-level nested replies.
   */
  async listComments(ctx: TenantContext, postId: string) {
    const { organizationId, isStaff } = ctx

    return withTenantContext(organizationId, async (tx) => {
      await this.accessEvaluator.requirePostAccess(ctx, postId, undefined, tx)
      const comments = await tx.communityComment.findMany({
        where: {
          organizationId,
          postId,
          ...(isStaff ? {} : { status: 'VISIBLE' }),
        },
        include: {
          customerProfile: {
            select: { id: true, fullName: true },
          },
        },
        orderBy: { createdAt: 'asc' },
      })

      // Group into top-level and replies
      const topLevel: Array<Record<string, unknown> & { replies: Record<string, unknown>[] }> = []
      const repliesByParent = new Map<string, Record<string, unknown>[]>()

      for (const c of comments) {
        const formatted = {
          id: c.id,
          postId: c.postId,
          authorName: c.customerProfile?.fullName || (c.staffProfileId ? 'Studio Team' : 'Member'),
          isStaff: !!c.staffProfileId,
          body: c.status === 'VISIBLE' ? c.body : (isStaff ? `[${c.status}] ${c.body}` : '[Comment removed by moderator]'),
          status: c.status,
          parentCommentId: c.parentCommentId,
          createdAt: c.createdAt,
          replies: [],
        }

        if (c.parentCommentId) {
          const list = repliesByParent.get(c.parentCommentId) ?? []
          list.push(formatted)
          repliesByParent.set(c.parentCommentId, list)
        } else {
          topLevel.push({ ...formatted, replies: [] })
        }
      }

      // Attach replies
      for (const item of topLevel) {
        item.replies = repliesByParent.get(item.id as string) ?? []
      }

      return topLevel
    })
  }
}

export const defaultCommunityCommentService = new CommunityCommentService()
