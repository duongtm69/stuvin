import { redirect } from 'next/navigation'

/**
 * apps/web/app/portal/page.tsx
 *
 * Customer Portal PWA start URL entry point.
 * Seamlessly routes student / member to their Customer Experience dashboard & feed.
 */
export default function PortalIndexPage() {
  redirect('/customer/feed')
}
