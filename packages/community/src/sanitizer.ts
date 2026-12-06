import { createHash } from 'crypto'
import { XSSValidationError, type CommunityBodyFormat } from './types'

// Dangerous patterns that must be rejected immediately
const DISALLOWED_TAGS_REGEX = /<\s*(script|iframe|object|embed|applet|meta|link|style|form|input|button|svg|math)[^>]*>/i
const DANGEROUS_ATTRIBUTES_REGEX = /\s+on[a-zA-Z0-9_-]+\s*=/i
const DANGEROUS_URI_REGEX = /(?:href|src|action)\s*=\s*['"]?\s*(?:javascript|vbscript|data):/i
const JAVASCRIPT_HREF_REGEX = /href\s*=\s*['"]?\s*javascript:/i

/**
 * Escapes plain text for safe HTML presentation.
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

/**
 * Sanitizes input body according to specified format.
 * Throws XSSValidationError if active injection vectors are present.
 */
export function sanitizeContent(
  title: string,
  body: string,
  format: CommunityBodyFormat = 'TEXT',
): { sanitizedTitle: string; sanitizedBody: string; checksum: string } {
  // Title is always plain text (escaped)
  if (DISALLOWED_TAGS_REGEX.test(title) || DANGEROUS_ATTRIBUTES_REGEX.test(title)) {
    throw new XSSValidationError('Title contains disallowed script tags or dangerous attributes')
  }
  const sanitizedTitle = title.trim()

  let sanitizedBody = ''
  if (format === 'TEXT') {
    if (DISALLOWED_TAGS_REGEX.test(body) || DANGEROUS_ATTRIBUTES_REGEX.test(body) || DANGEROUS_URI_REGEX.test(body)) {
      throw new XSSValidationError('Body contains disallowed script tags or dangerous attributes')
    }
    sanitizedBody = body.trim()
  } else {
    // Check for malicious tags and attributes
    if (DISALLOWED_TAGS_REGEX.test(body)) {
      throw new XSSValidationError('HTML body contains disallowed tags (<script>, <iframe>, etc.)')
    }
    if (DANGEROUS_ATTRIBUTES_REGEX.test(body) || DANGEROUS_URI_REGEX.test(body) || JAVASCRIPT_HREF_REGEX.test(body)) {
      throw new XSSValidationError('HTML body contains dangerous attributes or javascript: URLs')
    }

    // Basic tag whitelist cleaning and adding rel="noopener noreferrer" to anchors
    sanitizedBody = body
      .replace(/<a\s+(?:[^>]*?\s+)?href=(["'])(.*?)\1([^>]*)>/gi, (_match, _quote, href, rest) => {
        if (/^\s*javascript:/i.test(href)) {
          throw new XSSValidationError('javascript: URIs are prohibited in link href')
        }
        return `<a href="${href}" rel="noopener noreferrer"${rest}>`
      })
      .trim()
  }

  // Calculate SHA-256 checksum over title + format + sanitized body
  const checksum = createHash('sha256')
    .update(`${sanitizedTitle}:${format}:${sanitizedBody}`, 'utf8')
    .digest('hex')

  return {
    sanitizedTitle,
    sanitizedBody,
    checksum,
  }
}
