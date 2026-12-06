'use client'

import { useRef, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { usePathname } from 'next/navigation'
import { useLocale } from 'next-intl'
import {
  Bell,
  Check,
  Calendar,
  CurrencyDollar,
  User,
  ArrowRight,
  CircleNotch,
} from '@phosphor-icons/react'
import { apiClient, type Notification } from '@stuvin/api-client'
import Link from 'next/link'

interface NotificationsPopoverProps {
  open: boolean
  onClose: () => void
}

function timeAgo(dateString: string, isVi: boolean) {
  const date = new Date(dateString)
  const now = new Date()
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000)

  if (diffInSeconds < 60) return isVi ? 'Vừa xong' : 'Just now'
  if (diffInSeconds < 3600) {
    const mins = Math.floor(diffInSeconds / 60)
    return isVi ? `${mins} phút trước` : `${mins}m ago`
  }
  if (diffInSeconds < 86400) {
    const hrs = Math.floor(diffInSeconds / 3600)
    return isVi ? `${hrs} giờ trước` : `${hrs}h ago`
  }
  const days = Math.floor(diffInSeconds / 86400)
  return isVi ? `${days} ngày trước` : `${days}d ago`
}

function getNotificationIcon(type: string) {
  switch (type) {
    case 'PAYMENT_RECEIVED':
      return <CurrencyDollar size={18} color="#10B981" weight="bold" />
    case 'CLASS_SCHEDULED':
    case 'ENROLLMENT_ACTIVATED':
      return <Calendar size={18} color="#6366F1" weight="bold" />
    case 'STUDENT_ENROLLED':
      return <User size={18} color="#3B82F6" weight="bold" />
    default:
      return <Bell size={18} color="#64748B" weight="bold" />
  }
}

export function NotificationsPopover({ open, onClose }: NotificationsPopoverProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const queryClient = useQueryClient()
  const pathname = usePathname()
  const locale = useLocale()
  const isVi = locale !== 'en'
  const isCustomer = pathname?.startsWith('/customer') ?? false

  // Fetch notifications
  const { data, isLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: async () => {
      if (isCustomer) {
        const res = await fetch('/api/notifications')
        if (!res.ok) return { data: [] }
        const json = await res.json()
        return { data: json.notifications || [] }
      }
      return apiClient.notifications.list()
    },
    enabled: open,
    refetchInterval: open ? 15000 : false,
  })

  // Mark single notification as read
  const markReadMutation = useMutation({
    mutationFn: async (id: string) => {
      if (isCustomer) {
        await fetch('/api/notifications/read', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ notificationId: id }),
        })
      } else {
        await apiClient.notifications.markRead(id)
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })

  // Mark all as read
  const markAllReadMutation = useMutation({
    mutationFn: async () => {
      if (isCustomer) {
        await fetch('/api/notifications/read', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        })
      } else {
        await fetch('/api/me/notifications/read-all', { method: 'POST' })
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })

  // Close on click outside
  useEffect(() => {
    if (!open) return
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [open, onClose])

  // Close on ESC
  useEffect(() => {
    if (!open) return
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open) return null

  const notifications: Notification[] = data?.data ?? []
  const unreadCount = notifications.filter((n) => !n.readAt).length

  return (
    <div
      ref={containerRef}
      style={{
        position: 'absolute',
        top: 'calc(100% + 8px)',
        right: 0,
        width: '380px',
        maxHeight: '520px',
        backgroundColor: 'var(--color-surface, #FFFFFF)',
        border: '1px solid var(--color-border, #E2E8F0)',
        borderRadius: '14px',
        boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
        zIndex: 100,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        animation: 'fadeInModal 150ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* Popover Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '14px 18px',
          borderBottom: '1px solid var(--color-border, #E2E8F0)',
          backgroundColor: 'var(--color-surface, #FFFFFF)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              fontFamily: 'var(--font-manrope, -apple-system, sans-serif)',
              fontSize: '15px',
              fontWeight: 700,
              color: 'var(--color-text-primary, #0F172A)',
            }}
          >
            {isVi ? 'Thông báo' : 'Notifications'}
          </span>
          {unreadCount > 0 && (
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                padding: '2px 7px',
                borderRadius: '10px',
                backgroundColor: 'var(--color-primary-light, #EEF2FF)',
                color: 'var(--color-primary, #4F46E5)',
              }}
            >
              {unreadCount} {isVi ? 'mới' : 'new'}
            </span>
          )}
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => markAllReadMutation.mutate()}
            disabled={markAllReadMutation.isPending}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '12px',
              fontWeight: 500,
              color: 'var(--color-primary, #4F46E5)',
              padding: '4px 6px',
              borderRadius: '4px',
              transition: 'background-color 150ms ease',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--color-surface-raised, #F1F5F9)' }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
          >
            {markAllReadMutation.isPending ? (
              <CircleNotch size={13} className="animate-spin" />
            ) : (
              <Check size={13} weight="bold" />
            )}
            <span>{isVi ? 'Đã đọc tất cả' : 'Mark all read'}</span>
          </button>
        )}
      </div>

      {/* Popover Notification List */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          maxHeight: '380px',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {isLoading ? (
          <div style={{ padding: '30px 20px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', color: '#64748B', fontSize: '13px' }}>
            <CircleNotch size={18} className="animate-spin" color="#6366F1" />
            <span>{isVi ? 'Đang tải thông báo...' : 'Loading notifications...'}</span>
          </div>
        ) : notifications.length === 0 ? (
          <div
            style={{
              padding: '40px 20px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
              gap: '10px',
            }}
          >
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                backgroundColor: 'var(--color-surface-raised, #F1F5F9)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#94A3B8',
              }}
            >
              <Bell size={20} weight="regular" />
            </div>
            <p style={{ margin: 0, fontSize: '13.5px', fontWeight: 500, color: 'var(--color-text-primary, #0F172A)' }}>
              {isVi ? 'Chưa có thông báo mới' : 'No new notifications'}
            </p>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--color-text-muted, #94A3B8)' }}>
              {isVi
                ? 'Các hoạt động về lịch học, đăng ký và thanh toán sẽ hiển thị tại đây.'
                : 'Schedule, booking, and payment updates will appear here.'}
            </p>
          </div>
        ) : (
          notifications.slice(0, 10).map((notif) => {
            const isUnread = !notif.readAt
            return (
              <div
                key={notif.id}
                onClick={() => {
                  if (isUnread) {
                    markReadMutation.mutate(notif.id)
                  }
                }}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '12px',
                  padding: '12px 18px',
                  borderBottom: '1px solid var(--color-border-subtle, #F1F5F9)',
                  backgroundColor: isUnread ? 'var(--color-primary-light, #F8FAFC)' : 'transparent',
                  cursor: 'pointer',
                  transition: 'background-color 150ms ease',
                  position: 'relative',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--color-surface-raised, #F1F5F9)' }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = isUnread ? 'var(--color-primary-light, #F8FAFC)' : 'transparent'
                }}
              >
                {/* Icon box */}
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--color-surface, #FFFFFF)',
                    border: '1px solid var(--color-border, #E2E8F0)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    marginTop: '2px',
                  }}
                >
                  {getNotificationIcon(notif.type)}
                </div>

                {/* Content */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                    <span
                      style={{
                        fontSize: '13px',
                        fontWeight: isUnread ? 700 : 500,
                        color: 'var(--color-text-primary, #0F172A)',
                        textOverflow: 'ellipsis',
                        overflow: 'hidden',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {notif.title}
                    </span>
                    {isUnread && (
                      <span
                        style={{
                          width: '7px',
                          height: '7px',
                          borderRadius: '50%',
                          backgroundColor: '#4F46E5',
                          flexShrink: 0,
                        }}
                      />
                    )}
                  </div>
                  <p
                    style={{
                      margin: '2px 0 0',
                      fontSize: '12px',
                      color: 'var(--color-text-secondary, #64748B)',
                      lineHeight: '1.4',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {notif.body}
                  </p>
                  <span
                    style={{
                      display: 'inline-block',
                      marginTop: '4px',
                      fontSize: '11px',
                      color: 'var(--color-text-muted, #94A3B8)',
                    }}
                  >
                    {timeAgo(notif.createdAt, isVi)}
                  </span>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Popover Footer */}
      <div
        style={{
          padding: '10px 18px',
          borderTop: '1px solid var(--color-border, #E2E8F0)',
          backgroundColor: 'var(--color-surface, #FFFFFF)',
          textAlign: 'center',
        }}
      >
        <Link
          href={isCustomer ? '/customer/notifications' : '/notifications'}
          onClick={onClose}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '12.5px',
            fontWeight: 600,
            color: 'var(--color-primary, #4F46E5)',
            textDecoration: 'none',
            padding: '4px 8px',
            borderRadius: '6px',
            transition: 'background-color 150ms ease',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--color-surface-raised, #F1F5F9)' }}
          onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
        >
          <span>{isVi ? 'Xem tất cả thông báo' : 'View all notifications'}</span>
          <ArrowRight size={13} weight="bold" />
        </Link>
      </div>
    </div>
  )
}
