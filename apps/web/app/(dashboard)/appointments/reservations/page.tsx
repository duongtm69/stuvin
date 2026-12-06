'use client'

import React from 'react'
import { useLocale } from 'next-intl'
import { PageHeader } from '@/components/ui/shared'
import { AppointmentsClient } from '../appointments-client'

export default function ReservationsPage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <PageHeader
        title={isEn ? 'Reservations' : 'Lịch đặt chỗ (Reservations)'}
        subtitle={
          isEn
            ? 'All upcoming, past, and completed appointment bookings'
            : 'Danh sách tất cả các lượt đặt hẹn sắp tới, đã qua và hoàn thành'
        }
      />
      <AppointmentsClient fixedTab="reservations" />
    </div>
  )
}
