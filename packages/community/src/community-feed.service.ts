import { withTenantContext, type Prisma } from '@stuvin/db'
import {
  type TenantContext,
  type FeedPaginationDTO,
  FeedPaginationSchema,
  CommunityAccessDeniedError,
} from './types'
import {
  CommunityAccessEvaluatorService,
  defaultCommunityAccessEvaluatorService,
} from './access-evaluator.service'

export interface CursorPayload {
  publishedAt: string
  id: string
}

export function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload)).toString('base64url')
}

export function decodeCursor(cursor: string): CursorPayload | null {
  try {
    if (cursor.length > 1000 || !/^[a-zA-Z0-9_-]+$/.test(cursor)) return null
    const json = Buffer.from(cursor, 'base64url').toString('utf8')
    const parsed = JSON.parse(json)
    if (parsed && typeof parsed.id === 'string' && parsed.id.length > 0 && parsed.id.length <= 200 && typeof parsed.publishedAt === 'string' && Number.isFinite(new Date(parsed.publishedAt).getTime()) && new Date(parsed.publishedAt).toISOString() === parsed.publishedAt) {
      return parsed
    }
    return null
  } catch {
    return null
  }
}

export class CommunityFeedService {
  constructor(
    private readonly accessEvaluator: CommunityAccessEvaluatorService = defaultCommunityAccessEvaluatorService,
  ) {}

  /**
   * Retrieves the personalized Community Feed for a customer or staff member.
   * Deterministic ordering by (publishedAt DESC, id DESC).
   */
  async getFeed(ctx: TenantContext, pagination: FeedPaginationDTO) {
    const { organizationId, customerProfileId, isStaff } = ctx
    const validated = FeedPaginationSchema.parse(pagination)
    const limit = validated.limit

    return withTenantContext(organizationId, async (tx) => {
      // 1. Determine allowed audience conditions
      let audienceWhereClause: Prisma.CommunityPostAudienceWhereInput

      if (isStaff) {
        audienceWhereClause = {}
      } else if (customerProfileId) {
        const eligibleTiers = new Set<string>()
        for (const profileId of ctx.customerProfileIds ?? [customerProfileId]) {
          const profileContext = { ...ctx, customerProfileId: profileId }
          await this.accessEvaluator.requireActiveCustomer(profileContext, tx)
          const evaluation = await this.accessEvaluator.evaluateCustomerTiers(profileContext, profileId, tx)
          evaluation.matchedTierIds.forEach(id => eligibleTiers.add(id))
        }

        audienceWhereClause = {
          OR: [
            { audienceType: 'ALL_ACTIVE_CUSTOMERS' },
            ...(eligibleTiers.size > 0
              ? [{ audienceType: 'ACCESS_TIER' as const, accessTierId: { in: [...eligibleTiers] } }]
              : []),
          ],
        }
      } else {
        // Unauthenticated / non-portal viewer has 0 access
        return {
          items: [],
          nextCursor: null,
          hasMore: false,
        }
      }

      // 2. Decode cursor if provided
      let cursorClause: Prisma.CommunityPostWhereInput = {}
      if (validated.cursor) {
        const decoded = decodeCursor(validated.cursor)
        if (!decoded) throw new CommunityAccessDeniedError('Invalid feed cursor')
        if (decoded) {
          const cursorDate = new Date(decoded.publishedAt)
          cursorClause = {
            OR: [
              { publishedAt: { lt: cursorDate } },
              {
                publishedAt: cursorDate,
                id: { lt: decoded.id },
              },
            ],
          }
        }
      }

      // 3. Query PUBLISHED posts matching audience criteria
      const posts = await tx.communityPost.findMany({
        where: {
          organizationId,
          status: 'PUBLISHED',
          publishedAt: { lte: new Date() },
          archivedAt: null,
          currentRevisionId: { not: null },
          audiences: {
            some: audienceWhereClause,
          },
          ...cursorClause,
        },
        include: {
          audiences: {
            include: {
              accessTier: { select: { id: true, name: true } },
            },
          },
          reactions: customerProfileId
            ? {
                where: { customerProfileId: { in: ctx.customerProfileIds ?? [customerProfileId] } },
                select: { type: true },
              }
            : false,
          _count: {
            select: {
              comments: { where: { status: 'VISIBLE' } },
              reactions: true,
            },
          },
        },
        orderBy: [
          { publishedAt: 'desc' },
          { id: 'desc' },
        ],
        take: limit + 1,
      })

      const hasMore = posts.length > limit
      const items = hasMore ? posts.slice(0, limit) : posts
      const revisions = await tx.communityPostRevision.findMany({ where: { organizationId, id: { in: items.flatMap(post => post.currentRevisionId ? [post.currentRevisionId] : []) }, postId: { in: items.map(post => post.id) } } })
      const revisionMap = new Map(revisions.map(revision => [revision.id, revision]))

      // Format feed items
      const feedItems = items.flatMap((post) => {
        const activeRev = post.currentRevisionId ? revisionMap.get(post.currentRevisionId) : undefined
        if (!activeRev || activeRev.postId !== post.id) return []
        return [{
          id: post.id,
          organizationId: post.organizationId,
          publishedAt: post.publishedAt,
          title: activeRev.title,
          body: activeRev.body,
          bodyFormat: activeRev.bodyFormat,
          revisionNumber: activeRev.revisionNumber,
          audiences: post.audiences.map((a) => ({
            audienceType: a.audienceType,
            accessTierId: a.accessTierId,
            tierName: a.accessTier?.name,
          })),
          commentCount: post._count.comments,
          reactionCount: post._count.reactions,
          myReaction: Array.isArray(post.reactions) && post.reactions.length > 0 ? post.reactions[0]?.type : null,
        }]
      })

      let nextCursor: string | null = null
      const lastItem = items[items.length - 1]
      if (hasMore && lastItem && lastItem.publishedAt) {
        nextCursor = encodeCursor({
          publishedAt: lastItem.publishedAt.toISOString(),
          id: lastItem.id,
        })
      }

      return {
        items: feedItems,
        nextCursor,
        hasMore,
      }
    })
  }

  /**
   * Retrieves single post detail for member viewing (with verified access check).
   */
  async getPostDetail(ctx: TenantContext, postId: string) {
    const { customerProfileId, organizationId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      // 1. Verify access strictly
      await this.accessEvaluator.requirePostAccess(ctx, postId, undefined, tx)

      const post = await tx.communityPost.findFirst({
        where: { id: postId, organizationId, status: 'PUBLISHED', publishedAt: { lte: new Date() }, archivedAt: null },
        include: {
          audiences: {
            include: { accessTier: { select: { id: true, name: true } } },
          },
          attachments: {
            include: { asset: true },
            orderBy: { sortOrder: 'asc' },
          },
          reactions: customerProfileId
            ? {
                where: { customerProfileId },
                select: { type: true },
              }
            : false,
          _count: {
            select: {
              comments: { where: { status: 'VISIBLE' } },
              reactions: true,
            },
          },
        },
      })

      if (!post) {
        return null
      }

      const activeRev = post.currentRevisionId ? await tx.communityPostRevision.findFirst({ where: { organizationId, postId, id: post.currentRevisionId } }) : null
      if (!activeRev) throw new CommunityAccessDeniedError()
      return {
        id: post.id,
        organizationId: post.organizationId,
        publishedAt: post.publishedAt,
        title: activeRev.title,
        body: activeRev.body,
        bodyFormat: activeRev.bodyFormat,
        revisionNumber: activeRev.revisionNumber,
        audiences: post.audiences.map((a) => ({
          audienceType: a.audienceType,
          accessTierId: a.accessTierId,
          tierName: a.accessTier?.name,
        })),
        attachments: (post.attachments || []).map((att) => ({
          id: att.id,
          assetId: att.assetId,
          sortOrder: att.sortOrder,
          asset: {
            id: att.asset.id,
            title: att.asset.title,
            mediaType: att.asset.mediaType,
            mimeType: att.asset.mimeType,
            durationSeconds: att.asset.durationSeconds,
            status: att.asset.status,
          },
        })),
        commentCount: post._count.comments,
        reactionCount: post._count.reactions,
        myReaction: Array.isArray(post.reactions) && post.reactions.length > 0 ? post.reactions[0]?.type : null,
      }
    })
  }
}

export const defaultCommunityFeedService = new CommunityFeedService()
