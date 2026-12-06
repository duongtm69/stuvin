/**
 * apps/web/app/api/organization/logo/route.ts
 *
 * Studio Logo Upload Endpoint using Cloudflare R2
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import crypto from 'node:crypto'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { platformPrisma as prisma, withTenantContext } from '@stuvin/db'
import { uploadToCloudflareR2, deleteFromCloudflareR2, extractStorageKeyFromUrl } from '@stuvin/media'
import { invalidateTenantCache } from '@stuvin/redis'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    await requirePermission(session.user.id, webCtx.organizationId, 'org.settings.write')

    const formData = await req.formData()
    const file = formData.get('file') as File | null

    if (!file) {
      return Response.json({ error: 'Vui lòng chọn file logo để tải lên' }, { status: 400 })
    }

    // 1. Validate file size (max 5MB)
    const MAX_SIZE = 5 * 1024 * 1024
    if (file.size > MAX_SIZE) {
      return Response.json(
        { error: 'Kích thước file vượt quá 5MB. Vui lòng chọn ảnh nhỏ hơn.' },
        { status: 400 },
      )
    }

    // 2. Validate MIME type
    const allowedMimeTypes = [
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/svg+xml',
      'image/gif',
    ]
    if (!allowedMimeTypes.includes(file.type)) {
      return Response.json(
        { error: 'Định dạng file không được hỗ trợ. Chỉ chấp nhận JPG, PNG, WEBP, SVG, GIF.' },
        { status: 400 },
      )
    }

    // 3. Query current logo to clean up after successful upload
    const currentOrg = await prisma.organization.findUnique({
      where: { id: webCtx.organizationId },
      select: { logo: true },
    })

    // 4. Generate storage key for Cloudflare R2
    const extension = file.name.split('.').pop()?.toLowerCase() || 'png'
    const randomSuffix = crypto.randomBytes(6).toString('hex')
    const storageKey = `logos/${webCtx.slug || webCtx.organizationId}/logo-${Date.now()}-${randomSuffix}.${extension}`

    // 5. Upload to Cloudflare R2 (with development fallback)
    const buffer = Buffer.from(await file.arrayBuffer())
    const uploadResult = await uploadToCloudflareR2({
      buffer,
      storageKey,
      contentType: file.type,
    })

    // 6. Update Organization logo in database wrapped in withTenantContext
    const updatedOrg = await withTenantContext(webCtx.organizationId, async (tx) => {
      return await tx.organization.update({
        where: { id: webCtx.organizationId },
        data: { logo: uploadResult.url },
        select: {
          id: true,
          name: true,
          slug: true,
          logo: true,
        },
      })
    })

    // 7. Delete previous logo from Cloudflare R2 if it changed
    if (currentOrg?.logo && currentOrg.logo !== uploadResult.url) {
      const oldStorageKey = extractStorageKeyFromUrl(currentOrg.logo)
      if (oldStorageKey) {
        try {
          await deleteFromCloudflareR2({ storageKey: oldStorageKey })
        } catch (r2Err) {
          console.error('[OrganizationLogo] Failed to delete previous logo from R2:', r2Err)
        }
      }
    }

    // 8. Invalidate tenant cache
    try {
      if (webCtx.slug) {
        await invalidateTenantCache({ slug: webCtx.slug })
      }
    } catch {
      // cache invalidation non-fatal
    }

    return Response.json({
      success: true,
      url: uploadResult.url,
      provider: uploadResult.provider,
      sizeBytes: buffer.length,
      organization: updatedOrg,
    })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function DELETE(): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    await requirePermission(session.user.id, webCtx.organizationId, 'org.settings.write')

    // 1. Fetch current logo from database
    const currentOrg = await prisma.organization.findUnique({
      where: { id: webCtx.organizationId },
      select: { logo: true },
    })

    // 2. Delete file from Cloudflare R2 if exists
    if (currentOrg?.logo) {
      const storageKey = extractStorageKeyFromUrl(currentOrg.logo)
      if (storageKey) {
        try {
          await deleteFromCloudflareR2({ storageKey })
        } catch (r2Err) {
          console.error('[OrganizationLogo] Failed to delete logo from Cloudflare R2:', r2Err)
        }
      }
    }

    // 3. Update database record wrapped in withTenantContext
    await withTenantContext(webCtx.organizationId, async (tx) => {
      await tx.organization.update({
        where: { id: webCtx.organizationId },
        data: { logo: null },
      })
    })

    // 4. Invalidate tenant cache
    try {
      if (webCtx.slug) {
        await invalidateTenantCache({ slug: webCtx.slug })
      }
    } catch {
      // non-fatal
    }

    return Response.json({ success: true, url: null })
  } catch (err) {
    return handleApiError(err)
  }
}
