'use client'

import React, { useState } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Bell, Check, SpinnerGap, Info, CheckCircle, WarningCircle } from '@phosphor-icons/react'

interface NotificationItem {
  id: string
  type: string
  title: string
  body: string
  read: boolean
  createdAt: string
}

export function NotificationCenterDropdown() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [isOpen, setIsOpen] = useState(false)
  const queryClient = useQueryClient()

  const { data, isLoading } = useQuery({
    queryKey: ['notifications-list'],
    queryFn: async () => {
      const res = await fetch('/api/notifications')
      return res.json()
    },
    refetchInterval: 15000,
  })

  const readMutation = useMutation({
    mutationFn: async (notificationId?: string) => {
      const res = await fetch('/api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationId }),
      })
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications-list'] })
    },
  })

  const notifications = data?.notifications || []
  const unreadCount = data?.unreadCount || 0

  const getNotifBadge = (type: string) => {
    switch (type) {
      case 'BOOKING_CONFIRMATION':
      case 'ATTENDANCE_CHECKED_IN':
      case 'WAITLIST_PROMOTED':
        return <CheckCircle size={14} className="text-emerald-400 shrink-0" weight="fill" />
      case 'REVENUE_IMPACT':
        return <CheckCircle size={14} className="text-teal-400 shrink-0" weight="fill" />
      case 'WAITLIST_CONFIRMATION':
        return <Info size={14} className="text-amber-400 shrink-0" weight="fill" />
      case 'CANCELLATION_CONFIRMED':
        return <WarningCircle size={14} className="text-rose-400 shrink-0" weight="fill" />
      default:
        return <Info size={14} className="text-blue-400 shrink-0" weight="fill" />
    }
  }

  return (
    <div className="relative">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="relative p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
        title={isVi ? 'Thông báo' : 'Notifications'}
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center animate-pulse">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
          <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl z-50 overflow-hidden flex flex-col max-h-[460px]">
            <div className="p-3.5 border-b border-[var(--border-default)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="font-bold text-[var(--text-primary)] text-xs font-manrope">
                  {isVi ? 'Trung Tâm Thông Báo' : 'Notification Center'}
                </span>
                {unreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/20 text-rose-500">
                    {unreadCount} {isVi ? 'mới' : 'new'}
                  </span>
                )}
              </div>
              {unreadCount > 0 && (
                <button
                  onClick={() => readMutation.mutate(undefined)}
                  className="text-[11px] text-[var(--brand-primary)] hover:underline font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Check size={12} weight="bold" />
                  <span>{isVi ? 'Đọc tất cả' : 'Mark all read'}</span>
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
              {isLoading ? (
                <div className="p-6 flex items-center justify-center gap-2 text-[var(--text-muted)] text-xs">
                  <SpinnerGap size={16} className="animate-spin text-[var(--brand-primary)]" />
                  <span>{isVi ? 'Đang tải thông báo...' : 'Loading notifications...'}</span>
                </div>
              ) : notifications.length === 0 ? (
                <div className="p-6 text-center text-[var(--text-muted)] text-xs">
                  {isVi ? 'Bạn không có thông báo mới nào.' : 'You have no new notifications.'}
                </div>
              ) : (
                (notifications as NotificationItem[]).map((n) => (
                  <div
                    key={n.id}
                    onClick={() => !n.read && readMutation.mutate(n.id)}
                    className={`p-3.5 text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                      n.read ? 'bg-transparent opacity-70' : 'bg-[var(--brand-surface)]/40 hover:bg-[var(--brand-surface)]/70'
                    }`}
                  >
                    {getNotifBadge(n.type)}
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-[var(--text-primary)] truncate">{n.title}</p>
                      <p className="text-xs text-[var(--text-secondary)] line-clamp-2 mt-0.5">{n.body}</p>
                      <span className="text-[10px] text-[var(--text-muted)] mt-1 block">
                        {new Date(n.createdAt).toLocaleTimeString(isVi ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' })} &bull;{' '}
                        {new Date(n.createdAt).toLocaleDateString(isVi ? 'vi-VN' : 'en-US')}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
