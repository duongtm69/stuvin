'use client'

import React from 'react'
import { useLocale } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import { Receipt, CheckCircle, SpinnerGap } from '@phosphor-icons/react'

interface CustomerInvoiceItem {
  id: string
  createdAt: string
  paymentMethod: string
  amount: number
  currency: string
  status: string
}

interface CustomerStudioItem {
  id: string
  name: string
  slug: string
}

export default function CustomerPaymentsPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [selectedStudioId, setSelectedStudioId] = React.useState<string>('all')

  const { data: studiosData } = useQuery<{ studios: CustomerStudioItem[] }>({
    queryKey: ['customer-studios'],
    queryFn: async () => {
      const res = await fetch('/api/customer/studios')
      return res.json()
    },
  })

  const studios = studiosData?.studios || []

  const { data, isLoading } = useQuery<{ invoices: CustomerInvoiceItem[] }>({
    queryKey: ['customer-payments', selectedStudioId],
    queryFn: async () => {
      const url = selectedStudioId !== 'all'
        ? `/api/customer/payments?organizationId=${selectedStudioId}`
        : '/api/customer/payments'
      const res = await fetch(url)
      return res.json()
    },
  })

  const invoices = data?.invoices || []

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">{isVi ? 'Lịch Sử Thanh Toán' : 'Payment History'}</h1>
          <p className="text-sm text-slate-400 mt-1">
            {isVi
              ? 'Theo dõi các giao dịch mua thẻ, vé lớp lẻ và biên lai thu tiền.'
              : 'Track your membership purchases, drop-in passes, and payment receipts.'}
          </p>
        </div>

        {studios.length > 1 && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400">Studio:</span>
            <select
              value={selectedStudioId}
              onChange={(e) => setSelectedStudioId(e.target.value)}
              className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-teal-500"
            >
              <option value="all">{isVi ? 'Tất cả studios' : 'All studios'}</option>
              {studios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="p-12 flex justify-center text-slate-400 gap-2">
          <SpinnerGap size={24} className="animate-spin text-teal-400" />
          <span>{isVi ? 'Đang tải hóa đơn...' : 'Loading invoices...'}</span>
        </div>
      ) : invoices.length === 0 ? (
        <div className="p-8 rounded-xl border border-slate-800 bg-slate-900/40 text-center">
          <Receipt size={40} className="mx-auto text-slate-500 mb-2" />
          <p className="text-sm text-slate-300 font-medium">{isVi ? 'Chưa có giao dịch thanh toán nào' : 'No payment transactions yet'}</p>
          <p className="text-xs text-slate-500 mt-1">{isVi ? 'Các hóa đơn mua gói tập sẽ hiển thị tại đây.' : 'Your purchase receipts will appear here.'}</p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-900/80 text-slate-400 font-semibold">
                <tr>
                  <th className="py-3 px-4">{isVi ? 'Mã Hóa Đơn' : 'Invoice ID'}</th>
                  <th className="py-3 px-4">{isVi ? 'Ngày Tạo' : 'Date'}</th>
                  <th className="py-3 px-4">{isVi ? 'Phương Thức' : 'Payment Method'}</th>
                  <th className="py-3 px-4 text-right">{isVi ? 'Số Tiền' : 'Amount'}</th>
                  <th className="py-3 px-4 text-center">{isVi ? 'Trạng Thái' : 'Status'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-200">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-bold text-teal-400">{inv.id.slice(0, 12)}</td>
                    <td className="py-3.5 px-4 text-slate-400">
                      {new Date(inv.createdAt).toLocaleDateString(isVi ? 'vi-VN' : 'en-US')}
                    </td>
                    <td className="py-3.5 px-4 font-medium">{inv.paymentMethod}</td>
                    <td className="py-3.5 px-4 text-right font-bold text-white">
                      {Number(inv.amount).toLocaleString(isVi ? 'vi-VN' : 'en-US')} {inv.currency}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-400">
                        <CheckCircle size={12} weight="fill" />
                        <span>{inv.status}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
