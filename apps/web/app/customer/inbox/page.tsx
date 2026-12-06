import React, { Suspense } from 'react'
import CustomerInboxClient from './customer-inbox-client'

export const metadata = {
  title: 'Hộp thư | STUVIN Member Portal',
  description: 'Trò chuyện trực tiếp với studio và huấn luyện viên của bạn',
}

export default function CustomerInboxPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[400px] text-[var(--text-muted)] text-sm">
          Đang tải hộp thư...
        </div>
      }
    >
      <CustomerInboxClient />
    </Suspense>
  )
}
