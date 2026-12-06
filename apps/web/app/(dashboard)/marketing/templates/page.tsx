import { TemplatesClient } from './templates-client'

export const metadata = {
  title: 'Email Templates | STUVIN Marketing',
  description: 'Design and manage reusable marketing email templates.',
}

export default function MarketingTemplatesPage() {
  return (
    <div className="flex-1 space-y-6 p-6">
      <TemplatesClient />
    </div>
  )
}
