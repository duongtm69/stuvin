import type { Metadata } from 'next'
import { getLocale } from 'next-intl/server'
import { PageHeader } from '@/components/ui/shared'
import { AiAgentSettingsSection } from '../components/ai-agent-settings-section'

export const metadata: Metadata = {
  title: 'AI Support Agent Settings | STUVIN Studio',
  description: 'Configure autonomous 24/7 AI client support, knowledge base FAQs, brand tone, and staff escalation.',
}

export default async function AiAgentSettingsPage() {
  const locale = await getLocale()
  const isVi = locale !== 'en'

  return (
    <div className="space-y-6 font-inter max-w-full">
      <PageHeader
        title={isVi ? 'Trợ lý AI CSKH' : 'AI Support Agent'}
        subtitle={
          isVi
            ? 'Cấu hình Trợ lý AI CSKH 24/7, cơ sở tri thức FAQ và chuyển tiếp nhân viên khi có khiếu nại'
            : 'Configure autonomous 24/7 AI client support, knowledge base FAQs, and staff escalation for complaints'
        }
      />
      <div className="max-w-6xl">
        <AiAgentSettingsSection />
      </div>
    </div>
  )
}
