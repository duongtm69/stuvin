import { redirect } from 'next/navigation'

/**
 * apps/web/app/customer/dashboard/page.tsx
 *
 * Customer Dashboard entry route — redirects to Customer Community Feed (/customer/feed)
 * matching the STUVIN Screenshot 4 architecture.
 */
export default function CustomerDashboardPage() {
  redirect('/customer/feed')
}
