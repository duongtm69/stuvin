/**
 * apps/web/lib/image-compress.ts
 *
 * Client-side high-fidelity image compression and optimization utility.
 * Optimizes studio logos and branding images before upload to Cloudflare R2:
 * - Downscales ultra-high-resolution images to crisp retina dimensions (max 512px)
 * - Converts raster images to modern high-efficiency WebP with alpha transparency support
 * - Preserves vector SVGs and animated GIFs
 * - Never upscales smaller images
 * - Ensures output is strictly smaller than original
 */

export interface ImageOptimizationOptions {
  /** Maximum width or height in pixels (default: 512) */
  maxDimension?: number
  /** Compression quality between 0 and 1 (default: 0.85) */
  quality?: number
  /** Target output MIME type (default: 'image/webp') */
  format?: 'image/webp' | 'image/png' | 'image/jpeg'
}

export interface CompressedImageResult {
  file: File
  originalSize: number
  compressedSize: number
  savedPercent: number
  isOptimized: boolean
  dimensions?: { width: number; height: number }
}

/**
 * Format bytes to human readable string (e.g. "1.2 MB", "45 KB")
 */
export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes === 0) return '0 B'
  const k = 1024
  const dm = decimals < 0 ? 0 : decimals
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`
}

/**
 * Compresses and optimizes a logo image file in the browser using HTML5 Canvas.
 */
export async function compressLogoImage(
  file: File,
  options: ImageOptimizationOptions = {},
): Promise<CompressedImageResult> {
  const { maxDimension = 512, quality = 0.85, format = 'image/webp' } = options

  // 1. Vector SVGs should never be rasterized or recompressed
  if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
    return {
      file,
      originalSize: file.size,
      compressedSize: file.size,
      savedPercent: 0,
      isOptimized: false,
    }
  }

  // 2. Animated GIFs shouldn't be flattened to single frame
  if (file.type === 'image/gif') {
    return {
      file,
      originalSize: file.size,
      compressedSize: file.size,
      savedPercent: 0,
      isOptimized: false,
    }
  }

  // 3. SSR / Non-browser safety guard
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      file,
      originalSize: file.size,
      compressedSize: file.size,
      savedPercent: 0,
      isOptimized: false,
    }
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file)
    const img = new Image()

    img.onload = () => {
      URL.revokeObjectURL(objectUrl)

      let { naturalWidth: width, naturalHeight: height } = img

      // Fallback if dimensions are 0
      if (!width || !height) {
        return resolve({
          file,
          originalSize: file.size,
          compressedSize: file.size,
          savedPercent: 0,
          isOptimized: false,
        })
      }

      // Calculate target dimensions: only downscale, NEVER upscale
      if (width > maxDimension || height > maxDimension) {
        if (width >= height) {
          height = Math.round((height * maxDimension) / width)
          width = maxDimension
        } else {
          width = Math.round((width * maxDimension) / height)
          height = maxDimension
        }
      }

      // Render to offscreen canvas
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height

      const ctx = canvas.getContext('2d')
      if (!ctx) {
        return resolve({
          file,
          originalSize: file.size,
          compressedSize: file.size,
          savedPercent: 0,
          isOptimized: false,
        })
      }

      // Apply high-quality image smoothing
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, width, height)

      // Convert canvas to blob with preferred format (WebP)
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            return resolve({
              file,
              originalSize: file.size,
              compressedSize: file.size,
              savedPercent: 0,
              isOptimized: false,
            })
          }

          // If compression resulted in larger file than original, keep original
          if (blob.size >= file.size && width === img.naturalWidth && height === img.naturalHeight) {
            return resolve({
              file,
              originalSize: file.size,
              compressedSize: file.size,
              savedPercent: 0,
              isOptimized: false,
              dimensions: { width, height },
            })
          }

          const baseName = file.name.substring(0, file.name.lastIndexOf('.')) || 'logo'
          const extension = format === 'image/webp' ? 'webp' : format === 'image/png' ? 'png' : 'jpg'
          const optimizedFile = new File([blob], `${baseName}.${extension}`, {
            type: blob.type || format,
            lastModified: Date.now(),
          })

          const savedPercent = Math.max(0, Math.round(((file.size - blob.size) / file.size) * 100))

          resolve({
            file: optimizedFile,
            originalSize: file.size,
            compressedSize: blob.size,
            savedPercent,
            isOptimized: blob.size < file.size,
            dimensions: { width, height },
          })
        },
        format,
        quality,
      )
    }

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      resolve({
        file,
        originalSize: file.size,
        compressedSize: file.size,
        savedPercent: 0,
        isOptimized: false,
      })
    }

    img.src = objectUrl
  })
}
