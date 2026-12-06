import type { Metadata } from 'next'
import { SpotfillerClient } from './spotfiller-client'

export const metadata: Metadata = {
  title: 'Spotfiller | Marketing & Growth | STUVIN Studio',
  description: 'Smart spotfiller occupancy boost rules and dynamic promotions to eliminate empty class slots.',
}

export default function MarketingSpotfillerPage() {
  return <SpotfillerClient />
}
