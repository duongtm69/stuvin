'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  Bell,
  CheckCircle,
  Envelope,
  AppWindow,
  ArrowsClockwise,
  Calendar,
  CurrencyCircleDollar,
  Users,
  Target,
  Clock,
  ArrowSquareOut,
  Checks,
  Sparkle,
} from '@phosphor-icons/react'
import { PageHeader, FilterBar } from '@/components/ui/shared'
import { Button } from '@/components/ui/button'
import { apiClient } from '@stuvin/api-client'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'

interface NotificationItem {
  id: string
  type: string
  title: string
  body: string
  createdAt: string
  readAt?: string | null
}

const NOTIFICATION_TYPES_INFO: Record<
  string,
  { vi: { title: string; description: string }; en: { title: string; description: string } }
> = {
  PAYMENT_RECEIVED: {
    vi: { title: 'Xác nhận thanh toán học phí', description: 'Thông báo khi học viên thanh toán thành công qua VietQR, chuyển khoản hoặc tiền mặt.' },
    en: { title: 'Payment Received', description: 'Notification when student tuition payment is verified.' },
  },
  ENROLLMENT_ACTIVATED: {
    vi: { title: 'Đăng ký học viên mới', description: 'Thông báo khi học viên đăng ký hoặc được xếp lớp thành công.' },
    en: { title: 'Enrollment Confirmed', description: 'Notification when student enrollment is activated.' },
  },
  CLASS_SCHEDULED: {
    vi: { title: 'Lịch học & Ca tập mới', description: 'Thông báo khi ca học mới được mở hoặc công bố trên ứng dụng.' },
    en: { title: 'New Class Scheduled', description: 'Notification when a new class session is scheduled.' },
  },
  LEAD_ASSIGNED: {
    vi: { title: 'Khách tiềm năng mới (CRM)', description: 'Thông báo khi có khách đăng ký tư vấn qua biểu mẫu hoặc quảng cáo.' },
    en: { title: 'New Lead Inquiry', description: 'Notification when a new lead enters the marketing pipeline.' },
  },
  WAITLIST_ALERT: {
    vi: { title: 'Cảnh báo Danh sách chờ', description: 'Thông báo khi lớp học đạt sức chứa tối đa và có người xếp hàng chờ.' },
    en: { title: 'Waitlist Capacity Alert', description: 'Notification when class reaches max capacity with waitlisted students.' },
  },
  PAYROLL_PERIOD_LOCKED: {
    vi: { title: 'Chốt bảng lương định kỳ', description: 'Thông báo khi bảng lương giáo viên và nhân viên được chốt khóa sổ.' },
    en: { title: 'Payroll Period Finalized', description: 'Notification when periodic staff payroll is locked.' },
  },
}

function getIconForType(type: string) {
  switch (type) {
    case 'PAYMENT_RECEIVED':
      return <CurrencyCircleDollar size={20} color="#059669" weight="fill" />
    case 'ENROLLMENT_ACTIVATED':
      return <Users size={20} color="#2563EB" weight="fill" />
    case 'CLASS_SCHEDULED':
      return <Calendar size={20} color="#6366F1" weight="fill" />
    case 'LEAD_ASSIGNED':
      return <Target size={20} color="#7C3AED" weight="fill" />
    case 'WAITLIST_ALERT':
      return <Clock size={20} color="#D97706" weight="fill" />
    case 'PAYROLL_PERIOD_LOCKED':
      return <CheckCircle size={20} color="#059669" weight="fill" />
    case 'AUTOMATION_NO_ATTENDANCE':
      return <Sparkle size={20} color="#DB2777" weight="fill" />
    default:
      return <Bell size={20} color="var(--color-primary)" weight="fill" />
  }
}

function getNotificationLink(type: string): { href: string; labelVi: string; labelEn: string } | null {
  switch (type) {
    case 'PAYMENT_RECEIVED':
      return { href: '/finance', labelVi: 'Xem tài chính & hóa đơn', labelEn: 'View Finance & Invoices' }
    case 'ENROLLMENT_ACTIVATED':
      return { href: '/classes', labelVi: 'Xem danh sách lớp học', labelEn: 'View Classes' }
    case 'CLASS_SCHEDULED':
      return { href: '/schedule', labelVi: 'Xem thời khóa biểu', labelEn: 'View Schedule' }
    case 'LEAD_ASSIGNED':
      return { href: '/marketing/leads', labelVi: 'Xem khách tiềm năng (CRM)', labelEn: 'View Lead Board' }
    case 'WAITLIST_ALERT':
      return { href: '/schedule', labelVi: 'Xem chi tiết ca học', labelEn: 'View Class Session' }
    case 'PAYROLL_PERIOD_LOCKED':
      return { href: '/payroll', labelVi: 'Xem bảng lương', labelEn: 'View Payroll' }
    case 'AUTOMATION_NO_ATTENDANCE':
      return { href: '/customers', labelVi: 'Xem hồ sơ khách hàng', labelEn: 'View Customers' }
    default:
      return null
  }
}

function timeAgo(dateString: string, isEn: boolean) {
  const date = new Date(dateString)
  const now = new Date()
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000)

  if (diffInSeconds < 60) return isEn ? 'Just now' : 'Vừa xong'
  if (diffInSeconds < 3600) {
    const mins = Math.floor(diffInSeconds / 60)
    return isEn ? `${mins}m ago` : `${mins} phút trước`
  }
  if (diffInSeconds < 86400) {
    const hours = Math.floor(diffInSeconds / 3600)
    return isEn ? `${hours}h ago` : `${hours} giờ trước`
  }
  const days = Math.floor(diffInSeconds / 86400)
  return isEn ? `${days}d ago` : `${days} ngày trước`
}

function InAppFeed() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [unreadOnly, setUnreadOnly] = useState(false)
  const queryClient = useQueryClient()

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['notifications', { unreadOnly }],
    queryFn: () => apiClient.notifications.list(unreadOnly ? { unreadOnly: true } : undefined),
  })

  const markRead = useMutation({
    mutationFn: (id: string) => apiClient.notifications.markRead(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })

  const markAllRead = useMutation({
    mutationFn: () => apiClient.notifications.markAllRead(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      refetch()
    },
  })

  const notifications = (data?.data ?? []) as NotificationItem[]
  const unreadCount = notifications.filter((n) => !n.readAt).length

  return (
    <div>
      <FilterBar>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
          <div style={{ display: 'flex', gap: '8px' }}>
            <Button
              variant={!unreadOnly ? 'primary' : 'outlined'}
              size="sm"
              onClick={() => setUnreadOnly(false)}
            >
              {isEn ? 'All' : 'Tất cả'}
            </Button>
            <Button
              variant={unreadOnly ? 'primary' : 'outlined'}
              size="sm"
              onClick={() => setUnreadOnly(true)}
              style={{ position: 'relative' }}
            >
              <span>{isEn ? 'Unread' : 'Chưa đọc'}</span>
              {unreadCount > 0 && (
                <span
                  style={{
                    marginLeft: '6px',
                    padding: '1px 6px',
                    borderRadius: '10px',
                    fontSize: '11px',
                    fontWeight: 700,
                    backgroundColor: unreadOnly ? '#ffffff' : 'var(--color-primary)',
                    color: unreadOnly ? 'var(--color-primary)' : '#ffffff',
                  }}
                >
                  {unreadCount}
                </span>
              )}
            </Button>
          </div>

          <div>
            <Button
              variant="outlined"
              size="sm"
              disabled={markAllRead.isPending || unreadCount === 0}
              onClick={() => markAllRead.mutate()}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Checks size={16} weight="bold" />
              <span>
                {markAllRead.isPending
                  ? (isEn ? 'Marking...' : 'Đang xử lý...')
                  : (isEn ? 'Mark all as read' : 'Đánh dấu tất cả đã đọc')}
              </span>
            </Button>
          </div>
        </div>
      </FilterBar>

      <div style={{ marginTop: '16px' }}>
        {isLoading ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
            <ArrowsClockwise size={24} className="animate-spin" />
            <div style={{ marginTop: '8px', fontSize: '13px', fontFamily: 'var(--font-inter)' }}>
              {isEn ? 'Loading notifications...' : 'Đang tải thông báo...'}
            </div>
          </div>
        ) : isError ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--color-danger)' }}>
            {isEn ? 'Error loading notifications.' : 'Đã có lỗi xảy ra khi tải thông báo.'}
          </div>
        ) : notifications.length === 0 ? (
          <div
            style={{
              padding: '48px',
              textAlign: 'center',
              backgroundColor: 'var(--color-surface)',
              borderRadius: 'var(--radius-card)',
              border: '1px solid var(--color-border)',
            }}
          >
            <Bell size={48} color="var(--color-text-muted)" style={{ margin: '0 auto 16px' }} />
            <div style={{ fontFamily: 'var(--font-inter)', fontSize: '15px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              {isEn ? 'No notifications' : 'Không có thông báo nào'}
            </div>
            <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
              {isEn ? 'You are all caught up.' : 'Bạn đã xem hết tất cả thông báo hiện có.'}
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {notifications.map((notification) => {
              const isUnread = !notification.readAt
              const navLink = getNotificationLink(notification.type)

              return (
                <div
                  key={notification.id}
                  style={{
                    backgroundColor: isUnread ? 'var(--color-primary-light, #F8FAFC)' : 'var(--color-surface)',
                    border: isUnread ? '1px solid #C7D2FE' : '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-card)',
                    padding: '16px 20px',
                    display: 'flex',
                    gap: '16px',
                    alignItems: 'flex-start',
                    boxShadow: 'var(--shadow-card)',
                    position: 'relative',
                    transition: 'all 150ms ease',
                  }}
                >
                  <div
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '12px',
                      backgroundColor: isUnread ? '#EEF2FF' : 'var(--color-surface-muted)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {getIconForType(notification.type)}
                  </div>

                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '4px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontFamily: 'var(--font-inter)', fontSize: '14.5px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                          {notification.title}
                        </span>
                        {isUnread && (
                          <span
                            style={{
                              width: '8px',
                              height: '8px',
                              borderRadius: '50%',
                              backgroundColor: 'var(--color-primary)',
                              display: 'inline-block',
                            }}
                          />
                        )}
                      </div>
                      <span style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
                        {timeAgo(notification.createdAt, isEn)}
                      </span>
                    </div>

                    <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.5, marginTop: '2px' }}>
                      {notification.body}
                    </div>

                    {navLink && (
                      <div style={{ marginTop: '10px' }}>
                        <Link
                          href={navLink.href}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '12.5px',
                            fontWeight: 600,
                            color: 'var(--color-primary)',
                            textDecoration: 'none',
                          }}
                        >
                          <span>{isEn ? navLink.labelEn : navLink.labelVi}</span>
                          <ArrowSquareOut size={13} weight="bold" />
                        </Link>
                      </div>
                    )}
                  </div>

                  {isUnread && (
                    <div style={{ alignSelf: 'center', marginLeft: '8px' }}>
                      <Button
                        variant="outlined"
                        size="sm"
                        onClick={() => markRead.mutate(notification.id)}
                        disabled={markRead.isPending}
                      >
                        {isEn ? 'Mark as read' : 'Đã đọc'}
                      </Button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

function PreferencesTab() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const queryClient = useQueryClient()
  const [saveSuccess, setSaveSuccess] = useState(false)

  const { data, isLoading, isError } = useQuery({
    queryKey: ['notification-preferences'],
    queryFn: () => apiClient.notifications.preferences.get(),
  })

  const prefs = ((data as { data?: Record<string, { inApp: boolean; email: boolean }> })?.data ?? data) as
    | Record<string, { inApp: boolean; email: boolean }>
    | undefined

  const updatePrefs = useMutation({
    mutationFn: (newPrefs: Record<string, unknown>) => apiClient.notifications.preferences.update(newPrefs),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notification-preferences'] })
      setSaveSuccess(true)
      setTimeout(() => setSaveSuccess(false), 3000)
    },
  })

  if (isLoading) {
    return (
      <div style={{ padding: '32px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
        <ArrowsClockwise size={24} className="animate-spin" />
        <div style={{ marginTop: '8px', fontSize: '13px', fontFamily: 'var(--font-inter)' }}>
          {isEn ? 'Loading preferences...' : 'Đang tải cài đặt...'}
        </div>
      </div>
    )
  }

  if (isError) {
    return (
      <div style={{ padding: '32px', textAlign: 'center', color: 'var(--color-danger)' }}>
        {isEn ? 'Error loading notification preferences.' : 'Đã có lỗi xảy ra khi tải cài đặt thông báo.'}
      </div>
    )
  }

  const handleToggle = (type: string, channel: 'inApp' | 'email') => {
    const currentTypePrefs = prefs?.[type] || { inApp: true, email: true }
    const updated = {
      ...(prefs || {}),
      [type]: {
        ...currentTypePrefs,
        [channel]: !currentTypePrefs[channel],
      },
    }
    updatePrefs.mutate(updated)
  }

  return (
    <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '24px' }}>
        <div>
          <h3 style={{ fontFamily: 'var(--font-inter)', fontSize: '16px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '6px' }}>
            {isEn ? 'Notification Preferences' : 'Tùy chỉnh Thông báo Hệ thống'}
          </h3>
          <p style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', margin: 0 }}>
            {isEn
              ? 'Select which notification types you want to receive and choose your preferred delivery channels.'
              : 'Lựa chọn các loại thông báo bạn muốn nhận và kênh truyền tải ưu tiên (Trong ứng dụng hoặc qua Email).'}
          </p>
        </div>
        {saveSuccess && (
          <span style={{ fontSize: '12px', fontWeight: 600, color: '#059669', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <CheckCircle size={16} weight="fill" />
            {isEn ? 'Settings saved' : 'Đã lưu cấu hình'}
          </span>
        )}
      </div>

      <div style={{ display: 'grid', gap: '16px' }}>
        {Object.entries(NOTIFICATION_TYPES_INFO).map(([type, infoObj]) => {
          const info = isEn ? infoObj.en : infoObj.vi
          const typePrefs = (prefs?.[type] as Record<string, boolean>) || { inApp: true, email: true }

          return (
            <div
              key={type}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 16px',
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-surface-raised, #FAFAFA)',
              }}
            >
              <div style={{ maxWidth: '65%' }}>
                <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13.5px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                  {info.title}
                </div>
                <div style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                  {info.description}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => handleToggle(type, 'inApp')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    borderRadius: '6px',
                    border: `1px solid ${typePrefs.inApp ? 'var(--color-primary)' : 'var(--color-border)'}`,
                    backgroundColor: typePrefs.inApp ? 'var(--color-primary)' : 'transparent',
                    cursor: 'pointer',
                    transition: 'all 150ms ease',
                    color: typePrefs.inApp ? '#ffffff' : 'var(--color-text-secondary)',
                    fontFamily: 'var(--font-inter)',
                    fontSize: '12px',
                    fontWeight: 600,
                  }}
                >
                  <AppWindow size={15} />
                  <span>{isEn ? 'In-App' : 'Hệ thống'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggle(type, 'email')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    borderRadius: '6px',
                    border: `1px solid ${typePrefs.email ? 'var(--color-primary)' : 'var(--color-border)'}`,
                    backgroundColor: typePrefs.email ? 'var(--color-primary)' : 'transparent',
                    cursor: 'pointer',
                    transition: 'all 150ms ease',
                    color: typePrefs.email ? '#ffffff' : 'var(--color-text-secondary)',
                    fontFamily: 'var(--font-inter)',
                    fontSize: '12px',
                    fontWeight: 600,
                  }}
                >
                  <Envelope size={15} />
                  <span>Email</span>
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function NotificationsPage() {
  const locale = useLocale()
  const isEn = locale === 'en'
  const [activeTab, setActiveTab] = useState<'feed' | 'preferences'>('feed')

  return (
    <div className="font-inter">
      <PageHeader
        title={isEn ? 'Notifications' : 'Trung tâm Thông báo'}
        subtitle={isEn ? 'Manage and track system notifications and updates' : 'Quản lý, theo dõi các thông báo vận hành và thiết lập kênh nhận tin'}
      />

      <div style={{ display: 'flex', gap: '32px', marginBottom: '24px', borderBottom: '1px solid var(--color-border)' }}>
        <button
          type="button"
          onClick={() => setActiveTab('feed')}
          style={{
            padding: '12px 0',
            backgroundColor: 'transparent',
            borderTop: 'none',
            borderLeft: 'none',
            borderRight: 'none',
            borderBottom: `2px solid ${activeTab === 'feed' ? 'var(--color-primary)' : 'transparent'}`,
            color: activeTab === 'feed' ? 'var(--color-primary)' : 'var(--color-text-secondary)',
            fontFamily: 'var(--font-inter)',
            fontSize: '14px',
            fontWeight: activeTab === 'feed' ? 600 : 500,
            cursor: 'pointer',
            transition: 'all 150ms ease',
          }}
        >
          {isEn ? 'My Notifications' : 'Thông báo của tôi'}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('preferences')}
          style={{
            padding: '12px 0',
            backgroundColor: 'transparent',
            borderTop: 'none',
            borderLeft: 'none',
            borderRight: 'none',
            borderBottom: `2px solid ${activeTab === 'preferences' ? 'var(--color-primary)' : 'transparent'}`,
            color: activeTab === 'preferences' ? 'var(--color-primary)' : 'var(--color-text-secondary)',
            fontFamily: 'var(--font-inter)',
            fontSize: '14px',
            fontWeight: activeTab === 'preferences' ? 600 : 500,
            cursor: 'pointer',
            transition: 'all 150ms ease',
          }}
        >
          {isEn ? 'Notification Settings' : 'Cài đặt thông báo'}
        </button>
      </div>

      <div>
        {activeTab === 'feed' ? <InAppFeed /> : <PreferencesTab />}
      </div>
    </div>
  )
}
