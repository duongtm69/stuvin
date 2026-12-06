import type { NextRequest } from 'next/server'
import { createHash } from 'node:crypto'
import { getUserPermissions, matchesScopedPermission } from '@stuvin/auth'
import { platformPrisma, withTenantContext, type Prisma } from '@stuvin/db'
import { CommunityAccessEvaluatorService, CommunityAccessDeniedError } from '@stuvin/community'
import { canReadMediaAsset, mediaAssetAudienceInclude } from '@stuvin/media'

type Tx = Prisma.TransactionClient
const evaluator = new CommunityAccessEvaluatorService()
export class CustomerCommunityError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}
export function communityResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}
export function communityError(error: unknown) {
  if (error instanceof CustomerCommunityError) return communityResponse({ error: error.message }, error.status)
  const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : 'UNEXPECTED_ERROR'
  console.error('[Customer Community] Operation failed', { code })
  return communityResponse({ error: 'Không thể xử lý nội dung cộng đồng.' }, 500)
}
export function requestedCommunityOrganization(request: NextRequest) {
  const values = [request.headers.get('x-org-id'), request.headers.get('x-tenant-id'), request.nextUrl.searchParams.get('organizationId')].filter((value): value is string => Boolean(value))
  if (new Set(values).size > 1 || values.some(value => value.length > 200)) throw new CustomerCommunityError('Studio selection is invalid', 400)
  return values[0]
}
export function requireCommunityMutationOrigin(request: NextRequest) {
  const origin = request.headers.get('origin'), fetchSite = request.headers.get('sec-fetch-site')
  if ((origin && origin !== request.nextUrl.origin && origin !== 'stuvin://') || (!origin && (fetchSite === 'cross-site' || fetchSite === 'same-site'))) throw new CustomerCommunityError('Origin is not allowed', 403)
}
export async function discoverCommunityOrganizations(userId: string, request: NextRequest) {
  if (!await platformPrisma.user.findFirst({ where: { id: userId, disabledAt: null }, select: { id: true } })) throw new CustomerCommunityError('Unauthorized', 401)
  const selected = requestedCommunityOrganization(request)
  const [profiles, memberships] = await Promise.all([
    platformPrisma.customerProfile.findMany({ where: { userId, status: 'ACTIVE', deletedAt: null, organization: { deletedAt: null } }, select: { organizationId: true } }),
    platformPrisma.membership.findMany({ where: { userId, deletedAt: null, organization: { deletedAt: null } }, select: { organizationId: true } }),
  ])
  const ids = [...new Set([...profiles, ...memberships].map(item => item.organizationId))].sort()
  if (selected && !ids.includes(selected)) throw new CustomerCommunityError('Studio access denied', 403)
  return selected ? [selected] : ids
}

async function viewer(tx: Tx, userId: string, organizationId: string, mutation: boolean) {
  // Identity/profile revocation and organization deletion cannot commit midway through a mutation.
  if (mutation) {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${userId} FOR SHARE`
    await tx.$queryRaw`SELECT id FROM organizations WHERE id=${organizationId} FOR SHARE`
    await tx.$queryRaw`SELECT id FROM customer_profiles WHERE "organizationId"=${organizationId} AND "userId"=${userId} FOR SHARE`
    await tx.$queryRaw`SELECT id FROM customer_portal_accesses WHERE "organizationId"=${organizationId} AND "userId"=${userId} FOR SHARE`
  }
  const [user, organization, profiles, accesses, membership] = await Promise.all([
    tx.user.findFirst({ where: { id: userId, disabledAt: null }, select: { id: true } }),
    tx.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { id: true, name: true, logo: true } }),
    tx.customerProfile.findMany({ where: { organizationId, userId, status: 'ACTIVE', deletedAt: null }, select: { id: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    tx.customerPortalAccess.findMany({ where: { organizationId, userId }, select: { customerProfileId: true, status: true, deletedAt: true } }),
    tx.membership.findFirst({ where: { organizationId, userId, deletedAt: null }, select: { id: true } }),
  ])
  if (!user) throw new CustomerCommunityError('Unauthorized', 401)
  if (!organization) throw new CustomerCommunityError('Resource not found', 404)
  const activeProfiles = profiles.filter(profile => {
    const grants = accesses.filter(access => access.customerProfileId === profile.id)
    if (mutation) return grants.some(grant => grant.status === 'ACTIVE' && !grant.deletedAt)
    return grants.length === 0 || grants.some(grant => grant.status === 'ACTIVE' && !grant.deletedAt)
  })
  const isStaff = !mutation && Boolean(membership) && (await getUserPermissions(userId, organizationId)).some(key => matchesScopedPermission(key, 'community.read'))
  if (!activeProfiles.length && !isStaff) throw new CustomerCommunityError('Resource not found', 404)
  if (mutation && !activeProfiles.some(profile => accesses.some(access => access.customerProfileId === profile.id && access.status === 'ACTIVE' && !access.deletedAt))) throw new CustomerCommunityError('Customer portal access is not active', 403)
  const tiers = new Set<string>()
  for (const profile of activeProfiles) {
    const result = await evaluator.evaluateCustomerTiers({ organizationId, userId, customerProfileId: profile.id }, profile.id, tx)
    result.matchedTierIds.forEach(id => tiers.add(id))
  }
  return { organization, profiles: activeProfiles, isStaff, tiers, accesses }
}
function visiblePosts(organizationId: string, scope: { profiles: { id: string }[]; isStaff: boolean; tiers: Set<string> }): Prisma.CommunityPostWhereInput {
  return {
    organizationId, status: 'PUBLISHED', archivedAt: null, publishedAt: { lte: new Date() },
    audiences: { some: scope.isStaff ? {} : { OR: [
      ...(scope.profiles.length ? [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' as const }] : []),
      ...(scope.tiers.size ? [{ audienceType: 'ACCESS_TIER' as const, accessTierId: { in: [...scope.tiers] } }] : []),
    ] } },
  }
}

export async function listCustomerCommunity(userId: string, organizationIds: string[]) {
  const groups = await Promise.all(organizationIds.map(organizationId => withTenantContext(organizationId, async tx => {
    let scope: Awaited<ReturnType<typeof viewer>>
    try { scope = await viewer(tx, userId, organizationId, false) }
    catch (error) { if (error instanceof CustomerCommunityError && error.status === 404) return []; throw error }
    const posts = await tx.communityPost.findMany({
      where: visiblePosts(organizationId, scope), orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }], take: 50,
      include: {
        comments: { where: { status: 'VISIBLE' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50, select: { id: true, body: true, createdAt: true, customerProfile: { select: { fullName: true } }, staffProfileId: true } },
        reactions: { where: { customerProfileId: { in: scope.profiles.map(profile => profile.id) } }, select: { id: true } },
        _count: { select: { reactions: true, comments: { where: { status: 'VISIBLE' } } } },
        attachments: { where: { asset: { mediaType: 'IMAGE', status: 'READY', deletedAt: null, archivedAt: null } }, orderBy: { sortOrder: 'asc' }, include: { asset: { include: mediaAssetAudienceInclude } } },
      },
    })
    const revisions = posts.length ? await tx.communityPostRevision.findMany({ where: { organizationId, postId: { in: posts.map(post => post.id) }, id: { in: posts.flatMap(post => post.currentRevisionId ? [post.currentRevisionId] : []) } }, select: { id: true, postId: true, title: true, body: true } }) : []
    const revisionById = new Map(revisions.map(revision => [revision.id, revision]))
    return posts.flatMap(post => {
      const revision = post.currentRevisionId ? revisionById.get(post.currentRevisionId) : null
      if (revision?.postId !== post.id) return []
      if (!revision || !post.publishedAt) return []
      const image = post.attachments.find(attachment => canReadMediaAsset(attachment.asset, scope.tiers))
      return [{
        id: post.id, title: revision.title, content: revision.body, publishedAt: post.publishedAt.toISOString(),
        studioName: scope.organization.name, studioLogo: scope.organization.logo,
        likesCount: post._count.reactions, commentsCount: post._count.comments, likedByMe: post.reactions.length > 0,
        comments: [...post.comments].reverse().map(comment => ({ id: comment.id, content: comment.body, createdAt: comment.createdAt.toISOString(), authorName: comment.customerProfile?.fullName ?? (comment.staffProfileId ? 'Studio Team' : 'Member') })),
        imageUrl: image ? `/api/customer/feed/${post.id}/media/${image.assetId}` : null,
        category: inferCommunityCategory(revision.title, revision.body),
      }]
    })
  })))
  return groups.flat().sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.id.localeCompare(a.id)).slice(0, 50)
}
function inferCommunityCategory(title: string, body: string): 'announcements' | 'promotions' | 'events' {
  const content = `${title} ${body}`.toLowerCase()
  if (['ưu đãi', 'giảm', 'khuyến mãi', 'discount', 'promo', 'voucher', 'tặng'].some(word => content.includes(word))) return 'promotions'
  if (['sự kiện', 'workshop', 'event', 'masterclass', 'giao lưu'].some(word => content.includes(word))) return 'events'
  return 'announcements'
}

export async function withCustomerCommunityPost<T>(userId: string, postId: string, request: NextRequest, mutation: boolean, operation: (tx: Tx, scope: Awaited<ReturnType<typeof viewer>>, organizationId: string) => Promise<T>) {
  const selected = requestedCommunityOrganization(request)
  const boundary = await platformPrisma.communityPost.findUnique({ where: { id: postId }, select: { organizationId: true } })
  if (!boundary || (selected && selected !== boundary.organizationId)) throw new CustomerCommunityError('Resource not found', 404)
  return withTenantContext(boundary.organizationId, async tx => {
    const scope = await viewer(tx, userId, boundary.organizationId, mutation)
    if (mutation) await tx.$queryRaw`SELECT id FROM community_posts WHERE id=${postId} AND "organizationId"=${boundary.organizationId} FOR UPDATE`
    if (!await tx.communityPost.findFirst({ where: { ...visiblePosts(boundary.organizationId, scope), id: postId }, select: { id: true } })) throw new CustomerCommunityError('Resource not found', 404)
    if (mutation) {
      let actor: { id: string } | undefined
      for (const profile of scope.profiles) {
        try {
          await evaluator.requirePostAccess({ organizationId: boundary.organizationId, userId, customerProfileId: profile.id }, postId, undefined, tx)
          actor = profile; break
        } catch (error) { if (!(error instanceof CommunityAccessDeniedError)) throw error }
      }
      if (!actor) throw new CustomerCommunityError('Resource not found', 404)
      scope.profiles = [actor]
    }
    return operation(tx, scope, boundary.organizationId)
  })
}
export async function toggleCustomerCommunityReaction(userId: string, postId: string, request: NextRequest) {
  return withCustomerCommunityPost(userId, postId, request, true, async (tx, scope, organizationId) => {
    const profile = scope.profiles.find(item => scope.accesses.some(access => access.customerProfileId === item.id && access.status === 'ACTIVE' && !access.deletedAt))!
    const key = { organizationId, postId, customerProfileId: profile.id }
    const existing = await tx.communityReaction.findUnique({ where: { organizationId_postId_customerProfileId: key }, select: { id: true } })
    if (existing) await tx.communityReaction.delete({ where: { id: existing.id } })
    else await tx.communityReaction.create({ data: { ...key, type: 'LIKE' } })
    return { liked: !existing, likesCount: await tx.communityReaction.count({ where: { organizationId, postId } }) }
  })
}
export async function addCustomerCommunityComment(userId: string, postId: string, content: string, request: NextRequest) {
  const supplied = request.headers.get('idempotency-key')
  if (supplied !== null && (!supplied.trim() || supplied.length > 200)) throw new CustomerCommunityError('Invalid idempotency key', 400)
  const key = supplied ? `customer:${createHash('sha256').update(`${userId}:${supplied}`).digest('hex')}` : undefined
  const hash = createHash('sha256').update(JSON.stringify({ userId, postId, content })).digest('hex')
  return withCustomerCommunityPost(userId, postId, request, true, async (tx, scope, organizationId) => {
    const profile = scope.profiles.find(item => scope.accesses.some(access => access.customerProfileId === item.id && access.status === 'ACTIVE' && !access.deletedAt))!
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`community-comment:${organizationId}:${userId}`},0))`
    const existing = key ? await tx.communityComment.findFirst({ where: { organizationId, idempotencyKey: key }, include: { customerProfile: { select: { fullName: true } } } }) : null
    if (existing && existing.payloadHash !== hash) throw new CustomerCommunityError('Idempotency conflict', 409)
    if (!existing) {
      const count = await tx.communityRateLimitHit.count({ where: { organizationId, key: userId, createdAt: { gt: new Date(Date.now() - 60000) } } })
      if (count >= 30) throw new CustomerCommunityError('Too many comments', 429)
      await tx.communityRateLimitHit.deleteMany({ where: { organizationId, key: userId, createdAt: { lt: new Date(Date.now() - 120000) } } })
      await tx.communityRateLimitHit.create({ data: { organizationId, key: userId } })
    }
    const comment = existing ?? await tx.communityComment.create({ data: { organizationId, postId, customerProfileId: profile.id, body: content, status: 'VISIBLE', ...(key ? { idempotencyKey: key } : {}), payloadHash: hash }, include: { customerProfile: { select: { fullName: true } } } })
    return { totalComments: await tx.communityComment.count({ where: { organizationId, postId, status: 'VISIBLE' } }), comment: { id: comment.id, content: comment.body, createdAt: comment.createdAt.toISOString(), authorName: comment.customerProfile!.fullName } }
  })
}
