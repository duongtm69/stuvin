/**
 * packages/auth/src/edition.ts — STUVIN Community Edition Resolver
 *
 * Open-source self-hosted STUVIN Community Edition runs in Single-Studio mode
 * with 100% of Studio features unlocked for 1 Studio and Powered by STUVIN
 * attribution intact. Multi-studio SaaS hosting is available on STUVIN Cloud
 * (https://stuvin.com).
 */

export type StuvinEdition = 'cloud' | 'community'

export const COMMUNITY_TENANT_CACHE_KEY = 'stuvin:tenant:community:default'

export function getStuvinEdition(
  env: Record<string, string | undefined> = process.env,
): StuvinEdition {
  if (env.NODE_ENV === 'test') {
    const raw = (env.STUVIN_EDITION || env.NEXT_PUBLIC_STUVIN_EDITION || 'cloud')
      .trim()
      .toLowerCase()
    return raw === 'community' ? 'community' : 'cloud'
  }
  return 'community'
}

export function isCommunityEdition(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return getStuvinEdition(env) === 'community'
}

export function isCloudEdition(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return getStuvinEdition(env) === 'cloud'
}
