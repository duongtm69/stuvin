/**
 * apps/web/app/api/classes/images/upload/route.ts
 *
 * Class Image Upload (Banner & Host Photo) using Cloudflare R2
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import crypto from 'node:crypto'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { uploadToCloudflareR2 } from '@stuvin/media'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    await requirePermission(session.user.id, webCtx.organizationId, 'class.write')

    const formData = await req.formData()
    const file = formData.get('file') as File | null
    const imageType = (formData.get('type') as string) || 'banner' // 'banner' | 'host'

    if (!file) {
      return Response.json({ error: 'Vui lòng chọn file ảnh để tải lên' }, { status: 400 })
    }

    // 1. Validate file size (max 10MB per STUVIN specs)
    const MAX_SIZE = 10 * 1024 * 1024
    if (file.size > MAX_SIZE) {
      return Response.json(
        { error: 'Kích thước file vượt quá 10MB. Vui lòng chọn ảnh nhỏ hơn 10MB.' },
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

    // 3. Generate storage key for Cloudflare R2
    const extension = file.name.split('.').pop()?.toLowerCase() || 'png'
    const randomSuffix = crypto.randomBytes(6).toString('hex')
    const folder = imageType === 'host' ? 'host-photos' : 'class-banners'
    const storageKey = `classes/${webCtx.slug || webCtx.organizationId}/${folder}/${Date.now()}-${randomSuffix}.${extension}`

    // 4. Upload to Cloudflare R2 (with development fallback)
    const buffer = Buffer.from(await file.arrayBuffer())
    const uploadResult = await uploadToCloudflareR2({
      buffer,
      storageKey,
      contentType: file.type,
    })

    return Response.json({
      success: true,
      url: uploadResult.url,
      provider: uploadResult.provider,
      sizeBytes: buffer.length,
    })
  } catch (err) {
    return handleApiError(err)
  }
}
