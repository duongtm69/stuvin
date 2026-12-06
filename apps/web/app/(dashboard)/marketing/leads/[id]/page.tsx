import { Metadata } from 'next'
import { LeadDetailClient } from './lead-detail-client'

export const metadata: Metadata = {
  title: 'Lead Profile & Activity History | STUVIN',
  description: 'View lead details, activity timeline, marketing consents, and convert to customer.',
}

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  return (
    <div className="flex flex-col gap-6 p-6 max-w-7xl mx-auto w-full">
      <LeadDetailClient leadId={id} />
    </div>
  )
}
