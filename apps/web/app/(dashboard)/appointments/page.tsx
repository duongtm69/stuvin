'use client'

import React, { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import { PageHeader } from '@/components/ui/shared'
import { AppointmentsClient } from './appointments-client'

function AppointmentsPageContent() {
  const searchParams = useSearchParams()
  const locale = useLocale()
  const isEn = locale === 'en'
  const tab = searchParams.get('tab') || 'schedule'

  const headers = {
    schedule: {
      title: isEn ? 'Appointments Schedule' : 'Lịch hẹn dịch vụ',
      subtitle: isEn
        ? 'Manage personal trainer appointments, room allocations, and dedicated equipment resources'
        : 'Quản lý lịch hẹn huấn luyện viên cá nhân, điều phối phòng tập và thiết bị chuyên dụng',
    },
    reservations: {
      title: isEn ? 'Reservations' : 'Lịch đặt chỗ (Reservations)',
      subtitle: isEn
        ? 'All upcoming, past, and completed appointment bookings'
        : 'Danh sách tất cả các lượt đặt hẹn sắp tới, đã qua và hoàn thành',
    },
    requests: {
      title: isEn ? 'Requests' : 'Yêu cầu đặt lịch (Requests)',
      subtitle: isEn
        ? 'Client appointment requests waiting for studio confirmation'
        : 'Yêu cầu đặt lịch dịch vụ đang chờ studio duyệt',
    },
    services: {
      title: isEn ? 'Services & Add-ons' : 'Dịch vụ & Tiện ích (Services & Add-ons)',
      subtitle: isEn
        ? 'Configure appointment services, pricing, and category offerings'
        : 'Thiết lập dịch vụ hẹn riêng, bảng giá và tiện ích bổ sung',
    },
    boards: {
      title: isEn ? 'Boards' : 'Bảng phân loại lịch (Boards)',
      subtitle: isEn
        ? 'Manage appointment boards, slot intervals, and service assignments'
        : 'Quản lý bảng phân loại lịch, khoảng thời gian slot và dịch vụ liên kết',
    },
  }

  const currentHeader = headers[tab as keyof typeof headers] || headers.schedule

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <PageHeader
        title={currentHeader.title}
        subtitle={currentHeader.subtitle}
      />
      <AppointmentsClient fixedTab={tab as any} />
    </div>
  )
}

export default function AppointmentsPage() {
  const locale = useLocale()
  const isEn = locale === 'en'
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-[var(--text-muted)]">{isEn ? 'Loading...' : 'Đang tải...'}</div>}>
      <AppointmentsPageContent />
    </Suspense>
  )
}
