import { CampaignDetailClient } from './campaign-detail-client'

export const metadata = {
  title: 'Campaign Details & Delivery Report | STUVIN Marketing',
  description: 'Manage campaign schedule, immutable recipient snapshot, and delivery audit.',
}

export default async function CampaignDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  return (
    <div className="flex-1 space-y-6 p-6">
      <CampaignDetailClient campaignId={id} />
    </div>
  )
}
