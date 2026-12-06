'use client'

import React from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { PageHeader } from '@/components/ui/shared'
import { InboxClient } from './inbox-client'

export default function InboxPage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 120px)', minHeight: '600px' }}>
      <PageHeader
        title={isEn ? 'Unified Inbox' : 'Hộp thư đa kênh (Unified Inbox)'}
        subtitle={
          isEn
            ? 'Two-way client messaging across Email & In-App, internal collaboration and response routing'
            : 'Tin nhắn khách hàng qua Email & In-App, trao đổi nội bộ và điều phối xử lý'
        }
      />

      <div style={{ marginBottom: '12px' }}>
        <Link href="/inbox/email-journal" style={{ color: 'var(--color-primary, #4F46E5)', fontSize: '14px', fontWeight: 600 }}>
          {isEn ? 'Review email deliveries' : 'Đối soát email'}
        </Link>
      </div>

      <div style={{ flex: 1, minHeight: 0 }}>
        <InboxClient />
      </div>
    </div>
  )
}

