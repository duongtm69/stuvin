import type { Metadata } from 'next'
import { NetworkPassShareClient } from '@/components/network-passes/network-pass-share-client'

export const metadata: Metadata = { title: 'STUVIN · Shared network pass', robots: { index: false, follow: false }, referrer: 'no-referrer' }
export const dynamic = 'force-dynamic'
export default async function NetworkPassSharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return <NetworkPassShareClient token={token} />
}
