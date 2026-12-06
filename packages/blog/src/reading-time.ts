/**
 * Calculates estimated reading time in minutes based on word count.
 * Standard assumption: 220 words per minute.
 */
export function calculateReadingTime(textOrHtml: unknown): number {
  if (!textOrHtml) return 1

  let plainText = ''
  if (typeof textOrHtml === 'string') {
    // Strip HTML tags
    plainText = textOrHtml.replace(/<[^>]+>/g, ' ')
  } else if (typeof textOrHtml === 'object' && textOrHtml !== null) {
    plainText = extractTextFromDoc(textOrHtml)
  }

  // Normalize whitespace and count words
  const words = plainText.trim().split(/\s+/).filter(Boolean)
  const wordCount = words.length
  if (wordCount === 0) return 1

  const minutes = Math.ceil(wordCount / 220)
  return Math.max(1, minutes)
}

function extractTextFromDoc(node: unknown): string {
  if (!node || typeof node !== 'object') return ''
  const obj = node as Record<string, unknown>
  if (obj.type === 'text' && typeof obj.text === 'string') {
    return obj.text
  }
  if (Array.isArray(obj.content)) {
    return obj.content.map(extractTextFromDoc).join(' ')
  }
  return ''
}
