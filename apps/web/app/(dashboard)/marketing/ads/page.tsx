import type { Metadata } from 'next'
import { AdsClient } from './ads-client'

export const metadata: Metadata = {
  title: 'Ads & UTM Tracking | Marketing & Growth | STUVIN Studio',
  description: 'Meta Pixel, TikTok Pixel setup, and campaign UTM parameter builder for multi-channel attribution.',
}

export default function MarketingAdsPage() {
  return <AdsClient />
}
