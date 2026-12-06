/**
 * Blog localization helper for category and tag display names.
 * Translates taxonomy terms based on active locale, with fallback to database values.
 * NO mock data or article content overrides — database is the Single Source of Truth.
 */

export const CATEGORY_NAME_MAP: Record<string, { vi: string; en: string }> = {
  'guides-tools': { vi: 'Hướng dẫn & Công cụ', en: 'Guides & Tools' },
  'guides-reports': { vi: 'Báo cáo & Cẩm nang', en: 'Guides & Reports' },
  'industry-trends': { vi: 'Xu hướng ngành', en: 'Industry Trends' },
  partners: { vi: 'Đối tác', en: 'Partners' },
  growth: { vi: 'Tăng trưởng & Hội viên', en: 'Growth & Retention' },
  'studio-management': { vi: 'Quản lý Studio', en: 'Studio Management' },
  'opening-studios': { vi: 'Mở Studio', en: 'Opening Studios' },
  product: { vi: 'Sản phẩm & Công nghệ', en: 'Product & Features' },
  other: { vi: 'Khác', en: 'Other' },
  'case-studies': { vi: 'Câu chuyện thành công', en: 'Case Studies' },
}

export function localizeCategoryName(
  slug?: string | null,
  fallbackName?: string | null,
  isVi: boolean = true
): string {
  if (!slug) return fallbackName || ''
  const mapped = CATEGORY_NAME_MAP[slug]
  if (mapped) {
    return isVi ? mapped.vi : mapped.en
  }
  return fallbackName || ''
}

export const TAG_NAME_MAP: Record<string, { vi: string; en: string }> = {
  'studio-growth': { vi: 'Tăng trưởng Studio', en: 'Studio Growth' },
  pilates: { vi: 'Pilates', en: 'Pilates' },
  yoga: { vi: 'Yoga', en: 'Yoga' },
  mindbody: { vi: 'Mindbody', en: 'Mindbody' },
  pricing: { vi: 'Chiến lược Giá', en: 'Pricing' },
  vietqr: { vi: 'Thanh toán VietQR', en: 'VietQR Payments' },
  waitlist: { vi: 'Hàng chờ Tự động', en: 'Waitlist' },
  lagree: { vi: 'Lagree', en: 'Lagree' },
  reformer: { vi: 'Reformer', en: 'Reformer' },
  automation: { vi: 'Tự động hóa', en: 'Automation' },
  operations: { vi: 'Vận hành Studio', en: 'Operations' },
  marketing: { vi: 'Marketing Studio', en: 'Studio Marketing' },
  retention: { vi: 'Giữ chân Hội viên', en: 'Member Retention' },
  booking: { vi: 'Đặt lịch & Xếp lớp', en: 'Scheduling & Booking' },
}

export function localizeTagName(
  slug?: string | null,
  fallbackName?: string | null,
  isVi: boolean = true
): string {
  if (!slug) return fallbackName || ''
  const mapped = TAG_NAME_MAP[slug]
  if (mapped) {
    return isVi ? mapped.vi : mapped.en
  }
  return fallbackName || slug
}
