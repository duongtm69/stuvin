import { withTenantContext } from '@stuvin/db'
import {
  type TenantContext,
  type ModerateCommentDTO,
  type ModeratePostDTO,
  type CommunityModerationEntityType,
  PostNotFoundError,
  CrossTenantReferenceError,
} from './types'

export class CommunityModerationService {
  /**
   * Moderates a comment (HIDE, RESTORE, REMOVE) with append-only audit event.
   */
  async moderateComment(
    ctx: TenantContext,
    commentId: string,
    dto: ModerateCommentDTO,
  ) {
    const { organizationId, userId, staffProfileId } = ctx
    const actorId = staffProfileId || userId || 'staff_moderator'
    const now = new Date()

    return withTenantContext(organizationId, async (tx) => {
      const comment = await tx.communityComment.findFirst({
        where: { id: commentId, organizationId },
      })

      if (!comment) {
        throw new CrossTenantReferenceError('Comment not found')
      }

      let nextStatus: 'VISIBLE' | 'HIDDEN' | 'REMOVED' = 'VISIBLE'
      if (dto.action === 'HIDE') nextStatus = 'HIDDEN'
      else if (dto.action === 'REMOVE') nextStatus = 'REMOVED'
      else if (dto.action === 'RESTORE') nextStatus = 'VISIBLE'

      const updatedComment = await tx.communityComment.update({
        where: { id: commentId },
        data: {
          status: nextStatus,
          moderationReason: dto.reason.trim(),
          moderatedBy: actorId,
          moderatedAt: now,
        },
      })

      await tx.communityModerationEvent.create({
        data: {
          organizationId,
          entityType: 'COMMENT',
          entityId: commentId,
          action: dto.action,
          reason: dto.reason.trim(),
          actorId,
          occurredAt: now,
          postId: comment.postId,
        },
      })

      return updatedComment
    })
  }

  /**
   * Moderates a post (HIDE, ARCHIVE, RESTORE).
   */
  async moderatePost(
    ctx: TenantContext,
    postId: string,
    dto: ModeratePostDTO,
  ) {
    const { organizationId, userId, staffProfileId } = ctx
    const actorId = staffProfileId || userId || 'staff_moderator'
    const now = new Date()

    return withTenantContext(organizationId, async (tx) => {
      const post = await tx.communityPost.findFirst({
        where: { id: postId, organizationId },
      })

      if (!post) {
        throw new PostNotFoundError()
      }

      let nextStatus = post.status
      if (dto.action === 'ARCHIVE') nextStatus = 'ARCHIVED'
      else if (dto.action === 'HIDE') nextStatus = 'DRAFT'
      else if (dto.action === 'RESTORE') nextStatus = 'PUBLISHED'

      const updatedPost = await tx.communityPost.update({
        where: { id: postId },
        data: {
          status: nextStatus,
          archivedAt: dto.action === 'ARCHIVE' ? now : post.archivedAt,
          version: { increment: 1 },
        },
      })

      await tx.communityModerationEvent.create({
        data: {
          organizationId,
          entityType: 'POST',
          entityId: postId,
          action: dto.action,
          reason: dto.reason.trim(),
          actorId,
          occurredAt: now,
          postId,
        },
      })

      return updatedPost
    })
  }

  /**
   * Lists moderation audit events for staff inspection.
   */
  async listModerationEvents(
    ctx: TenantContext,
    filter?: { entityType?: CommunityModerationEntityType; entityId?: string },
  ) {
    const { organizationId } = ctx

    return withTenantContext(organizationId, async (tx) => {
      return tx.communityModerationEvent.findMany({
        where: {
          organizationId,
          ...(filter?.entityType ? { entityType: filter.entityType } : {}),
          ...(filter?.entityId ? { entityId: filter.entityId } : {}),
        },
        orderBy: { occurredAt: 'desc' },
        take: 100,
      })
    })
  }
}

export const defaultCommunityModerationService = new CommunityModerationService()
