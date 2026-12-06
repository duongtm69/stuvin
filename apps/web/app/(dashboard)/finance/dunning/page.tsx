'use client'

/**
 * apps/web/app/(dashboard)/finance/dunning/page.tsx
 *
 * Dunning & Failed Payments Operations Work Queue
 */

import React, { useState } from 'react'
import { useLocale } from 'next-intl'
import { PageHeader } from '@/components/ui/shared'
import { DunningWorkQueueTab } from '../components/dunning-work-queue'
import { InvoiceDrawer } from '../components/invoice-drawer'

export default function DunningPage() {
  const locale = useLocale()
  const isEn = locale === 'en'
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null)

  return (
    <div className="space-y-6">
      <PageHeader
        title={isEn ? 'Dunning & Collections Operations' : 'Xử lý Công nợ & Giao dịch Lỗi (Dunning)'}
        subtitle={
          isEn
            ? 'Operational work queue tracking failed card payments, overdue tuition invoices, and auto-dunning reminders'
            : 'Hàng đợi vận hành theo dõi thanh toán thẻ thất bại, hóa đơn học phí quá hạn và tự động gửi thông báo đòi nợ'
        }
      />

      <DunningWorkQueueTab onSelectInvoice={setSelectedInvoiceId} />

      <InvoiceDrawer
        invoiceId={selectedInvoiceId}
        onClose={() => setSelectedInvoiceId(null)}
      />
    </div>
  )
}
