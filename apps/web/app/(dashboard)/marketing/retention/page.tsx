import type { Metadata } from 'next'
import { getLocale } from 'next-intl/server'
import { PageHeader } from '@/components/ui/shared'
import { RetentionChurnRiskDashboard } from '../retention-client'

export const metadata: Metadata = {
  title: 'Retention & Churn Risk (AI) | Marketing & Growth | STUVIN Studio',
  description: 'AI-driven customer retention analytics, churn risk warnings, and proactive reactivation sequences.',
}

export default async function MarketingRetentionPage() {
  const locale = await getLocale()
  const isVi = locale !== 'en'

  return (
    <div className="space-y-6 font-inter max-w-full">
      <PageHeader
        title={isVi ? 'Giữ chân & Nguy cơ rời bỏ (AI)' : 'Retention & Churn Risk (AI)'}
        subtitle={
          isVi
            ? 'Hệ thống AI cảnh báo học viên có nguy cơ ngừng tập và gợi ý hành động chăm sóc tái kích hoạt'
            : 'AI-powered alerts for at-risk students with proactive reactivation recommendations'
        }
      />
      <RetentionChurnRiskDashboard />
    </div>
  )
}
