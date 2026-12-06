'use client'

import React, { useState, useEffect, useRef, useMemo } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import {
  Newspaper,
  CalendarCheck,
  Clock,
  VideoCamera,
  GraduationCap,
  IdentificationCard,
  User,
  Gift,
  CaretDown,
  SignOut,
  CaretLeft,
  CaretRight,
  Sun,
  Moon,
  Desktop,
  Check,
  Bell,
  ArrowsLeftRight,
  ArrowUpRight,
  ChatCircleDots,
} from '@phosphor-icons/react'
import { authClient } from '@/lib/auth-client'
import { NotificationsPopover } from '@/components/layout/notifications-popover'
import { StuvinQueryProvider } from '@/lib/query-client'
import { useTheme } from '@/components/theme-provider'
import { useTranslations, useLocale } from 'next-intl'
import { switchLocale } from '@/lib/locale-client'
import { useQuery } from '@tanstack/react-query'
import { groupStudioWorkspaces } from '@/lib/workspace-utils'
import { getBrandActionStyles } from '@/lib/brand-action-colors'

interface CustomerLayoutProps {
  children: React.ReactNode
}

function formatDisplayName(name: string | null | undefined, fallback: string): string {
  if (!name) return fallback
  // Remove parenthetical tags like "(Thẻ 10 Buổi)" or "(Owner)" and trim
  const cleaned = name.replace(/\s*\([^)]*\)/g, '').trim()
  return cleaned || fallback
}

export default function CustomerLayout({ children }: CustomerLayoutProps) {
  return (
    <StuvinQueryProvider>
      <React.Suspense fallback={null}>
        <CustomerShellInner>{children}</CustomerShellInner>
      </React.Suspense>
    </StuvinQueryProvider>
  )
}

function CustomerShellInner({ children }: CustomerLayoutProps) {
  const pathname = usePathname()
  const router = useRouter()
  const locale = useLocale()
  const isVi = locale !== 'en'
  const t = useTranslations('customerNav')
  const { theme, toggleTheme } = useTheme()

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [userDropdownOpen, setUserDropdownOpen] = useState(false)
  const [langSubmenuOpen, setLangSubmenuOpen] = useState(false)
  const [dashboardSubmenuOpen, setDashboardSubmenuOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [mounted, setMounted] = useState(false)

  const asideRef = useRef<HTMLElement>(null)
  const appointmentsItemRef = useRef<HTMLAnchorElement | null>(null)
  const [collapseButtonTop, setCollapseButtonTop] = useState<number>(145)

  const userRef = useRef<HTMLDivElement>(null)
  const notifRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setMounted(true)
  }, [])

  // Auto-collapse sidebar on smaller tablet screens
  useEffect(() => {
    const handleResize = () => {
      setSidebarCollapsed(window.innerWidth < 1024)
    }
    handleResize()
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  // Dynamically align collapse button vertically centered with "My appointments"
  const updateCollapseBtnPosition = () => {
    if (appointmentsItemRef.current && asideRef.current) {
      const itemRect = appointmentsItemRef.current.getBoundingClientRect()
      const asideRect = asideRef.current.getBoundingClientRect()
      const top = itemRect.top - asideRect.top + itemRect.height / 2
      if (top > 0) {
        setCollapseButtonTop(top)
      }
    }
  }

  // ── Referral Submenu Flyout (STUVIN Parity) ──
  const searchParams = useSearchParams()
  const tabParam = searchParams?.get('tab')
  const isReferralRoute = pathname.startsWith('/customer/referral')
  const isStuvinTabActive = isReferralRoute && (tabParam === 'stuvin' || tabParam === 'business')
  const isHostTabActive = isReferralRoute && !isStuvinTabActive

  const referralItemRef = useRef<HTMLAnchorElement | null>(null)
  const referralFlyoutRef = useRef<HTMLDivElement | null>(null)
  const [referralFlyoutTop, setReferralFlyoutTop] = useState<number>(350)
  const [referralFlyoutOpen, setReferralFlyoutOpen] = useState(false)
  const flyoutCloseTimerRef = useRef<NodeJS.Timeout | null>(null)

  const updateReferralFlyoutPos = () => {
    if (referralItemRef.current) {
      const rect = referralItemRef.current.getBoundingClientRect()
      const top = rect.top
      const viewportHeight = window.innerHeight
      const maxTop = Math.max(8, viewportHeight - 160)
      setReferralFlyoutTop(Math.max(8, Math.min(top, maxTop)))
    }
  }

  useEffect(() => {
    if (isReferralRoute) {
      setReferralFlyoutOpen(true)
      updateReferralFlyoutPos()
    }
  }, [isReferralRoute, tabParam])

  useEffect(() => {
    if (referralFlyoutOpen) {
      updateReferralFlyoutPos()
    }
  }, [sidebarCollapsed, referralFlyoutOpen])

  const handleReferralMouseEnter = () => {
    if (flyoutCloseTimerRef.current) {
      clearTimeout(flyoutCloseTimerRef.current)
      flyoutCloseTimerRef.current = null
    }
    updateReferralFlyoutPos()
    setReferralFlyoutOpen(true)
  }

  const handleReferralMouseLeave = () => {
    flyoutCloseTimerRef.current = setTimeout(() => {
      setReferralFlyoutOpen(false)
    }, 250)
  }

  const handleReferralClick = () => {
    if (isReferralRoute) {
      setReferralFlyoutOpen((prev) => !prev)
    } else {
      setReferralFlyoutOpen(true)
    }
  }

  useEffect(() => {
    updateCollapseBtnPosition()
    const t1 = setTimeout(updateCollapseBtnPosition, 50)
    const t2 = setTimeout(updateCollapseBtnPosition, 250)

    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateCollapseBtnPosition)
      if (asideRef.current) observer.observe(asideRef.current)
      if (appointmentsItemRef.current) observer.observe(appointmentsItemRef.current)
    }
    window.addEventListener('resize', updateCollapseBtnPosition)

    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
      if (observer) observer.disconnect()
      window.removeEventListener('resize', updateCollapseBtnPosition)
    }
  }, [sidebarCollapsed])

  // Click outside listener for dropdowns
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (userRef.current && !userRef.current.contains(e.target as Node)) {
        setUserDropdownOpen(false)
        setLangSubmenuOpen(false)
        setDashboardSubmenuOpen(false)
      }
      if (
        referralFlyoutRef.current &&
        !referralFlyoutRef.current.contains(e.target as Node) &&
        referralItemRef.current &&
        !referralItemRef.current.contains(e.target as Node)
      ) {
        setReferralFlyoutOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Fetch real user session
  const { data: sessionData } = authClient.useSession()
  const user = sessionData?.user

  const fallbackMemberName = isVi ? 'Hội viên' : 'Member'
  const userName = user?.name ?? fallbackMemberName
  const userDisplayName = formatDisplayName(userName, fallbackMemberName)

  // Live Unread Notifications (Query /api/notifications for customer context)
  const { data: notificationsData } = useQuery({
    queryKey: ['notifications'],
    queryFn: async () => {
      const res = await fetch('/api/notifications')
      if (!res.ok) return { success: false, unreadCount: 0, notifications: [] }
      return res.json()
    },
    refetchInterval: 15000,
  })
  const liveUnreadCount = notificationsData?.unreadCount ?? (notificationsData?.notifications?.filter((n: { read?: boolean; readAt?: string | null }) => !n.read && !n.readAt)?.length ?? 0)

  // Live Customer Inbox Unread Count
  const { data: inboxUnreadData } = useQuery({
    queryKey: ['customer-inbox-unread-count'],
    queryFn: async () => {
      const res = await fetch('/api/customer/inbox/unread-count')
      if (!res.ok) return { success: false, unreadCount: 0 }
      return res.json()
    },
    refetchInterval: 15000,
  })
  const liveInboxUnreadCount = inboxUnreadData?.unreadCount ?? 0

  // Fetch user workspaces to see if user has Host / Studio dashboards
  const { data: workspacesData } = useQuery({
    queryKey: ['user-workspaces'],
    queryFn: async () => {
      const res = await fetch('/api/auth/workspaces')
      if (!res.ok) return null
      return res.json()
    },
    staleTime: 60000,
  })

  // Live Portal Branding (White-Label removal check)
  const { data: brandingData } = useQuery({
    queryKey: ['portal-branding'],
    queryFn: async () => {
      const res = await fetch('/api/portal/branding')
      if (!res.ok) throw new Error('Unable to load portal branding')
      return res.json()
    },
    staleTime: 60000,
  })

  const hostWorkspaces = useMemo(() => groupStudioWorkspaces(workspacesData?.workspaces ?? []), [workspacesData?.workspaces])
  const sessionToken = workspacesData?.sessionToken || ''
  const hasOtherDashboards = hostWorkspaces.length > 0

  const handleSwitchToStudio = (studioSlug: string) => {
    setUserDropdownOpen(false)
    const protocol = window.location.protocol
    const port = window.location.port ? `:${window.location.port}` : ''
    const isLocalhost = window.location.hostname.endsWith('localhost') || window.location.hostname === 'localhost'
    const targetHost = isLocalhost
      ? `${studioSlug}.localhost${port}`
      : `${studioSlug}.${process.env.NEXT_PUBLIC_APP_DOMAIN ?? 'stuvin.com'}`

    if (isLocalhost && sessionToken) {
      window.location.href = `${protocol}//${targetHost}/api/auth/session-handoff?token=${encodeURIComponent(sessionToken)}&redirect=${encodeURIComponent('/dashboard')}`
    } else {
      window.location.href = `${protocol}//${targetHost}/dashboard`
    }
  }

  const setLocaleCookie = (newLocale: 'vi' | 'en') => {
    setLangSubmenuOpen(false)
    setUserDropdownOpen(false)
    switchLocale(newLocale)
  }

  const handleSignOut = async () => {
    setUserDropdownOpen(false)
    await authClient.signOut()
    router.push('/login')
  }

  const navItems = [
    {
      id: 'feed',
      label: t('feed'),
      href: '/customer/feed',
      icon: <Newspaper size={18} />,
      isActive: pathname === '/customer/feed' || pathname === '/customer/dashboard' || pathname === '/customer',
    },
    {
      id: 'inbox',
      label: t('inbox'),
      href: '/customer/inbox',
      icon: <ChatCircleDots size={18} />,
      isActive: pathname.startsWith('/customer/inbox'),
      badge: liveInboxUnreadCount > 0 ? liveInboxUnreadCount : undefined,
    },
    {
      id: 'classes',
      label: t('classes'),
      href: '/customer/classes',
      icon: <CalendarCheck size={18} />,
      isActive: pathname.startsWith('/customer/classes'),
    },
    {
      id: 'appointments',
      label: t('appointments'),
      href: '/customer/appointments',
      icon: <Clock size={18} />,
      isActive: pathname.startsWith('/customer/appointments'),
    },
    {
      id: 'videos',
      label: t('videos'),
      href: '/customer/videos',
      icon: <VideoCamera size={18} />,
      isActive: pathname.startsWith('/customer/videos'),
    },
    {
      id: 'courses',
      label: t('courses'),
      href: '/customer/courses',
      icon: <GraduationCap size={18} />,
      isActive: pathname.startsWith('/customer/courses'),
    },
    {
      id: 'memberships',
      label: t('memberships'),
      href: '/customer/memberships',
      icon: <IdentificationCard size={18} />,
      isActive: pathname.startsWith('/customer/memberships'),
    },
    {
      id: 'account',
      label: t('account'),
      href: '/customer/profile',
      icon: <User size={18} />,
      isActive: pathname.startsWith('/customer/profile'),
    },
    {
      id: 'referral',
      label: t('referral'),
      href: '/customer/referral',
      icon: <Gift size={18} />,
      isActive: pathname.startsWith('/customer/referral'),
    },
  ]

  const mobileNavItems = [
    {
      id: 'feed',
      label: isVi ? 'Khám phá' : 'Feed',
      href: '/customer/feed',
      icon: <Newspaper size={20} />,
      isActive: pathname === '/customer/feed' || pathname === '/customer/dashboard' || pathname === '/customer',
    },
    {
      id: 'classes',
      label: isVi ? 'Lịch tập' : 'Classes',
      href: '/customer/classes',
      icon: <CalendarCheck size={20} />,
      isActive: pathname.startsWith('/customer/classes') || pathname.startsWith('/customer/appointments'),
    },
    {
      id: 'courses',
      label: isVi ? 'Khóa học' : 'Courses',
      href: '/customer/courses',
      icon: <GraduationCap size={20} />,
      isActive: pathname.startsWith('/customer/courses') || pathname.startsWith('/customer/videos') || pathname.startsWith('/portal/on-demand'),
    },
    {
      id: 'inbox',
      label: isVi ? 'Tin nhắn' : 'Inbox',
      href: '/customer/inbox',
      icon: <ChatCircleDots size={20} />,
      isActive: pathname.startsWith('/customer/inbox'),
      badge: liveInboxUnreadCount > 0 ? liveInboxUnreadCount : undefined,
    },
    {
      id: 'account',
      label: isVi ? 'Cá nhân' : 'Account',
      href: '/customer/profile',
      icon: <User size={20} />,
      isActive: pathname.startsWith('/customer/profile') || pathname.startsWith('/customer/memberships') || pathname.startsWith('/customer/payments') || pathname.startsWith('/customer/referral'),
    },
  ]

  return (
    <div
      suppressHydrationWarning
      className="flex min-h-screen md:h-screen md:overflow-hidden flex-col bg-[var(--bg-app)] text-[var(--text-primary)] font-inter antialiased"
      style={getBrandActionStyles(brandingData?.primaryColor)}
    >
      <div suppressHydrationWarning className="flex flex-1 min-w-0 md:h-full md:overflow-hidden relative">
        {/* ── LEFT SIDEBAR (STUDIO DASHBOARD PARITY) ── */}
        <aside
          ref={asideRef}
          suppressHydrationWarning
          data-collapsed={sidebarCollapsed}
          className="hidden md:flex flex-col"
          style={{
            width: sidebarCollapsed ? '64px' : '240px',
            height: '100%',
            maxHeight: '100vh',
            position: 'sticky',
            top: 0,
            backgroundColor: 'var(--bg-surface)',
            borderRight: '1px solid var(--border-default)',
            flexShrink: 0,
            overflow: 'visible',
            transition: 'width 200ms cubic-bezier(0.4, 0, 0.2, 1)',
            zIndex: 40,
          }}
        >
          {/* Collapse / Expand Button mounted on border, vertically centered on My appointments */}
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? (isVi ? 'Mở rộng thanh điều hướng' : 'Expand sidebar') : (isVi ? 'Thu gọn thanh điều hướng' : 'Collapse sidebar')}
            title={sidebarCollapsed ? (isVi ? 'Mở rộng thanh điều hướng' : 'Expand sidebar') : (isVi ? 'Thu gọn thanh điều hướng' : 'Collapse sidebar')}
            style={{
              position: 'absolute',
              top: `${collapseButtonTop}px`,
              right: '-12px',
              transform: 'translateY(-50%)',
              width: '24px',
              height: '24px',
              borderRadius: '50%',
              backgroundColor: 'var(--color-surface, var(--bg-surface))',
              border: '1px solid var(--color-border, var(--border-strong))',
              boxShadow: '0 2px 6px rgba(0, 0, 0, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              zIndex: 60,
              color: 'var(--color-text-secondary, var(--text-secondary))',
              transition: 'top 150ms ease, transform 150ms ease, background-color 150ms ease, border-color 150ms ease, color 150ms ease',
              padding: 0,
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-50%) scale(1.12)'
              e.currentTarget.style.backgroundColor = 'var(--brand-surface)'
              e.currentTarget.style.color = 'var(--brand-primary)'
              e.currentTarget.style.borderColor = 'var(--brand-primary)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(-50%) scale(1)'
              e.currentTarget.style.backgroundColor = 'var(--color-surface, var(--bg-surface))'
              e.currentTarget.style.color = 'var(--color-text-secondary, var(--text-secondary))'
              e.currentTarget.style.borderColor = 'var(--color-border, var(--border-strong))'
            }}
          >
            {sidebarCollapsed ? <CaretRight size={13} weight="bold" /> : <CaretLeft size={13} weight="bold" />}
          </button>

          {/* Top Branding Header: STUVIN Logo (Enlarged, No MEMBER badge) */}
          <Link
            href="/customer/feed"
            style={{
              height: '60px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: sidebarCollapsed ? 'center' : 'flex-start',
              padding: sidebarCollapsed ? '0' : '0 16px',
              borderBottom: '1px solid var(--border-default)',
              gap: '12px',
              flexShrink: 0,
              textDecoration: 'none',
            }}
          >
            <div
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border-default)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                boxShadow: '0 2px 5px rgba(0, 0, 0, 0.08)',
                padding: '4px',
                overflow: 'hidden',
              }}
            >
              <Image
                src="/logo-icon.png"
                alt="STUVIN"
                width={38}
                height={38}
                loading="eager"
                unoptimized
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            </div>

            {!sidebarCollapsed && (
              <span
                style={{
                  fontSize: '20px',
                  fontWeight: 800,
                  fontFamily: 'var(--font-manrope)',
                  color: 'var(--text-primary)',
                  letterSpacing: '-0.02em',
                  lineHeight: 1,
                }}
              >
                STUVIN
              </span>
            )}
          </Link>

          {/* Navigation items */}
          <nav
            style={{
              flex: 1,
              padding: sidebarCollapsed ? '12px 6px' : '12px 10px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
            }}
          >
            {navItems.map((item) => {
              const active = item.isActive
              const isAppointments = item.id === 'appointments'
              const isReferral = item.id === 'referral'
              const isReferralActiveOrHover = isReferral && (active || referralFlyoutOpen)
              return (
                <Link
                  key={item.id}
                  ref={isAppointments ? appointmentsItemRef : isReferral ? referralItemRef : undefined}
                  href={item.href}
                  onClick={() => {
                    if (isReferral) handleReferralClick()
                  }}
                  title={sidebarCollapsed ? item.label : undefined}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: sidebarCollapsed ? 'center' : 'flex-start',
                    gap: '10px',
                    padding: sidebarCollapsed ? '8px 0' : '8px 12px',
                    borderRadius: '8px',
                    color: active || isReferralActiveOrHover ? 'var(--brand-text)' : 'var(--text-secondary)',
                    backgroundColor: active || isReferralActiveOrHover ? 'var(--brand-surface)' : 'transparent',
                    border: isReferral && (active || referralFlyoutOpen) ? '1px solid #C7D2FE' : '1px solid transparent',
                    fontSize: '13.5px',
                    fontFamily: 'var(--font-inter)',
                    fontWeight: active || isReferralActiveOrHover ? 600 : 500,
                    textDecoration: 'none',
                    transition: 'all 150ms ease',
                    position: 'relative',
                  }}
                  onMouseEnter={(e) => {
                    if (isReferral) handleReferralMouseEnter()
                    if (!active && !isReferralActiveOrHover) {
                      e.currentTarget.style.backgroundColor = 'var(--bg-surface-muted)'
                      e.currentTarget.style.color = 'var(--text-primary)'
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (isReferral) handleReferralMouseLeave()
                    if (!active && !isReferralActiveOrHover) {
                      e.currentTarget.style.backgroundColor = 'transparent'
                      e.currentTarget.style.color = 'var(--text-secondary)'
                    }
                  }}
                >
                  <span style={{ flexShrink: 0, display: 'flex', alignItems: 'center' }}>
                    {React.cloneElement(item.icon as React.ReactElement<{ weight?: string; size?: number }>, {
                      weight: active || isReferralActiveOrHover ? 'bold' : 'regular',
                      size: 18,
                    })}
                  </span>
                  {!sidebarCollapsed && (
                    <span
                      style={{
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {item.label}
                    </span>
                  )}
                  {!sidebarCollapsed && 'badge' in item && typeof item.badge === 'number' && item.badge > 0 && (
                    <span
                      style={{
                        marginLeft: 'auto',
                        backgroundColor: '#2563EB',
                        color: '#FFFFFF',
                        fontSize: '11px',
                        fontWeight: 700,
                        padding: '1px 6px',
                        borderRadius: '9999px',
                        lineHeight: 1.2,
                      }}
                    >
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                  {sidebarCollapsed && 'badge' in item && typeof item.badge === 'number' && item.badge > 0 && (
                    <span
                      style={{
                        position: 'absolute',
                        top: '6px',
                        right: '12px',
                        width: '8px',
                        height: '8px',
                        borderRadius: '50%',
                        backgroundColor: '#2563EB',
                        boxShadow: '0 0 0 2px var(--bg-surface)',
                      }}
                    />
                  )}
                </Link>
              )
            })}
          </nav>

          {/* Bottom Sidebar Footer */}
          {!sidebarCollapsed && (
            <div
              style={{
                padding: '10px 16px',
                borderTop: '1px solid var(--border-default)',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '11px',
                color: 'var(--text-muted)',
              }}
            >
              <Clock size={13} weight="regular" />
              <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>
                {isVi ? 'Hồ Chí Minh' : 'Ho Chi Minh'}
              </span>
              <span>(GMT+7)</span>
            </div>
          )}
        </aside>

        {/* ── REFER & EARN FLYOUT SUBMENU (STUVIN IMAGE 2 PARITY) ── */}
        {referralFlyoutOpen && (
          <div
            ref={referralFlyoutRef}
            onMouseEnter={handleReferralMouseEnter}
            onMouseLeave={handleReferralMouseLeave}
            style={{
              position: 'fixed',
              left: sidebarCollapsed ? '68px' : '244px',
              top: `${referralFlyoutTop}px`,
              width: '210px',
              backgroundColor: 'var(--bg-surface, #FFFFFF)',
              border: '1px solid var(--border-default, #E2E8F0)',
              borderRadius: '12px',
              boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.05)',
              padding: '8px 6px',
              fontFamily: 'var(--font-inter)',
              zIndex: 9999,
              animation: 'flyoutIn 120ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <style>{`
              @keyframes flyoutIn {
                from { opacity: 0; transform: translateX(-4px); }
                to { opacity: 1; transform: translateX(0); }
              }
            `}</style>

            {/* Section Header */}
            <div
              style={{
                padding: '4px 10px 8px',
                borderBottom: '1px solid var(--border-default, #F1F5F9)',
                marginBottom: '6px',
                fontSize: '11px',
                fontWeight: 700,
                color: 'var(--text-muted, #94A3B8)',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
              }}
            >
              {t('referralSection')}
            </div>

            {/* Submenu Item 1: Recommend a host */}
            <Link
              href="/customer/referral"
              style={{
                display: 'block',
                padding: '8px 12px',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: isHostTabActive ? 600 : 500,
                color: isHostTabActive ? 'var(--brand-primary, #4F46E5)' : 'var(--text-secondary, #475569)',
                backgroundColor: isHostTabActive ? 'var(--brand-surface, #EEF2FF)' : 'transparent',
                textDecoration: 'none',
                transition: 'all 150ms ease',
                marginBottom: '2px',
              }}
              onMouseEnter={(e) => {
                if (!isHostTabActive) {
                  e.currentTarget.style.backgroundColor = 'var(--bg-surface-muted, #F8FAFC)'
                  e.currentTarget.style.color = 'var(--text-primary, #0F172A)'
                }
              }}
              onMouseLeave={(e) => {
                if (!isHostTabActive) {
                  e.currentTarget.style.backgroundColor = 'transparent'
                  e.currentTarget.style.color = 'var(--text-secondary, #475569)'
                }
              }}
            >
              {t('recommendHost')}
            </Link>

            {/* Submenu Item 2: Recommend STUVIN */}
            <Link
              href="/customer/referral?tab=stuvin"
              style={{
                display: 'block',
                padding: '8px 12px',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: isStuvinTabActive ? 600 : 500,
                color: isStuvinTabActive ? 'var(--brand-primary, #4F46E5)' : 'var(--text-secondary, #475569)',
                backgroundColor: isStuvinTabActive ? 'var(--brand-surface, #EEF2FF)' : 'transparent',
                textDecoration: 'none',
                transition: 'all 150ms ease',
              }}
              onMouseEnter={(e) => {
                if (!isStuvinTabActive) {
                  e.currentTarget.style.backgroundColor = 'var(--bg-surface-muted, #F8FAFC)'
                  e.currentTarget.style.color = 'var(--text-primary, #0F172A)'
                }
              }}
              onMouseLeave={(e) => {
                if (!isStuvinTabActive) {
                  e.currentTarget.style.backgroundColor = 'transparent'
                  e.currentTarget.style.color = 'var(--text-secondary, #475569)'
                }
              }}
            >
              {t('recommendStuvin')}
            </Link>
          </div>
        )}

          {/* ── RIGHT MAIN SHELL ── */}
          <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative z-1">
            {/* ── TOPBAR (STUDIO DASHBOARD PARITY) ── */}
            <header
              suppressHydrationWarning
              style={{
                height: '60px',
                backgroundColor: 'var(--bg-surface)',
                borderBottom: '1px solid var(--border-default)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0 20px',
                gap: '16px',
                position: 'sticky',
                top: 0,
                zIndex: 30,
                flexShrink: 0,
              }}
            >
              {/* Mobile Brand / Studio Header */}
              <div className="flex md:hidden items-center gap-2.5">
                <Link href="/customer/feed" className="flex items-center gap-2 no-underline text-inherit">
                  <div className="w-8 h-8 rounded-lg bg-white border border-[var(--border-default)] flex items-center justify-center p-1 shadow-xs overflow-hidden shrink-0">
                    <Image src={brandingData?.logo || '/logo-icon.png'} alt={brandingData?.name || 'STUVIN'} width={32} height={32} loading="eager" unoptimized className="w-full h-full object-contain" />
                  </div>
                  <span className="font-manrope font-extrabold text-[var(--text-primary)] text-sm tracking-tight truncate max-w-[160px]">
                    {brandingData?.name || 'STUVIN'}
                  </span>
                </Link>
              </div>
              <div className="hidden md:block flex-1" />

              {/* Right Controls: Theme Mode, Notifications, User Account */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>

                {/* 1. Theme mode toggle (100% Studio dashboard parity) */}
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={isVi ? 'Chuyển giao diện sáng/tối' : 'Toggle theme'}
                  title={
                    mounted
                      ? isVi
                        ? `Chế độ: ${theme === 'dark' ? 'Tối' : theme === 'light' ? 'Sáng' : 'Hệ thống'}`
                        : `Mode: ${theme}`
                      : isVi
                        ? 'Chuyển giao diện sáng/tối'
                        : 'Toggle theme'
                  }
                  style={{
                    width: '32px',
                    height: '32px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                    transition: 'all 150ms ease',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-muted)' }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
                >
                  {!mounted ? (
                    <Desktop size={16} weight="bold" />
                  ) : theme === 'dark' ? (
                    <Sun size={16} weight="bold" style={{ color: '#F59E0B' }} />
                  ) : theme === 'system' ? (
                    <Desktop size={16} weight="bold" style={{ color: 'var(--brand-primary)' }} />
                  ) : (
                    <Moon size={16} weight="bold" />
                  )}
                </button>

                {/* 2. Notification Bell (100% Studio dashboard parity) */}
                <div ref={notifRef} style={{ position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => setNotificationsOpen((prev) => !prev)}
                    aria-label={
                      isVi
                        ? `Thông báo${liveUnreadCount > 0 ? ` (${liveUnreadCount})` : ''}`
                        : `Notification${liveUnreadCount > 0 ? ` (${liveUnreadCount})` : ''}`
                    }
                    style={{
                      position: 'relative',
                      width: '32px',
                      height: '32px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: notificationsOpen ? 'var(--bg-surface-muted)' : 'transparent',
                      cursor: 'pointer',
                      color: notificationsOpen ? 'var(--brand-primary)' : 'var(--text-secondary)',
                      transition: 'all 150ms ease',
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-muted)' }}
                    onMouseLeave={(e) => {
                      if (!notificationsOpen) e.currentTarget.style.backgroundColor = 'transparent'
                    }}
                  >
                    <Bell size={17} weight={notificationsOpen ? 'fill' : 'bold'} />
                    {liveUnreadCount > 0 && (
                      <span
                        style={{
                          position: 'absolute',
                          top: '3px',
                          right: '3px',
                          minWidth: '14px',
                          height: '14px',
                          padding: '0 3px',
                          borderRadius: '10px',
                          backgroundColor: '#EF4444',
                          color: 'white',
                          fontSize: '8.5px',
                          fontWeight: 700,
                          lineHeight: 1,
                          border: '1.5px solid var(--bg-surface)',
                        }}
                      >
                        {liveUnreadCount > 9 ? '9+' : liveUnreadCount}
                      </span>
                    )}
                  </button>

                  {/* Notifications Popover */}
                  <NotificationsPopover
                    open={notificationsOpen}
                    onClose={() => setNotificationsOpen(false)}
                  />
                </div>

                {/* 3. User Account Dropdown Menu (100% Studio dashboard & STUVIN parity) */}
                <div ref={userRef} style={{ position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '4px 8px',
                      borderRadius: '6px',
                      color: 'var(--text-primary)',
                      fontSize: '13px',
                      fontFamily: 'var(--font-inter)',
                      fontWeight: 500,
                      transition: 'background-color 150ms ease',
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-muted)' }}
                    onMouseLeave={(e) => {
                      if (!userDropdownOpen) e.currentTarget.style.backgroundColor = 'transparent'
                    }}
                  >
                    <div
                      style={{
                        width: '26px',
                        height: '26px',
                        borderRadius: '50%',
                        backgroundColor: 'var(--bg-surface-muted)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-primary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 600,
                        fontSize: '12px',
                      }}
                    >
                      <User size={15} weight="bold" />
                    </div>
                    <span className="hidden sm:inline" style={{ maxWidth: '120px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {userDisplayName}
                    </span>
                    <CaretDown size={12} weight="bold" color="var(--text-muted)" />
                  </button>

                  {/* Dropdown Card */}
                  {userDropdownOpen && (
                    <div
                      style={{
                        position: 'absolute',
                        top: 'calc(100% + 6px)',
                        right: 0,
                        minWidth: '220px',
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-default)',
                        borderRadius: '12px',
                        boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
                        zIndex: 50,
                        padding: '6px',
                        fontFamily: 'var(--font-inter)',
                      }}
                    >
                      {/* 1. My account */}
                      <Link
                        href="/customer/profile"
                        onClick={() => setUserDropdownOpen(false)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          padding: '9px 12px',
                          borderRadius: '6px',
                          color: 'var(--text-primary)',
                          fontSize: '13.5px',
                          fontWeight: 500,
                          textDecoration: 'none',
                          transition: 'background-color 150ms',
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-muted)' }}
                        onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
                      >
                        <span>{isVi ? 'Tài khoản của tôi' : 'My account'}</span>
                      </Link>

                      <div style={{ height: '1px', backgroundColor: 'var(--border-default)', margin: '4px 0' }} />

                      {/* 2. Notifications */}
                      <Link
                        href="/customer/notifications"
                        onClick={() => setUserDropdownOpen(false)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          width: '100%',
                          padding: '9px 12px',
                          borderRadius: '6px',
                          color: 'var(--text-primary)',
                          fontSize: '13.5px',
                          fontWeight: 500,
                          textDecoration: 'none',
                          transition: 'background-color 150ms',
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-muted)' }}
                        onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
                      >
                        <span>{isVi ? 'Thông báo' : 'Notifications'}</span>
                        {liveUnreadCount > 0 && (
                          <span
                            style={{
                              minWidth: '18px',
                              height: '18px',
                              padding: '0 5px',
                              borderRadius: '10px',
                              backgroundColor: '#EF4444',
                              color: 'white',
                              fontSize: '10px',
                              fontWeight: 700,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {liveUnreadCount > 9 ? '9+' : liveUnreadCount}
                          </span>
                        )}
                      </Link>

                      <div style={{ height: '1px', backgroundColor: 'var(--border-default)', margin: '4px 0' }} />

                      {/* 4. Chọn ngôn ngữ */}
                      <div>
                        <button
                          type="button"
                          onClick={() => setLangSubmenuOpen(!langSubmenuOpen)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            width: '100%',
                            padding: '9px 12px',
                            borderRadius: '6px',
                            border: 'none',
                            backgroundColor: langSubmenuOpen ? 'var(--bg-surface-muted)' : 'transparent',
                            color: 'var(--text-primary)',
                            fontSize: '13.5px',
                            fontWeight: 500,
                            cursor: 'pointer',
                            fontFamily: 'var(--font-inter)',
                            textAlign: 'left',
                            transition: 'background-color 150ms',
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-muted)' }}
                          onMouseLeave={(e) => {
                            if (!langSubmenuOpen) e.currentTarget.style.backgroundColor = 'transparent'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span>{locale === 'vi' ? '🇻🇳 Tiếng Việt' : '🇺🇸 English'}</span>
                          </div>
                          <CaretRight
                            size={13}
                            weight="bold"
                            color="var(--text-muted)"
                            style={{
                              transform: langSubmenuOpen ? 'rotate(90deg)' : 'none',
                              transition: 'transform 150ms ease',
                            }}
                          />
                        </button>

                        {langSubmenuOpen && (
                          <div
                            style={{
                              padding: '4px',
                              margin: '2px 0 4px 10px',
                              backgroundColor: 'var(--bg-surface-muted)',
                              borderRadius: '8px',
                              border: '1px solid var(--border-default)',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => setLocaleCookie('en')}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                width: '100%',
                                padding: '6px 10px',
                                border: 'none',
                                borderRadius: '4px',
                                backgroundColor: locale === 'en' ? 'var(--brand-surface)' : 'transparent',
                                color: locale === 'en' ? 'var(--brand-text)' : 'var(--text-primary)',
                                fontSize: '12.5px',
                                cursor: 'pointer',
                                fontWeight: locale === 'en' ? 600 : 500,
                              }}
                            >
                              <span>🇺🇸 English</span>
                              {locale === 'en' && <Check size={13} weight="bold" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => setLocaleCookie('vi')}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                width: '100%',
                                padding: '6px 10px',
                                border: 'none',
                                borderRadius: '4px',
                                backgroundColor: locale === 'vi' ? 'var(--brand-surface)' : 'transparent',
                                color: locale === 'vi' ? 'var(--brand-text)' : 'var(--text-primary)',
                                fontSize: '12.5px',
                                cursor: 'pointer',
                                fontWeight: locale === 'vi' ? 600 : 500,
                              }}
                            >
                              <span>🇻🇳 Tiếng Việt</span>
                              {locale === 'vi' && <Check size={13} weight="bold" />}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* 5. Switch dashboard (only if user has other host dashboards) */}
                      {hasOtherDashboards && (
                        <>
                          <div style={{ height: '1px', backgroundColor: 'var(--border-default)', margin: '4px 0' }} />
                          <div>
                            <button
                              type="button"
                              onClick={() => setDashboardSubmenuOpen(!dashboardSubmenuOpen)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                width: '100%',
                                padding: '9px 12px',
                                borderRadius: '6px',
                                border: 'none',
                                backgroundColor: dashboardSubmenuOpen ? 'var(--bg-surface-muted)' : 'transparent',
                                color: 'var(--text-primary)',
                                fontSize: '13.5px',
                                fontWeight: 500,
                                cursor: 'pointer',
                                fontFamily: 'var(--font-inter)',
                                textAlign: 'left',
                                transition: 'background-color 150ms',
                              }}
                              onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-muted)' }}
                              onMouseLeave={(e) => {
                                if (!dashboardSubmenuOpen) e.currentTarget.style.backgroundColor = 'transparent'
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <ArrowsLeftRight size={15} weight="bold" />
                                <span>{isVi ? 'Chuyển không gian làm việc' : 'Switch dashboard'}</span>
                              </div>
                              <CaretRight
                                size={13}
                                weight="bold"
                                color="var(--text-muted)"
                                style={{
                                  transform: dashboardSubmenuOpen ? 'rotate(90deg)' : 'none',
                                  transition: 'transform 150ms ease',
                                }}
                              />
                            </button>

                            {dashboardSubmenuOpen && (
                              <div
                                style={{
                                  padding: '4px',
                                  margin: '2px 0 4px 10px',
                                  backgroundColor: 'var(--bg-surface-muted)',
                                  borderRadius: '8px',
                                  border: '1px solid var(--border-default)',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '2px',
                                }}
                              >
                                {hostWorkspaces.map((ws) => (
                                  <button
                                    key={ws.id}
                                    type="button"
                                    onClick={() => handleSwitchToStudio(ws.slug)}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      width: '100%',
                                      padding: '6px 10px',
                                      border: 'none',
                                      borderRadius: '4px',
                                      backgroundColor: 'transparent',
                                      color: 'var(--text-primary)',
                                      fontSize: '12px',
                                      cursor: 'pointer',
                                      textAlign: 'left',
                                      transition: 'background-color 150ms',
                                    }}
                                    onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface)' }}
                                    onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
                                  >
                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {ws.name}
                                    </span>
                                    <ArrowUpRight size={12} weight="bold" style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                                  </button>
                                ))}

                                <Link
                                  href="/workspace-selector"
                                  onClick={() => setUserDropdownOpen(false)}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    width: '100%',
                                    padding: '6px 10px',
                                    borderRadius: '4px',
                                    borderTop: '1px solid var(--border-default)',
                                    marginTop: '2px',
                                    paddingTop: '6px',
                                    color: 'var(--brand-primary)',
                                    fontSize: '11.5px',
                                    fontWeight: 600,
                                    textDecoration: 'none',
                                  }}
                                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface)' }}
                                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
                                >
                                  <span>{locale === 'vi' ? 'Tất cả workspaces' : 'All workspaces'}</span>
                                  <ArrowUpRight size={12} weight="bold" />
                                </Link>
                              </div>
                            )}
                          </div>
                        </>
                      )}

                      <div style={{ height: '1px', backgroundColor: 'var(--border-default)', margin: '4px 0' }} />

                      {/* 6. Sign Out */}
                      <button
                        type="button"
                        onClick={handleSignOut}
                        style={{
                          width: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '9px 12px',
                          borderRadius: '6px',
                          border: 'none',
                          cursor: 'pointer',
                          fontSize: '13.5px',
                          fontWeight: 500,
                          color: 'var(--text-primary)',
                          backgroundColor: 'transparent',
                          textAlign: 'left',
                          transition: 'all 150ms ease',
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-muted)' }}
                        onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
                      >
                        <SignOut size={16} weight="regular" />
                        <span>{isVi ? 'Đăng xuất' : 'Sign Out'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </header>

            {/* Main View */}
            <main className="flex-1 p-4 md:p-6 overflow-y-auto bg-[var(--bg-app)] flex flex-col min-h-0">
              <div className="flex-1 pb-20 md:pb-6 w-full max-w-[1000px] mx-auto">{children}</div>

              {/* Footer: Centered Powered By STUVIN */}
              {!brandingData?.hideBranding && (
                <footer className="pt-6 pb-20 md:pb-4 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)] font-inter mt-auto shrink-0">
                  <span>{isVi ? 'Vận hành bởi' : 'Powered by'}</span>
                  <div className="flex items-center gap-1.5">
                    <div className="w-5 h-5 flex items-center justify-center">
                      <Image src="/logo-icon.png" alt="STUVIN Logo" width={20} height={20} unoptimized className="w-full h-full object-contain" />
                    </div>
                    <span className="font-manrope font-extrabold text-[var(--text-primary)] tracking-wide text-xs">
                      STUVIN
                    </span>
                  </div>
                </footer>
              )}
            </main>

            {/* Mobile Bottom Navigation Bar (PWA & Mobile App Experience) */}
            <nav
              aria-label="Mobile Navigation"
              className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--bg-surface)] border-t border-[var(--border-default)] shadow-[0_-4px_16px_rgba(0,0,0,0.06)] pb-[env(safe-area-inset-bottom,0px)]"
            >
              <div className="flex items-center justify-around h-16 px-1">
                {mobileNavItems.map((item) => {
                  const active = item.isActive
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      className="flex flex-col items-center justify-center flex-1 h-full py-1 px-1 transition-colors relative no-underline group select-none"
                      style={{
                        color: active ? 'var(--brand-primary, #4F46E5)' : 'var(--text-secondary, #64748B)',
                      }}
                    >
                      <div className="relative flex items-center justify-center">
                        {React.cloneElement(item.icon as React.ReactElement<{ weight?: string; size?: number }>, {
                          weight: active ? 'fill' : 'regular',
                          size: 22,
                        })}
                        {item.badge !== undefined && item.badge > 0 && (
                          <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-extrabold flex items-center justify-center leading-none border border-[var(--bg-surface)]">
                            {item.badge > 99 ? '99+' : item.badge}
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-[11px] mt-1 font-inter truncate max-w-[64px] ${
                          active ? 'font-bold' : 'font-medium'
                        }`}
                        style={{
                          color: active ? 'var(--brand-primary, #4F46E5)' : 'var(--text-secondary, #64748B)',
                        }}
                      >
                        {item.label}
                      </span>
                    </Link>
                  )
                })}
              </div>
            </nav>
          </div>
        </div>
      </div>
  )
}
