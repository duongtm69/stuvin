'use client'

import { useEffect, useState } from 'react'
import { useLocale } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import { MagnifyingGlass } from '@phosphor-icons/react'

interface StaffCustomer {
  id: string
  fullName: string
  phone: string | null
  email: string | null
  status: string
  passName: string | null
  passStatus: string | null
  remainingCredits: number | null
}

interface CustomerResult {
  items: StaffCustomer[]
  total: number
  page: number
  totalPages: number
}

export default function StaffCustomersPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])

  const customers = useQuery<CustomerResult>({
    queryKey: ['staff-customers', search, page],
    gcTime: 0,
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page) })
      if (search) params.set('search', search)
      const response = await fetch(`/api/staff/customers?${params}`, { cache: 'no-store' })
      if (!response.ok) throw new Error(isVi ? `Không thể tải khách hàng (${response.status})` : `Unable to load customers (${response.status})`)
      return response.json() as Promise<CustomerResult>
    },
  })

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-white tracking-tight">{isVi ? 'Tra Cứu Thông Tin Học Viên' : 'Customer Lookup'}</h1>
        <p className="text-sm text-slate-400 mt-1">
          {isVi
            ? 'Tìm kiếm theo tên, số điện thoại hoặc email để kiểm tra gói tập còn hiệu lực tại quầy.'
            : 'Search by name, phone, or email to verify active passes at the front desk.'}
        </p>
      </div>

      <div className="relative max-w-md">
        <MagnifyingGlass size={16} className="absolute left-3.5 top-3 text-slate-500" />
        <input
          type="search"
          placeholder={isVi ? 'Nhập tên, số điện thoại hoặc email...' : 'Enter name, phone, or email...'}
          value={query}
          onChange={(event) => { setQuery(event.target.value); setPage(1) }}
          className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-700 bg-slate-800/80 text-white text-xs focus:outline-none focus:border-blue-500"
        />
      </div>

      {customers.isPending ? <p className="text-sm text-slate-400">{isVi ? 'Đang tải khách hàng...' : 'Loading customers...'}</p> : null}
      {customers.isError ? <p role="alert" className="text-sm text-rose-300">{customers.error.message}</p> : null}
      {customers.data && customers.data.items.length === 0 ? (
        <p className="text-sm text-slate-400">{isVi ? 'Không tìm thấy khách hàng phù hợp.' : 'No matching customers found.'}</p>
      ) : null}

      {customers.data && customers.data.items.length > 0 ? (
        <>
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-900/80 text-slate-400 font-semibold">
                <tr>
                  <th className="py-3 px-4">{isVi ? 'Họ và tên' : 'Full name'}</th>
                  <th className="py-3 px-4">{isVi ? 'Số điện thoại' : 'Phone'}</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">{isVi ? 'Gói tập còn hiệu lực' : 'Active pass'}</th>
                  <th className="py-3 px-4 text-center">{isVi ? 'Trạng thái gói' : 'Pass status'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-200">
                {customers.data.items.map((customer) => (
                  <tr key={customer.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3.5 px-4 font-bold text-white">
                      <span className="inline-flex w-7 h-7 mr-2 rounded-full bg-blue-500/10 text-blue-400 items-center justify-center font-bold">
                        {customer.fullName.charAt(0)}
                      </span>
                      {customer.fullName}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-300">{customer.phone ?? '—'}</td>
                    <td className="py-3.5 px-4 text-slate-400">{customer.email ?? '—'}</td>
                    <td className="py-3.5 px-4 font-medium text-teal-300">
                      {customer.passName ?? (isVi ? 'Chưa có gói đang hiệu lực' : 'No active pass')}
                      {customer.remainingCredits !== null ? (isVi ? ` · Còn ${customer.remainingCredits} lượt` : ` · ${customer.remainingCredits} left`) : ''}
                    </td>
                    <td className="py-3.5 px-4 text-center">{customer.passStatus ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>{isVi ? `${customers.data.total} khách hàng · Trang ${customers.data.page}/${customers.data.totalPages}` : `${customers.data.total} customers · Page ${customers.data.page}/${customers.data.totalPages}`}</span>
            <div className="flex gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border border-slate-700 px-3 py-1.5 disabled:opacity-40">{isVi ? 'Trước' : 'Previous'}</button>
              <button type="button" disabled={page >= customers.data.totalPages} onClick={() => setPage(page + 1)} className="rounded-lg border border-slate-700 px-3 py-1.5 disabled:opacity-40">{isVi ? 'Sau' : 'Next'}</button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}
