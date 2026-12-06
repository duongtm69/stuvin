'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useLocale } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import { ChatTeardropText, Tray, CheckCircle, Bell } from '@phosphor-icons/react'

interface StaffNotificationItem {
  id: string
  title: string
  body?: string | null
  message?: string | null
  read: boolean
  createdAt: string
}

export default function StaffMessagesPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [filter, setFilter] = useState<'ALL' | 'UNREAD'>('ALL')

  const notifications = useQuery<StaffNotificationItem[]>({
    queryKey: ['staff-messages-notifications'],
    queryFn: async () => {
      const res = await fetch('/api/notifications', { cache: 'no-store' })
      if (!res.ok) return []
      const json = (await res.json()) as {
        notifications?: StaffNotificationItem[]
        data?: StaffNotificationItem[]
      }
      return json.notifications ?? json.data ?? []
    },
  })

  const items = (notifications.data ?? []).filter((item) =>
    filter === 'UNREAD' ? !item.read : true
  )

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">
            {isVi ? 'Tin Nhắn & Thông Báo Ca Trực' : 'Shift Messages & Notifications'}
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            {isVi
              ? 'Theo dõi thông báo vận hành tại quầy và trao đổi nhanh với học viên.'
              : 'Follow front-desk operational updates and message customers quickly.'}
          </p>
        </div>
        <Link
          href="/inbox"
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 px-4 py-2 text-xs font-bold text-white no-underline transition-colors"
        >
          <Tray size={15} weight="bold" />
          <span>{isVi ? 'Mở Hộp Thư Đa Kênh' : 'Open Omnichannel Inbox'}</span>
        </Link>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setFilter('ALL')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
            filter === 'ALL'
              ? 'border-blue-500 bg-blue-500/15 text-blue-200'
              : 'border-slate-700 bg-slate-900/60 text-slate-400'
          }`}
        >
          {isVi ? 'Tất cả' : 'All'} ({notifications.data?.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setFilter('UNREAD')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
            filter === 'UNREAD'
              ? 'border-blue-500 bg-blue-500/15 text-blue-200'
              : 'border-slate-700 bg-slate-900/60 text-slate-400'
          }`}
        >
          {isVi ? 'Chưa đọc' : 'Unread'} ({(notifications.data ?? []).filter((n) => !n.read).length})
        </button>
      </div>

      {notifications.isPending ? (
        <p className="text-sm text-slate-400">{isVi ? 'Đang tải tin nhắn và thông báo...' : 'Loading messages and notifications...'}</p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center space-y-2">
          <ChatTeardropText size={28} className="mx-auto text-slate-500" />
          <p className="text-sm font-medium text-slate-300">
            {isVi ? 'Hiện chưa có tin nhắn hoặc thông báo ca trực mới.' : 'No new shift messages or notifications.'}
          </p>
          <p className="text-xs text-slate-500">
            {isVi
              ? 'Các yêu cầu hỗ trợ từ học viên hoặc thông báo điểm danh sẽ hiển thị tại đây.'
              : 'Customer inquiries and attendance alerts will appear here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                <Bell size={18} className="text-blue-400 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-white">{item.title}</div>
                  {(item.body || item.message) && (
                    <div className="text-xs text-slate-400 mt-1">{item.body || item.message}</div>
                  )}
                  <div className="text-[11px] text-slate-500 mt-1">
                    {new Date(item.createdAt).toLocaleString(isVi ? 'vi-VN' : 'en-US')}
                  </div>
                </div>
              </div>
              {item.read && (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                  <CheckCircle size={13} weight="fill" />
                  <span>{isVi ? 'Đã xem' : 'Read'}</span>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
