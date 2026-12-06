'use client'

import React, { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  Bell,
  Check,
  Checks,
  Calendar,
  CurrencyCircleDollar,
  Users,
  Sparkle,
  Tag,
  CircleNotch,
  CheckCircle,
  BellSlash,
  ChatCircleDots,
} from '@phosphor-icons/react'

interface NotificationItem {
  id: string
  type: string
  title: string
  body: string
  read: boolean
  readAt?: string | null
  createdAt: string
}

function timeAgo(dateString: string, locale: string) {
  try {
    const date = new Date(dateString)
    const now = new Date()
    const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000)

    if (diffInSeconds < 60) return locale === 'vi' ? 'Vừa xong' : 'Just now'
    if (diffInSeconds < 3600) {
      const minutes = Math.floor(diffInSeconds / 60)
      return locale === 'vi' ? `${minutes} phút trước` : `${minutes}m ago`
    }
    if (diffInSeconds < 86400) {
      const hours = Math.floor(diffInSeconds / 3600)
      return locale === 'vi' ? `${hours} giờ trước` : `${hours}h ago`
    }
    if (diffInSeconds < 86400 * 7) {
      const days = Math.floor(diffInSeconds / 86400)
      return locale === 'vi' ? `${days} ngày trước` : `${days}d ago`
    }
    return date.toLocaleDateString(locale === 'vi' ? 'vi-VN' : 'en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  } catch {
    return dateString
  }
}

function getNotificationIcon(type: string) {
  switch (type) {
    case 'PAYMENT_RECEIVED':
      return <CurrencyCircleDollar size={20} className="text-emerald-500" weight="fill" />
    case 'ENROLLMENT_ACTIVATED':
      return <Users size={20} className="text-blue-500" weight="fill" />
    case 'CLASS_SCHEDULED':
      return <Calendar size={20} className="text-indigo-500" weight="fill" />
    case 'COMMUNITY_POST':
      return <Sparkle size={20} className="text-amber-500" weight="fill" />
    case 'PROMOTION':
      return <Tag size={20} className="text-rose-500" weight="fill" />
    case 'IN_APP_MESSAGE':
    case 'INBOX_MESSAGE':
      return <ChatCircleDots size={20} className="text-sky-500" weight="fill" />
    default:
      return <Bell size={20} className="text-[var(--brand-primary,#4F46E5)]" weight="fill" />
  }
}

export default function CustomerNotificationsPage() {
  const locale = useLocale()
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState<'all' | 'unread'>('all')

  // Real fetch from /api/notifications
  const { data, isLoading } = useQuery<{
    success: boolean
    unreadCount: number
    notifications: NotificationItem[]
  }>({
    queryKey: ['notifications'],
    queryFn: async () => {
      const res = await fetch('/api/notifications')
      if (!res.ok) return { success: false, unreadCount: 0, notifications: [] }
      return res.json()
    },
    refetchInterval: 15000,
  })

  // Mark single notification as read
  const markReadMutation = useMutation({
    mutationFn: async (notificationId: string) => {
      const res = await fetch('/api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationId }),
      })
      if (!res.ok) throw new Error('Failed to mark read')
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })

  // Mark all notifications as read
  const markAllReadMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      if (!res.ok) throw new Error('Failed to mark all read')
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })

  const notifications = data?.notifications ?? []
  const unreadCount = data?.unreadCount ?? notifications.filter((n) => !n.read && !n.readAt).length

  const filteredNotifications = useMemo(() => {
    if (activeTab === 'unread') {
      return notifications.filter((n) => !n.read && !n.readAt)
    }
    return notifications
  }, [notifications, activeTab])

  return (
    <div className="space-y-6 font-inter max-w-4xl mx-auto pb-12">
      {/* ── 1. Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-[var(--border-default)]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[var(--text-primary)] tracking-tight font-manrope">
            {locale === 'vi' ? 'Thông báo' : 'Notifications'}
          </h1>
          <p className="text-xs md:text-sm text-[var(--text-secondary)] mt-1">
            {locale === 'vi'
              ? 'Cập nhật lịch học, giao dịch và thông tin mới nhất từ studio của bạn.'
              : 'Updates about your classes, transactions, and announcements from your studios.'}
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            disabled={markAllReadMutation.isPending}
            onClick={() => markAllReadMutation.mutate()}
            className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[var(--bg-surface)] border border-[var(--border-default)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors shadow-sm disabled:opacity-50"
          >
            {markAllReadMutation.isPending ? (
              <CircleNotch size={14} className="animate-spin text-[var(--brand-primary,#4F46E5)]" />
            ) : (
              <Checks size={15} weight="bold" className="text-[var(--brand-primary,#4F46E5)]" />
            )}
            <span>{locale === 'vi' ? 'Đánh dấu tất cả đã đọc' : 'Mark all as read'}</span>
          </button>
        )}
      </div>

      {/* ── 2. Filter Tabs ── */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('all')}
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
            activeTab === 'all'
              ? 'bg-[var(--brand-primary,#4F46E5)] text-white shadow-sm'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:text-[var(--text-primary)]'
          }`}
        >
          <span>{locale === 'vi' ? 'Tất cả' : 'All'}</span>
          <span
            className={`text-[11px] px-1.5 py-0.2 rounded-full ${
              activeTab === 'all' ? 'bg-white/20 text-white' : 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
            }`}
          >
            {notifications.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('unread')}
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
            activeTab === 'unread'
              ? 'bg-[var(--brand-primary,#4F46E5)] text-white shadow-sm'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:text-[var(--text-primary)]'
          }`}
        >
          <span>{locale === 'vi' ? 'Chưa đọc' : 'Unread'}</span>
          {unreadCount > 0 && (
            <span
              className={`text-[11px] px-1.5 py-0.2 rounded-full font-bold ${
                activeTab === 'unread' ? 'bg-white/20 text-white' : 'bg-red-500 text-white'
              }`}
            >
              {unreadCount}
            </span>
          )}
        </button>
      </div>

      {/* ── 3. Notification List / States ── */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)]">
          <CircleNotch size={28} className="animate-spin text-[var(--brand-primary,#4F46E5)] mb-3" />
          <p className="text-xs text-[var(--text-muted)]">
            {locale === 'vi' ? 'Đang tải thông báo...' : 'Loading notifications...'}
          </p>
        </div>
      ) : filteredNotifications.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 px-4 bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] text-center">
          <div className="w-14 h-14 rounded-2xl bg-[var(--bg-surface-muted)] flex items-center justify-center text-[var(--text-muted)] mb-3.5">
            {activeTab === 'unread' ? <CheckCircle size={28} weight="duotone" /> : <BellSlash size={28} weight="duotone" />}
          </div>
          <h3 className="text-sm md:text-base font-bold text-[var(--text-primary)] font-manrope">
            {activeTab === 'unread'
              ? locale === 'vi'
                ? 'Không có thông báo chưa đọc'
                : 'No unread notifications'
              : locale === 'vi'
              ? 'Chưa có thông báo nào'
              : 'No notifications yet'}
          </h3>
          <p className="text-xs text-[var(--text-secondary)] max-w-sm mt-1.5">
            {activeTab === 'unread'
              ? locale === 'vi'
                ? 'Bạn đã xem tất cả thông báo gần đây.'
                : 'You are all caught up.'
              : locale === 'vi'
              ? 'Khi có thông báo về lịch học, giao dịch hoặc cập nhật từ studio, thông báo sẽ hiển thị ở đây.'
              : 'When your studio posts updates or sends class reminders, they will appear here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredNotifications.map((n) => {
            const isUnread = !n.read && !n.readAt
            return (
              <div
                key={n.id}
                className={`relative group flex items-start gap-3.5 p-4 rounded-xl border transition-all ${
                  isUnread
                    ? 'bg-[var(--bg-surface)] border-[var(--border-default)] shadow-sm'
                    : 'bg-[var(--bg-surface)]/60 border-[var(--border-default)]/60 opacity-85 hover:opacity-100'
                }`}
              >
                {/* Type Icon */}
                <div className="w-10 h-10 rounded-xl bg-[var(--bg-surface-muted)] flex items-center justify-center shrink-0 mt-0.5">
                  {getNotificationIcon(n.type)}
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0 pr-6">
                  <div className="flex items-center gap-2">
                    <h4
                      className={`text-xs md:text-sm tracking-tight ${
                        isUnread
                          ? 'font-bold text-[var(--text-primary)]'
                          : 'font-medium text-[var(--text-secondary)]'
                      }`}
                    >
                      {n.title}
                    </h4>
                    {isUnread && (
                      <span className="w-2 h-2 rounded-full bg-[var(--brand-primary,#4F46E5)] shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed break-words whitespace-pre-wrap">
                    {n.body}
                  </p>
                  <span className="inline-block text-[11px] text-[var(--text-muted)] mt-2">
                    {timeAgo(n.createdAt, locale)}
                  </span>
                </div>

                {/* Mark as read single button */}
                {isUnread && (
                  <div className="absolute top-3.5 right-3.5">
                    <button
                      type="button"
                      title={locale === 'vi' ? 'Đánh dấu đã đọc' : 'Mark as read'}
                      onClick={() => markReadMutation.mutate(n.id)}
                      disabled={markReadMutation.isPending}
                      className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--brand-primary,#4F46E5)] hover:bg-[var(--bg-surface-muted)] transition-colors"
                    >
                      <Check size={14} weight="bold" />
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
