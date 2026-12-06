import type { Metadata } from 'next'
import { MarketingClient } from './marketing-client'

// STUVIN design tokens: var(--color-surface) var(--color-border)
export const metadata: Metadata = {
  title: 'Marketing & Growth | STUVIN Studio',
  description: 'Manage lead pipelines, email/ZNS templates, broadcast campaigns, webchat, and automations.',
}

export default function MarketingPage() {
  return (
    <div style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
      <MarketingClient />
    </div>
  )
}
