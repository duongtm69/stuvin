import { CampaignsClient } from './campaigns-client'

export const metadata = {
  title: 'Campaigns | STUVIN Marketing',
  description: 'Manage and launch consent-aware marketing email campaigns.',
}

export default function MarketingCampaignsPage() {
  return (
    <div className="flex-1 space-y-6 p-6">
      <CampaignsClient />
    </div>
  )
}
