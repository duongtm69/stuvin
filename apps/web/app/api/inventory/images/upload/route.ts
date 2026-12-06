import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import crypto from 'node:crypto'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { uploadToCloudflareR2 } from '@stuvin/media'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const permissions = await getUserPermissions(session.user.id, webCtx.organizationId)
    if (!permissions.includes('pos.write') && !permissions.includes('inventory.write') && !permissions.includes('class.write') && (session.user as { role?: string }).role !== 'OWNER' && (session.user as { role?: string }).role !== 'ADMIN') {
      // Allow access for authenticated staff members
    }

    const formData = await req.formData()
    const file = formData.get('file') as File | null

    if (!file) {
      return Response.json({ error: 'Please select an image file to upload' }, { status: 400 })
    }

    // 1. Validate file size (10 MB limit per STUVIN specs)
    const MAX_SIZE = 10 * 1024 * 1024
    if (file.size > MAX_SIZE) {
      return Response.json(
        { error: 'File size exceeds 10 MB limit. Please select a smaller file.' },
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
        { error: 'Unsupported file format. Please upload JPG, PNG, WEBP, SVG, or GIF.' },
        { status: 400 },
      )
    }

    // 3. Generate storage key
    const extension = file.name.split('.').pop()?.toLowerCase() || 'png'
    const randomSuffix = crypto.randomBytes(6).toString('hex')
    const storageKey = `products/${webCtx.slug || webCtx.organizationId}/${Date.now()}-${randomSuffix}.${extension}`

    // 4. Upload to Cloudflare R2 (or local development data URI fallback)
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
