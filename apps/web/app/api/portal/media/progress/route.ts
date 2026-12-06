import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth } from '@stuvin/auth'
import { CommunityAccessEvaluatorService } from '@stuvin/community'
import { Prisma, withTenantContext } from '@stuvin/db'
import { canReadMediaAsset, matchesMediaAudience, mediaAssetAudienceInclude } from '@stuvin/media'
import { handleApiError } from '@/lib/api-response'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { requireTenant } from '@/lib/tenant'

const ProgressInput = z.object({
  collectionId: z.string().trim().min(1).max(100),
  assetId: z.string().trim().min(1).max(100),
  isCompleted: z.boolean().default(true),
  watchedSeconds: z.number().int().min(0).max(2_147_483_647).optional(),
}).strict()

function denyProgress(code: 'PORTAL_ACCESS_DENIED' | 'NOT_FOUND'): never {
  throw Object.assign(new Error(code === 'NOT_FOUND' ? 'Collection or lesson not found' : 'Customer portal access is not active'), { code })
}

async function accessibleCollection(
  tx: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
  collectionId: string,
) {
  const accesses = await tx.customerPortalAccess.findMany({
    where: {
      organizationId, userId, status: 'ACTIVE', deletedAt: null,
      customerProfile: { organizationId, status: 'ACTIVE', deletedAt: null },
    },
    select: { customerProfileId: true, accessRole: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  const access = accesses.find((entry) => entry.accessRole === 'SELF') ?? accesses[0]
  if (!access) denyProgress('PORTAL_ACCESS_DENIED')

  const customer = await tx.customerProfile.findFirst({
    where: { id: access.customerProfileId, organizationId, status: 'ACTIVE', deletedAt: null },
    select: { id: true },
  })
  if (!customer) denyProgress('PORTAL_ACCESS_DENIED')

  const collection = await tx.mediaCollection.findFirst({
    where: { id: collectionId, organizationId, status: 'PUBLISHED', deletedAt: null, archivedAt: null },
    select: {
      id: true,
      audiences: { select: { audienceType: true, accessTierId: true } },
      items: {
        where: { asset: { status: 'READY', deletedAt: null, archivedAt: null } },
        select: { assetId: true, asset: { include: mediaAssetAudienceInclude } },
      },
    },
  })
  if (!collection) denyProgress('NOT_FOUND')

  const evaluation = await new CommunityAccessEvaluatorService().evaluateCustomerTiers(
    { organizationId, userId, customerProfileId: customer.id, isStaff: false },
    customer.id,
    tx,
  )
  const tiers = new Set(evaluation.matchedTierIds)
  if (collection.audiences.length > 0 && !matchesMediaAudience(collection.audiences, tiers)) {
    denyProgress('NOT_FOUND')
  }

  return {
    customerId: customer.id,
    assetIds: collection.items.filter((item) => canReadMediaAsset(item.asset, tiers)).map((item) => item.assetId),
  }
}

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_media_library_enabled')
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const collectionId = new URL(req.url).searchParams.get('collectionId')
    if (!collectionId || collectionId.length > 100) return Response.json({ error: 'collectionId is required' }, { status: 400 })

    const result = await withTenantContext(webCtx.organizationId, async (tx) => {
      const collection = await accessibleCollection(tx, webCtx.organizationId, session.user.id, collectionId)
      const progress = await tx.customerLessonProgress.findMany({
        where: {
          organizationId: webCtx.organizationId,
          customerId: collection.customerId,
          assetId: { in: collection.assetIds },
          isCompleted: true,
        },
        select: { assetId: true },
      })
      const completedAssetIds = progress.map((entry) => entry.assetId)
      const totalLessons = collection.assetIds.length
      return {
        completedAssetIds,
        completedCount: completedAssetIds.length,
        totalLessons,
        progressPercent: totalLessons > 0 ? Math.round((completedAssetIds.length / totalLessons) * 100) : 0,
      }
    })
    return Response.json({ data: result })
  } catch (error) {
    return handleApiError(error)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_media_library_enabled')
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const input = ProgressInput.parse(await req.json().catch(() => null))

    const record = await withTenantContext(webCtx.organizationId, async (tx) => {
      const collection = await accessibleCollection(tx, webCtx.organizationId, session.user.id, input.collectionId)
      if (!collection.assetIds.includes(input.assetId)) denyProgress('NOT_FOUND')
      const now = new Date()
      return tx.customerLessonProgress.upsert({
        where: { organizationId_customerId_assetId: {
          organizationId: webCtx.organizationId,
          customerId: collection.customerId,
          assetId: input.assetId,
        } },
        update: {
          collectionId: input.collectionId,
          isCompleted: input.isCompleted,
          completedAt: input.isCompleted ? now : null,
          ...(input.watchedSeconds === undefined ? {} : { watchedSeconds: input.watchedSeconds }),
          lastWatchedAt: now,
        },
        create: {
          organizationId: webCtx.organizationId,
          customerId: collection.customerId,
          collectionId: input.collectionId,
          assetId: input.assetId,
          isCompleted: input.isCompleted,
          completedAt: input.isCompleted ? now : null,
          watchedSeconds: input.watchedSeconds ?? 0,
          lastWatchedAt: now,
        },
      })
    })
    return Response.json({ success: true, data: record })
  } catch (error) {
    return handleApiError(error)
  }
}
