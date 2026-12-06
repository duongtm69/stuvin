import { Metadata } from 'next'
import { redirect } from 'next/navigation'

export const metadata: Metadata = {
  title: 'Offerings & Pricing | STUVIN',
}

/**
 * /settings/offerings is no longer the canonical route.
 * Canonical: /offerings (under Classes navigation)
 * Redirecting permanently to avoid broken links.
 */
export default function OfferingsSettingsRedirectPage() {
  redirect('/offerings')
}
