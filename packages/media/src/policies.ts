import crypto from 'node:crypto'
import {
  type MediaType,
  ALLOWED_VIDEO_MIME_TYPES,
  ALLOWED_AUDIO_MIME_TYPES,
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_VIDEO_SIZE_BYTES,
  MAX_AUDIO_SIZE_BYTES,
  MAX_IMAGE_SIZE_BYTES,
  InvalidMimeTypeError,
  FileSizeBytesExceededError,
  MimeTypeMismatchError,
} from './types'

export function validateMimeTypeAndSize(params: {
  mediaType: MediaType
  mimeType: string
  fileSizeBytes: number
}) {
  const { mediaType, mimeType, fileSizeBytes } = params

  if (mediaType === 'VIDEO') {
    if (!ALLOWED_VIDEO_MIME_TYPES.includes(mimeType as (typeof ALLOWED_VIDEO_MIME_TYPES)[number])) {
      throw new InvalidMimeTypeError(
        `MIME type "${mimeType}" is not allowed for VIDEO. Allowed: ${ALLOWED_VIDEO_MIME_TYPES.join(', ')}`,
      )
    }
    if (fileSizeBytes > MAX_VIDEO_SIZE_BYTES) {
      throw new FileSizeBytesExceededError(
        `Video file size ${fileSizeBytes} bytes exceeds limit of ${MAX_VIDEO_SIZE_BYTES} bytes (500MB)`,
      )
    }
  } else if (mediaType === 'AUDIO') {
    if (!ALLOWED_AUDIO_MIME_TYPES.includes(mimeType as (typeof ALLOWED_AUDIO_MIME_TYPES)[number])) {
      throw new InvalidMimeTypeError(
        `MIME type "${mimeType}" is not allowed for AUDIO. Allowed: ${ALLOWED_AUDIO_MIME_TYPES.join(', ')}`,
      )
    }
    if (fileSizeBytes > MAX_AUDIO_SIZE_BYTES) {
      throw new FileSizeBytesExceededError(
        `Audio file size ${fileSizeBytes} bytes exceeds limit of ${MAX_AUDIO_SIZE_BYTES} bytes (50MB)`,
      )
    }
  } else if (mediaType === 'IMAGE') {
    if (!ALLOWED_IMAGE_MIME_TYPES.includes(mimeType as (typeof ALLOWED_IMAGE_MIME_TYPES)[number])) {
      throw new InvalidMimeTypeError(
        `MIME type "${mimeType}" is not allowed for IMAGE. Allowed: ${ALLOWED_IMAGE_MIME_TYPES.join(', ')}`,
      )
    }
    if (fileSizeBytes > MAX_IMAGE_SIZE_BYTES) {
      throw new FileSizeBytesExceededError(
        `Image file size ${fileSizeBytes} bytes exceeds limit of ${MAX_IMAGE_SIZE_BYTES} bytes (10MB)`,
      )
    }
  }
}

/**
 * Inspects binary buffer headers to sniff content MIME type based on magic numbers.
 */
export function sniffMimeType(buffer: Buffer): string | null {
  if (!buffer || buffer.length < 4) return null

  // PNG: \x89PNG\r\n\x1a\n
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png'
  }

  const b0 = buffer[0]
  const b1 = buffer[1]
  const b2 = buffer[2]
  const b3 = buffer[3]

  // JPEG: \xFF\xD8\xFF
  if (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) {
    return 'image/jpeg'
  }

  // GIF: GIF87a or GIF89a
  if (
    buffer.length >= 6 &&
    b0 === 0x47 &&
    b1 === 0x49 &&
    b2 === 0x46 &&
    b3 === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return 'image/gif'
  }

  // RIFF container (WAV or WEBP)
  if (
    buffer.length >= 12 &&
    b0 === 0x52 &&
    b1 === 0x49 &&
    b2 === 0x46 &&
    b3 === 0x46
  ) {
    const riffType = buffer.toString('ascii', 8, 12)
    if (riffType === 'WEBP') return 'image/webp'
    if (riffType === 'WAVE') return 'audio/wav'
  }

  // WebM: EBML header \x1A\x45\xDF\xA3
  if (
    buffer.length >= 4 &&
    b0 === 0x1a &&
    b1 === 0x45 &&
    b2 === 0xdf &&
    b3 === 0xa3
  ) {
    return 'video/webm'
  }

  // Ogg: OggS
  if (
    buffer.length >= 4 &&
    b0 === 0x4f &&
    b1 === 0x67 &&
    b2 === 0x67 &&
    b3 === 0x53
  ) {
    return 'audio/ogg'
  }

  // MP3 with ID3 header
  if (buffer.length >= 3 && b0 === 0x49 && b1 === 0x44 && b2 === 0x33) {
    return 'audio/mpeg'
  }

  // MP3 MPEG frame sync (11 bits set: 0xFF, 0xEx)
  if (buffer.length >= 2 && b0 === 0xff && b1 !== undefined && (b1 & 0xe0) === 0xe0) {
    return 'audio/mpeg'
  }

  // AAC ADTS frame sync (12 bits set: 0xFF, 0xFx)
  if (buffer.length >= 2 && b0 === 0xff && b1 !== undefined && (b1 & 0xf0) === 0xf0) {
    return 'audio/aac'
  }

  // MP4 / QuickTime (ISOBMFF ftyp / moov / mdat box)
  if (buffer.length >= 8) {
    const boxType = buffer.toString('ascii', 4, 8)
    if (
      boxType === 'ftyp' ||
      boxType === 'moov' ||
      boxType === 'mdat' ||
      boxType === 'free' ||
      boxType === 'wide'
    ) {
      if (buffer.length >= 12) {
        const brand = buffer.toString('ascii', 8, 12)
        if (brand === 'qt  ') return 'video/quicktime'
        if (brand === 'M4A ') return 'audio/mp4'
      }
      return 'video/mp4'
    }
  }

  return null
}

/**
 * Validates declared MIME type against buffer magic bytes.
 */
export function validateContentSniffing(declaredMime: string, buffer: Buffer): {
  valid: boolean
  sniffedMime: string | null
} {
  const sniffed = sniffMimeType(buffer)
  if (!sniffed) {
    return { valid: false, sniffedMime: null }
  }

  // Direct match
  if (sniffed === declaredMime) {
    return { valid: true, sniffedMime: sniffed }
  }

  // Compatible ISOBMFF formats
  if (
    (declaredMime === 'video/quicktime' && sniffed === 'video/mp4') ||
    (declaredMime === 'video/mp4' && sniffed === 'video/quicktime') ||
    (declaredMime === 'audio/mp4' && sniffed === 'video/mp4')
  ) {
    return { valid: true, sniffedMime: sniffed }
  }

  return { valid: false, sniffedMime: sniffed }
}

export function assertContentIntegrity(declaredMime: string, buffer: Buffer): string {
  const { valid, sniffedMime } = validateContentSniffing(declaredMime, buffer)
  if (!valid) {
    throw new MimeTypeMismatchError(
      `Content sniffing failed: Declared MIME type "${declaredMime}" does not match detected MIME type "${
        sniffedMime ?? 'unknown/invalid'
      }"`,
    )
  }
  return sniffedMime ?? declaredMime
}

export function computePayloadHash(payload: unknown): string {
  const normalized = JSON.stringify(payload, Object.keys(payload as object).sort())
  return crypto.createHash('sha256').update(normalized).digest('hex')
}
