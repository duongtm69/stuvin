import { type NextRequest } from 'next/server'
import crypto from 'node:crypto'
import { LocalMockMediaStorageAdapter } from '@stuvin/media'

export async function PUT(req: NextRequest): Promise<Response> {
  // Production Containment (GAP-019 / R0-7):
  // Mock upload endpoint must never be reachable in production.
  if (process.env.NODE_ENV === 'production') {
    return Response.json(
      {
        error: 'Mock upload endpoint is disabled in production environments.',
        code: 'MOCK_UPLOAD_FORBIDDEN',
      },
      { status: 404 },
    )
  }

  const key = req.nextUrl.searchParams.get('key')
  if (!key) return Response.json({ error: 'Missing key parameter' }, { status: 400 })

  const buffer = Buffer.from(await req.arrayBuffer())
  const contentType = req.headers.get('content-type') || 'application/octet-stream'
  const checksum = crypto.createHash('sha256').update(buffer).digest('hex')

  LocalMockMediaStorageAdapter.mockUploadObject({
    storageKey: decodeURIComponent(key),
    sizeBytes: buffer.length,
    contentType,
    checksumSha256: checksum,
    data: buffer,
  })

  return Response.json(
    {
      success: true,
      sizeBytes: buffer.length,
      checksumSha256: checksum,
      contentType,
    },
    { status: 200 },
  )
}

export async function POST(req: NextRequest): Promise<Response> {
  return PUT(req)
}
