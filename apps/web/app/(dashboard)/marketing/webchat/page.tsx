import type { Metadata } from 'next'
import { getLocale } from 'next-intl/server'
import { WebchatClient } from './webchat-client'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const isEn = locale === 'en'
  return {
    title: isEn
      ? 'Lead Capture Widget | Marketing & Growth | STUVIN Studio'
      : 'Khung chat tư vấn website | Tiếp thị & Tăng trưởng | STUVIN Studio',
    description: isEn
      ? 'Embeddable contact form for studio websites that saves prospective students to CRM.'
      : 'Khung chat và biểu mẫu liên hệ nhúng lên website studio, tự động lưu khách hàng tiềm năng vào CRM.',
  }
}

export default function MarketingWebchatPage() {
  return <WebchatClient />
}
