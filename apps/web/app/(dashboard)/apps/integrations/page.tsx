import type { Metadata } from 'next'
import { getLocale } from 'next-intl/server'
import { IntegrationsClient } from './integrations-client'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const isVi = locale !== 'en'
  return {
    title: isVi ? 'Tích hợp | STUVIN Studio' : 'Integrations | STUVIN Studio',
    description: isVi
      ? 'Kết nối cổng thanh toán (Stripe, SePay / VietQR), kênh liên lạc và dịch vụ bên thứ ba.'
      : 'Connect payment gateways (Stripe, SePay / VietQR), messaging channels, and third-party services.',
  }
}

export default function IntegrationsPage() {
  return <IntegrationsClient />
}
