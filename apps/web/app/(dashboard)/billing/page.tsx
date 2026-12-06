/**
 * apps/web/app/(dashboard)/billing/page.tsx
 *
 * Studio Subscription & Plan Billing Page (Canonical Domain B).
 */

import { Suspense } from 'react'
import type { Metadata } from 'next'
import { getLocale } from 'next-intl/server'
import { getTenantContext } from '@/lib/tenant'
import { StudioSubscriptionService } from '@stuvin/organization'
import { notFound } from 'next/navigation'
import { BillingClient } from './billing-client'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const isVi = locale !== 'en'
  return {
    title: isVi ? 'Gói cước & Thanh toán | STUVIN' : 'Billing & Subscription | STUVIN',
  }
}

export default async function BillingPage() {
  const tenantCtx = await getTenantContext()
  if (!tenantCtx) {
    notFound()
  }

  const overview = await StudioSubscriptionService.getBillingOverview(tenantCtx.organizationId)
  if (!overview) {
    notFound()
  }

  return (
    <Suspense fallback={null}>
      <BillingClient initialData={overview} />
    </Suspense>
  )
}
