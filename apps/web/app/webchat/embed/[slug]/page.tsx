import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { prisma } from '@stuvin/db'
import { getWebchatSettings } from '@/lib/webchat-settings'
import { hasWebchatLeadStage } from '@/lib/webchat-pipeline'
import { WebchatLeadForm } from './webchat-lead-form'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Liên hệ studio',
  robots: { index: false, follow: false },
}

export default async function WebchatEmbedPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!/^[a-z0-9-]{1,100}$/i.test(slug)) notFound()

  const org = await prisma.organization.findUnique({
    where: { slug, deletedAt: null },
    select: { id: true, name: true, slug: true, settings: true },
  })
  if (!org) notFound()

  const settings = getWebchatSettings(org.settings)
  if (!settings.isEnabled) notFound()
  if (!(await hasWebchatLeadStage(org.id))) notFound()

  return <WebchatLeadForm studioName={org.name} studioSlug={org.slug} settings={settings} />
}
