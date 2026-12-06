/** Stable domain categories used by the account email controls. */
export function notificationPreferenceCategory(type: string): 'MARKETING' | 'TRANSACTIONAL' | 'FEED_NEW_POST' {
  const normalized = type.toUpperCase()
  if (['FEED_NEW_POST', 'COMMUNITY_POST_PUBLISHED', 'COMMUNITY_NEW_POST'].includes(normalized)) return 'FEED_NEW_POST'
  if (normalized === 'MARKETING' || normalized.startsWith('MARKETING_') || normalized.startsWith('CAMPAIGN_') || normalized.startsWith('PROMOTION_')) return 'MARKETING'
  return 'TRANSACTIONAL'
}
