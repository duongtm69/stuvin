import { NextResponse } from 'next/server'
import { getGitHubRepoStats } from '@/lib/github-stats'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(): Promise<NextResponse> {
  const stats = await getGitHubRepoStats()

  return NextResponse.json(stats, {
    status: 200,
    headers: {
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  })
}
