import type { Metadata } from 'next'
import { getLocale } from 'next-intl/server'
import { getGitHubRepoStats } from '@/lib/github-stats'
import { OpenSourceClient } from './open-source-client'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const isVi = locale !== 'en'

  return {
    title: isVi
      ? 'STUVIN Open Source — Community Edition (AGPL-3.0) | STUVIN'
      : 'STUVIN Open Source — Community Edition (AGPL-3.0) | STUVIN',
    description: isVi
      ? 'Khám phá STUVIN Community Edition mã nguồn mở AGPL-3.0 trên GitHub. Tự triển khai 1 Studio với 100% tính năng qua 1 lệnh Docker Compose, kiến trúc DDD & PostgreSQL FORCE RLS.'
      : 'Explore STUVIN Community Edition (AGPL-3.0) on GitHub. Self-host 1 Studio with 100% Studio features via Docker Compose, built with DDD and PostgreSQL FORCE RLS.',
  }
}

export default async function OpenSourcePage() {
  const stats = await getGitHubRepoStats()
  return <OpenSourceClient initialStars={stats.stars} />
}
