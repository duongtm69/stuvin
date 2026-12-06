'use client'

import React from 'react'
import { useLocale } from 'next-intl'
import { PageHeader } from '@/components/ui/shared'
import { AppointmentsClient } from '../appointments-client'

export default function BoardsPage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <PageHeader
        title={isEn ? 'Boards' : 'Bảng phân loại lịch (Boards)'}
        subtitle={
          isEn
            ? 'Manage appointment boards, slot intervals, and service assignments'
            : 'Quản lý bảng phân loại lịch, khoảng thời gian slot và dịch vụ liên kết'
        }
      />
      <AppointmentsClient fixedTab="boards" />
    </div>
  )
}
