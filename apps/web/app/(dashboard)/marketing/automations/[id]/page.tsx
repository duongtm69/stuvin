import { AutomationDetailClient } from './automation-detail-client'

export const metadata = {
  title: 'Journey Details | STUVIN Marketing',
  description: 'View and manage automation journey steps, versions, and enrollments.',
}

export default async function AutomationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  return (
    <div className="flex-1 space-y-6 p-6">
      <AutomationDetailClient journeyId={id} />
    </div>
  )
}
