import type { Metadata } from 'next'
import { getLocale } from 'next-intl/server'
import { PageHeader } from '@/components/ui/shared'
import { RevenueIntelligenceDashboard } from '../revenue-client'

export const metadata: Metadata = {
  title: 'Revenue & MRR | Marketing & Growth | STUVIN Studio',
  description: 'Revenue metrics, customer history, and follow-up opportunities from studio records.',
}

export default async function MarketingRevenuePage() {
  const locale = await getLocale()
  const isVi = locale !== 'en'

  return (
    <div className="space-y-6 font-inter max-w-full">
      <PageHeader
        title={isVi ? 'Doanh thu & MRR' : 'Revenue & MRR'}
        subtitle={
          isVi
            ? 'Chỉ số doanh thu, học viên giá trị cao và cơ hội tư vấn từ dữ liệu studio'
            : 'Revenue metrics, high-value students, and follow-up opportunities from studio records'
        }
      />
      <RevenueIntelligenceDashboard />
    </div>
  )
}
