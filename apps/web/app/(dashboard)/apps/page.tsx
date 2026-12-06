import type { Metadata } from 'next'
import { getLocale } from 'next-intl/server'
import { AppsClient } from './apps-client'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const isEn = locale === 'en'
  return {
    title: isEn ? 'App Store & Integrations | STUVIN Studio' : 'Kho ứng dụng & Tích hợp | STUVIN Studio',
    description: isEn
      ? 'STUVIN Marketplace apps and payment, messaging, and partner integrations.'
      : 'Kho ứng dụng STUVIN và kết nối cổng thanh toán, kênh liên lạc đối tác.',
  }
}

export default function AppsIntegrationsPage() {
  return <AppsClient />
}
