'use client'

import React from 'react'
import { useLocale } from 'next-intl'
import { PageHeader } from '@/components/ui/shared'
import { AppointmentsClient } from '../appointments-client'

export default function ServicesPage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <PageHeader
        title={isEn ? 'Services & Add-ons' : 'Dịch vụ & Tiện ích (Services & Add-ons)'}
        subtitle={
          isEn
            ? 'Configure appointment services, pricing, and category offerings'
            : 'Thiết lập dịch vụ hẹn riêng, bảng giá và tiện ích bổ sung'
        }
      />
      <AppointmentsClient fixedTab="services" />
    </div>
  )
}
