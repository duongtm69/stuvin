import { withTenantContext } from '@stuvin/db'
import {
  type TenantContext,
  type ToggleReactionDTO,
  PostNotFoundError,
  PostArchivedError,
  CommunityAccessDeniedError,
} from './types'
import {
  CommunityAccessEvaluatorService,
  defaultCommunityAccessEvaluatorService,
} from './access-evaluator.service'

export class CommunityReactionService {
  constructor(
    private readonly accessEvaluator: CommunityAccessEvaluatorService = defaultCommunityAccessEvaluatorService,
  ) {}

  /**
   * Sets, updates, or removes a customer's reaction to a community post.
   */
  async toggleReaction(ctx: TenantContext, postId: string, dto: ToggleReactionDTO) {
    const { organizationId, customerProfileId } = ctx

    if (!customerProfileId) {
      throw new CommunityAccessDeniedError('Only customers can react to community posts')
    }

    return withTenantContext(organizationId, async (tx) => {
      await this.accessEvaluator.requireActiveCustomer(ctx, tx, true)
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

      if (!dto.type) {
        // Remove reaction if exists
        await tx.communityReaction.deleteMany({
          where: {
            organizationId,
            postId,
            customerProfileId,
          },
        })
        return { activeReaction: null }
      }

      // Upsert unique reaction atomically
      const reaction = await tx.communityReaction.upsert({
        where: {
          organizationId_postId_customerProfileId: {
            organizationId,
            postId,
            customerProfileId,
          },
        },
        create: {
          organizationId,
          postId,
          customerProfileId,
          type: dto.type,
        },
        update: {
          type: dto.type,
        },
      })

      return { activeReaction: reaction.type }
    })
  }

  /**
   * Gets aggregate reaction breakdown for a post.
   */
  async getReactionSummary(ctx: TenantContext, postId: string) {
    const { organizationId, customerProfileId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      await this.accessEvaluator.requirePostAccess(ctx, postId, undefined, tx)
      const reactions = await tx.communityReaction.groupBy({
        by: ['type'],
        where: { organizationId, postId },
        _count: { _all: true },
      })

      const counts: { LIKE: number; LOVE: number; CELEBRATE: number; total: number } = {
        LIKE: 0,
        LOVE: 0,
        CELEBRATE: 0,
        total: 0,
      }

      for (const r of reactions) {
        if (r.type === 'LIKE' || r.type === 'LOVE' || r.type === 'CELEBRATE') {
          counts[r.type] = r._count._all
        }
        counts.total += r._count._all
      }

      let myReaction: string | null = null
      if (customerProfileId) {
        const userReaction = await tx.communityReaction.findUnique({
          where: {
            organizationId_postId_customerProfileId: {
              organizationId,
              postId,
              customerProfileId,
            },
          },
        })
        myReaction = userReaction?.type || null
      }

      return {
        LIKE: counts.LIKE,
        LOVE: counts.LOVE,
        CELEBRATE: counts.CELEBRATE,
        total: counts.total,
        myReaction,
      }
    })
  }
}

export const defaultCommunityReactionService = new CommunityReactionService()
