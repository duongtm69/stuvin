'use client'

import React from 'react'
import { useLocale } from 'next-intl'
import { PageHeader } from '@/components/ui/shared'
import { AppointmentsClient } from '../appointments-client'

export default function RequestsPage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <PageHeader
        title={isEn ? 'Requests' : 'Yêu cầu đặt lịch (Requests)'}
        subtitle={
          isEn
            ? 'Client appointment requests waiting for studio confirmation'
            : 'Yêu cầu đặt lịch dịch vụ đang chờ studio duyệt'
        }
      />
      <AppointmentsClient fixedTab="requests" />
    </div>
  )
}
