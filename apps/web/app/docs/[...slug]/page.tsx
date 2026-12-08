import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { getLocale } from 'next-intl/server'
import { DocsShell } from '@/components/docs/docs-shell'
import { getDocBySlug } from '@/lib/docs/registry'
import { getGitHubRepoStats } from '@/lib/github-stats'
import { getDocsCanonicalUrl } from '@/lib/open-source'

export const dynamic = 'force-dynamic'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string[] }>
}): Promise<Metadata> {
  const { slug } = await params
  const doc = getDocBySlug(slug)
  if (!doc) return {}

  const locale = (await getLocale()) === 'en' ? 'en' : 'vi'
  const content = locale === 'vi' ? doc.vi : doc.en
  const canonical = getDocsCanonicalUrl(doc.slug)

  return {
    title: `${content.title} | STUVIN Docs`,
    description: content.description,
    alternates: { canonical },
    openGraph: {
      title: `${content.title} | STUVIN Docs`,
      description: content.description,
      url: canonical,
      type: 'article',
    },
  }
}

export default async function DocsArticlePage({
  params,
}: {
  params: Promise<{ slug: string[] }>
}) {
  const { slug } = await params
  const doc = getDocBySlug(slug)
  if (!doc) notFound()

  const [rawLocale, hdrs, stats] = await Promise.all([
    getLocale(),
    headers(),
    getGitHubRepoStats(),
  ])
  const locale = rawLocale === 'en' ? 'en' : 'vi'
  const isDocsHost = hdrs.get('x-stuvin-docs-host') === '1'

  return (
    <DocsShell
      doc={doc}
      locale={locale}
      isDocsHost={isDocsHost}
      initialStars={stats.stars}
    />
  )
}
