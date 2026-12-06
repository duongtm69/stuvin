import type { Metadata } from 'next'
import { getLocale } from 'next-intl/server'
import { TiersClient } from './tiers-client'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const isVi = locale !== 'en'
  return {
    title: isVi ? 'Phân hạng truy cập cộng đồng | STUVIN Studio' : 'Community Access Tiers | STUVIN Studio',
    description: isVi
      ? 'Thiết lập quy tắc phân quyền truy cập bảng tin cộng đồng theo gói hội viên, thẻ tập và nhãn khách hàng.'
      : 'Configure community feed access rules by membership packages, class passes, and customer tags.',
  }
}

export default function CommunityTiersPage() {
  return <TiersClient />
}
