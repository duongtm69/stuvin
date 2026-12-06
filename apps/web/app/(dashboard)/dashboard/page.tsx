/**
 * apps/web/app/(dashboard)/dashboard/page.tsx
 *
 * Studio Dashboard Page (STUVIN UX Parity)
 * Hiển thị 4 KPI Cards, biểu đồ doanh thu 7 ngày, ca học sắp tới hôm nay, To-do list và hoạt động gần đây.
 */

import type { Metadata } from 'next'
import { DashboardOverviewClient } from '@/components/dashboard/dashboard-overview-client'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Tổng quan Dashboard | STUVIN Studio',
  description: 'Trung tâm điều hành và quản lý vận hành studio phong cách STUVIN.',
}

export default function DashboardPage() {
  return <DashboardOverviewClient />
}
