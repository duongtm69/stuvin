import { Metadata } from 'next'
import { getLocale } from 'next-intl/server'
import { LeadPipelinesClient } from './lead-pipelines-client'

export const metadata: Metadata = {
  title: 'Sales Pipeline Settings | STUVIN',
  description: 'Manage sales pipelines, custom stages, stage ordering, and win/loss terminal types.',
}

export default async function LeadPipelinesSettingsPage() {
  const locale = await getLocale()
  const isVi = locale !== 'en'

  return (
    <div className="flex flex-col gap-6 p-6 max-w-7xl mx-auto w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            {isVi ? 'Cài đặt Phễu bán hàng' : 'Sales Pipeline Settings'}
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            {isVi
              ? 'Cấu hình phễu bán hàng, các giai đoạn tùy chỉnh, thứ tự hiển thị và cột mốc chuyển đổi.'
              : 'Configure pipelines, custom stages, position ordering, and conversion milestones.'}
          </p>
        </div>
      </div>

      <LeadPipelinesClient />
    </div>
  )
}
