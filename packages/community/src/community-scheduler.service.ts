import { platformPrisma, withTenantContext, type PrismaClient } from '@stuvin/db'

export interface SchedulerProcessResult {
  claimedCount: number
  publishedCount: number
  blockedCount: number
  errors: Array<{ postId: string; error: string }>
}

export class CommunitySchedulerService {
  constructor(private readonly db: PrismaClient = platformPrisma) {}

  /**
   * Processes all due scheduled community posts across organizations with lease locking and crash recovery.
   */
  async processDuePosts(
    workerId = `worker_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    batchSize = 20,
    leaseDurationMs = 30000,
  ): Promise<SchedulerProcessResult> {
    const now = new Date()
    const leaseExpiry = new Date(now.getTime() + leaseDurationMs)

    // 1. Claim due SCHEDULED posts using database lease lock (cross-tenant privileged scan)
    const candidatePosts = await this.db.communityPost.findMany({
      where: {
        status: 'SCHEDULED',
        publishAt: { lte: now },
        OR: [
          { leaseLockedUntil: null },
          { leaseLockedUntil: { lt: now } }, // Lease expired (worker crash recovery)
        ],
      },
      take: batchSize,
      select: { id: true, version: true, organizationId: true },
    })

    const claimedPosts: Array<{ id: string; organizationId: string }> = []

    for (const cand of candidatePosts) {
      const claimResult = await this.db.communityPost.updateMany({
        where: {
          id: cand.id,
          status: 'SCHEDULED',
          version: cand.version,
          OR: [
            { leaseLockedUntil: null },
            { leaseLockedUntil: { lt: now } },
          ],
        },
        data: {
          leaseLockedBy: workerId,
          leaseLockedUntil: leaseExpiry,
        },
      })

      if (claimResult.count > 0) {
        claimedPosts.push({ id: cand.id, organizationId: cand.organizationId })
      }
    }

    let publishedCount = 0
    let blockedCount = 0
    const errors: Array<{ postId: string; error: string }> = []

    // 2. Process each claimed post within its tenant context
    for (const claimed of claimedPosts) {
      const postId = claimed.id
      const organizationId = claimed.organizationId

      try {
        await withTenantContext(organizationId, async (tx) => {
          const post = await tx.communityPost.findUnique({
            where: { id: postId },
            include: {
              audiences: true,
            },
          })

          if (!post || post.status !== 'SCHEDULED') {
            return
          }

          // Verify that target access tiers are still ACTIVE
          let hasArchivedTier = false
          for (const aud of post.audiences) {
            if (aud.audienceType === 'ACCESS_TIER' && aud.accessTierId) {
              const tier = await tx.communityAccessTier.findFirst({
                where: { id: aud.accessTierId, organizationId, deletedAt: null },
              })
              if (!tier || tier.status === 'ARCHIVED') {
                hasArchivedTier = true
                break
              }
            }
          }

          if (hasArchivedTier) {
            // Block publish and return to DRAFT with moderation event
            await tx.communityPost.update({
              where: { id: postId },
              data: {
                status: 'DRAFT',
                publishAt: null,
                leaseLockedBy: null,
                leaseLockedUntil: null,
                version: { increment: 1 },
              },
            })

            await tx.communityModerationEvent.create({
              data: {
                organizationId,
                entityType: 'POST',
                entityId: postId,
                action: 'HIDE',
                reason: 'Scheduled publishing blocked: one or more target access tiers were archived prior to publish time',
                actorId: 'system:scheduler',
                occurredAt: now,
                postId,
              },
            })

            blockedCount++
            return
          }

          // 3. Atomically transition post to PUBLISHED and clear lease
          await tx.communityPost.update({
            where: { id: postId },
            data: {
              status: 'PUBLISHED',
              publishedAt: now,
              leaseLockedBy: null,
              leaseLockedUntil: null,
              version: { increment: 1 },
            },
          })

          publishedCount++
        })
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err)
        errors.push({ postId, error: errMsg })

        // Release lease lock on failure
        await this.db.communityPost.updateMany({
          where: { id: postId, leaseLockedBy: workerId },
          data: {
            leaseLockedBy: null,
            leaseLockedUntil: null,
          },
        })
      }
    }

    return {
      claimedCount: claimedPosts.length,
      publishedCount,
      blockedCount,
      errors,
    }
  }
}

export const defaultCommunitySchedulerService = new CommunitySchedulerService()
