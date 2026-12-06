/**
 * Generates clean, URL-safe slug from arbitrary title string (including Vietnamese).
 */
export function slugify(text: string): string {
  if (!text) return ''

  return text
    .toString()
    .normalize('NFD') // Normalize accented characters
    .replace(/[\u0300-\u036f]/g, '') // Remove diacritical marks
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .replace(/[^a-z0-9\s-]/g, '') // Remove non-alphanumeric chars
    .trim()
    .replace(/\s+/g, '-') // Replace spaces with hyphen
    .replace(/-+/g, '-') // Deduplicate hyphens
    .replace(/^-+|-+$/g, '') // Strip leading/trailing hyphens
}

/**
 * Ensures slug uniqueness by checking against database and appending incrementing suffix if necessary.
 */
export async function generateUniqueSlug(
  baseTitleOrSlug: string,
  isSlugTaken: (slug: string) => Promise<boolean>,
): Promise<string> {
  const baseSlug = slugify(baseTitleOrSlug) || 'bai-viet'
  let candidateSlug = baseSlug
  let counter = 1

  while (await isSlugTaken(candidateSlug)) {
    counter++
    candidateSlug = `${baseSlug}-${counter}`
  }

  return candidateSlug
}
