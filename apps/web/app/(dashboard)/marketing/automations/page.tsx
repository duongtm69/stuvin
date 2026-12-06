import { AutomationsClient } from './automations-client'

export const metadata = {
  title: 'Automations | STUVIN Marketing',
  description: 'Manage and monitor lifecycle automation journeys and triggers.',
}

export default function MarketingAutomationsPage() {
  return (
    <div className="flex-1 space-y-6 p-6">
      <AutomationsClient />
    </div>
  )
}
