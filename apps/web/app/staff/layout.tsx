'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import { switchLocale } from '@/lib/locale-client'
import {
  SquaresFour,
  Tray,
  Storefront,
  Calendar,
  CalendarCheck,
  Users,
  CheckSquare,
  Globe,
  Gift,
  Clock,
  MagnifyingGlass,
  ChatTeardropText,
  CaretDown,
  SignOut,
  CaretLeft,
  CaretRight,
  Sun,
  Moon,
  List,
  X,
} from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { authClient } from '@/lib/auth-client'
import { NotificationCenterDropdown } from '@/components/notifications/notification-center-dropdown'
import { FeedbackModal } from '@/components/feedback/feedback-modal'
import { useTheme } from '@/components/theme-provider'
import { StuvinQueryProvider } from '@/lib/query-client'
import { QuickAddDialog, type QuickAddType } from '@/components/ui/quick-add-dialog'

interface StaffLayoutProps {
  children: React.ReactNode
}

export default function StaffLayout({ children }: StaffLayoutProps) {
  const pathname = usePathname()
  const router = useRouter()
  const locale = useLocale()
  const isVi = locale !== 'en'
  const { theme, toggleTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
  }, [])
  const isDarkTheme = mounted && theme === 'dark'
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [userDropdownOpen, setUserDropdownOpen] = useState(false)
  const [quickAddType, setQuickAddType] = useState<QuickAddType>(null)
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  // Fetch real org info
  const { data: orgData } = useQuery<{ id: string; name: string; slug: string; logo: string | null }>({
    queryKey: ['org-info'],
    queryFn: async () => {
      const res = await fetch('/api/organization')
      if (!res.ok) return { id: '', name: 'Studio', slug: '', logo: null }
      const json = await res.json()
      return json.organization ?? json.data ?? json
    },
    staleTime: 300000,
  })

  // Fetch real user session
  const { data: sessionData } = authClient.useSession()

  const orgName = orgData?.name ?? 'Studio'
  const orgInitial = orgName.charAt(0).toUpperCase()
  const userName = sessionData?.user?.name ?? (isVi ? 'Nhân viên' : 'User')
  const userInitial = userName.split(' ').map((n: string) => n.charAt(0)).join('').slice(0, 2).toUpperCase()
  const userDisplayName = userName.length > 12 ? userName.split(' ')[0] : userName

  interface NavItem {
    label: string
    href: string
    icon: React.ReactNode
    badge?: number
  }

  const navItems: NavItem[] = [
    { label: isVi ? 'Điểm danh quầy' : 'Check-in', href: '/staff/check-in', icon: <CheckSquare size={19} /> },
    { label: isVi ? 'Lịch trình' : 'Schedule', href: '/staff/schedule', icon: <Calendar size={19} /> },
    { label: isVi ? 'Khách hàng' : 'Customers', href: '/staff/customers', icon: <Users size={19} /> },
    { label: isVi ? 'Công việc' : 'Tasks', href: '/staff/tasks', icon: <SquaresFour size={19} /> },
    { label: isVi ? 'Hộp thư' : 'Inbox', href: '/inbox', icon: <Tray size={19} /> },
    { label: isVi ? 'Bán hàng (POS)' : 'Point of sale', href: '/pos', icon: <Storefront size={19} /> },
    { label: isVi ? 'Lịch hẹn' : 'Appointments', href: '/appointments', icon: <CalendarCheck size={19} /> },
    { label: isVi ? 'Trang Studio' : 'Studio page', href: orgData?.slug ? `/studios/${orgData.slug}` : '/studios', icon: <Globe size={19} /> },
  ]

  function setLocaleCookie(newLocale: 'vi' | 'en') {
    switchLocale(newLocale)
  }

  function handleSearchSubmit(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase()
      const matched = navItems.find((item) => item.label.toLowerCase().includes(q))
      if (matched) {
        router.push(matched.href)
      } else {
        router.push('/staff/customers')
      }
    }
  }

  async function handleSignOut() {
    await authClient.signOut()
    router.push('/login')
  }

  return (
    <StuvinQueryProvider>
      <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex font-inter antialiased overflow-x-clip">
        {/* ── LEFT SIDEBAR ── */}
        <aside
          className={`hidden md:flex shrink-0 bg-[var(--bg-surface)] border-r border-[var(--border-default)] flex-col justify-between transition-all duration-200 sticky top-0 h-screen z-30 ${
            sidebarCollapsed ? 'w-16' : 'w-60'
          }`}
        >
          {/* Top Org Branding */}
          <div>
            <div className="h-[60px] px-4 border-b border-[var(--border-default)] flex items-center justify-between">
              {!sidebarCollapsed ? (
                <button
                  type="button"
                  onClick={() => router.push('/workspace-selector')}
                  title={isVi ? 'Chuyển đổi Studio / Vai trò' : 'Switch studio / role'}
                  className="flex items-center gap-2.5 min-w-0 bg-transparent border-none p-0 cursor-pointer text-left"
                >
                  <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)] text-white flex items-center justify-center font-bold text-sm shrink-0 font-manrope">
                    {orgInitial}
                  </div>
                  <span className="font-bold text-sm text-[var(--text-primary)] truncate font-manrope">{orgName}</span>
                  <CaretDown size={13} className="text-[var(--text-muted)] shrink-0" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => router.push('/workspace-selector')}
                  title={orgName}
                  className="w-8 h-8 mx-auto rounded-lg bg-[var(--brand-primary)] text-white flex items-center justify-center font-bold text-sm font-manrope border-none cursor-pointer"
                >
                  {orgInitial}
                </button>
              )}

              <button
                type="button"
                onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                className="w-6 h-6 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-text)] flex items-center justify-center cursor-pointer transition-colors shadow-sm"
                title={sidebarCollapsed ? (isVi ? 'Mở rộng thanh điều hướng' : 'Expand sidebar') : (isVi ? 'Thu gọn thanh điều hướng' : 'Collapse sidebar')}
              >
                {sidebarCollapsed ? <CaretRight size={12} weight="bold" /> : <CaretLeft size={12} weight="bold" />}
              </button>
            </div>

            {/* Navigation items */}
            <nav className="p-2 space-y-0.5 mt-1">
              {navItems.map((item) => {
                const isActive = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href))
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={sidebarCollapsed ? item.label : undefined}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '8px 12px',
                      borderRadius: '10px',
                      fontSize: '13px',
                      fontWeight: isActive ? 600 : 500,
                      fontFamily: 'var(--font-inter)',
                      textDecoration: 'none',
                      transition: 'all 150ms ease',
                      color: isActive ? 'var(--brand-text)' : 'var(--text-secondary)',
                      backgroundColor: isActive ? 'var(--brand-surface)' : 'transparent',
                    }}
                    onMouseEnter={(e) => {
                      if (!isActive) {
                        e.currentTarget.style.backgroundColor = 'var(--bg-surface-muted)'
                        e.currentTarget.style.color = 'var(--text-primary)'
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isActive) {
                        e.currentTarget.style.backgroundColor = 'transparent'
                        e.currentTarget.style.color = 'var(--text-secondary)'
                      }
                    }}
                  >
                    <span style={{ flexShrink: 0 }}>{item.icon}</span>
                    {!sidebarCollapsed && <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>}
                    {!sidebarCollapsed && item.badge !== undefined && (
                      <span style={{
                        marginLeft: 'auto',
                        padding: '1px 6px',
                        borderRadius: '999px',
                        fontSize: '10px',
                        fontWeight: 700,
                        backgroundColor: 'var(--brand-primary)',
                        color: 'var(--text-inverse)',
                      }}>
                        {item.badge}
                      </span>
                    )}
                  </Link>
                )
              })}
            </nav>
          </div>

          {/* Bottom Sidebar Footer */}
          {!sidebarCollapsed && (
            <div className="p-3 border-t border-[var(--border-default)] space-y-1">
              <Link
                href="/referral"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '8px 12px',
                  borderRadius: '10px',
                  fontSize: '13px',
                  fontWeight: 500,
                  fontFamily: 'var(--font-inter)',
                  textDecoration: 'none',
                  color: 'var(--text-secondary)',
                  transition: 'all 150ms ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = 'var(--bg-surface-muted)'
                  e.currentTarget.style.color = 'var(--text-primary)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = 'transparent'
                  e.currentTarget.style.color = 'var(--text-secondary)'
                }}
              >
                <Gift size={16} />
                <span>{isVi ? 'Giới thiệu nhận thưởng' : 'Refer and Earn'}</span>
              </Link>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', fontSize: '11px', color: 'var(--text-muted)' }}>
                <Clock size={13} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>STUVIN</span>
              </div>
            </div>
          )}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
            <div className="relative w-64 max-w-[80vw] bg-[var(--bg-surface)] h-full flex flex-col justify-between p-3 z-10 border-r border-[var(--border-default)]">
              <div>
                <div className="flex items-center justify-between pb-3 mb-2 border-b border-[var(--border-default)]">
                  <span className="font-bold text-sm text-[var(--text-primary)] truncate">{orgName}</span>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    className="p-1.5 rounded-lg text-[var(--text-secondary)] bg-transparent border-none cursor-pointer"
                  >
                    <X size={18} />
                  </button>
                </div>
                <nav className="space-y-1">
                  {navItems.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-[var(--text-primary)] no-underline hover:bg-[var(--bg-surface-muted)]"
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </Link>
                  ))}
                </nav>
              </div>
              <div className="pt-2 border-t border-[var(--border-default)] text-xs text-[var(--text-muted)]">
                STUVIN
              </div>
            </div>
          </div>
        )}

        {/* ── RIGHT MAIN SHELL ── */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Topbar */}
          <header
            className="px-3 sm:px-6"
            style={{
              height: '60px',
              backgroundColor: 'var(--bg-surface)',
              borderBottom: '1px solid var(--border-default)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              position: 'sticky',
              top: 0,
              zIndex: 20,
            }}
          >
            {/* Mobile Hamburger + Search */}
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label={isVi ? 'Mở menu điều hướng' : 'Open navigation menu'}
                className="md:hidden p-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] cursor-pointer shrink-0"
              >
                <List size={18} />
              </button>
              <div className="relative w-32 sm:w-60">
                <MagnifyingGlass size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleSearchSubmit}
                  placeholder={isVi ? 'Tìm kiếm...' : 'Search...'}
                  style={{
                    width: '100%',
                    paddingLeft: '32px',
                    paddingRight: '28px',
                    paddingTop: '6px',
                    paddingBottom: '6px',
                    fontSize: '13px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-default)',
                    backgroundColor: 'var(--bg-surface-muted)',
                    color: 'var(--text-primary)',
                    fontFamily: 'var(--font-inter)',
                    outline: 'none',
                  }}
                />
                <span className="hidden sm:inline" style={{
                  position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)',
                  padding: '1px 5px', borderRadius: '4px',
                  backgroundColor: 'var(--bg-surface-muted)', border: '1px solid var(--border-default)',
                  fontSize: '10px', fontFamily: 'monospace', color: 'var(--text-muted)',
                }}>S</span>
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setFeedbackModalOpen(true)}
                className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border-none bg-transparent text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <ChatTeardropText size={15} />
                <span>{isVi ? 'Góp ý' : 'Feedback'}</span>
              </button>

              <div className="hidden sm:flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setQuickAddType('customer')}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '5px',
                    padding: '6px 12px', borderRadius: '10px', cursor: 'pointer',
                    border: '1px solid var(--border-default)', backgroundColor: 'var(--bg-surface)',
                    fontSize: '12px', fontWeight: 600, fontFamily: 'var(--font-inter)',
                    color: 'var(--text-primary)', transition: 'all 150ms ease',
                  }}
                >
                  <Users size={13} weight="bold" />
                  <span>{isVi ? '+ Khách hàng' : '+ Customer'}</span>
                </button>
                <Link
                  href="/pos"
                  style={{
                    display: 'flex', alignItems: 'center', gap: '5px',
                    padding: '6px 12px', borderRadius: '10px', cursor: 'pointer',
                    border: '1px solid var(--border-default)', backgroundColor: 'var(--brand-surface)',
                    fontSize: '12px', fontWeight: 600, fontFamily: 'var(--font-inter)',
                    color: 'var(--brand-text)', textDecoration: 'none', transition: 'all 150ms ease',
                  }}
                >
                  <Storefront size={13} weight="bold" />
                  <span>POS</span>
                </Link>
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isVi ? 'Chuyển giao diện sáng/tối' : 'Toggle theme'}
                title={isDarkTheme ? (isVi ? 'Chuyển sang giao diện sáng' : 'Switch to light mode') : (isVi ? 'Chuyển sang giao diện tối' : 'Switch to dark mode')}
                className="p-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {isDarkTheme ? <Sun size={15} /> : <Moon size={15} />}
              </button>

              <button
                type="button"
                onClick={() => setLocaleCookie(isVi ? 'en' : 'vi')}
                aria-label={isVi ? 'Chuyển ngôn ngữ' : 'Switch language'}
                className="px-2 py-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer uppercase"
              >
                {isVi ? 'EN' : 'VI'}
              </button>

              <NotificationCenterDropdown />

              {/* User Avatar & Dropdown */}
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '6px',
                    padding: '4px 8px', borderRadius: '10px', cursor: 'pointer',
                    border: 'none', backgroundColor: 'transparent', transition: 'all 150ms ease',
                  }}
                >
                  <div style={{
                    width: '28px', height: '28px', borderRadius: '50%',
                    backgroundColor: 'var(--brand-surface)', color: 'var(--brand-text)',
                    fontWeight: 700, fontSize: '11px', fontFamily: 'var(--font-manrope)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    border: '1px solid var(--border-strong)',
                  }}>{userInitial}</div>
                  <span className="hidden sm:inline" style={{ fontSize: '13px', fontWeight: 600, fontFamily: 'var(--font-inter)', color: 'var(--text-primary)' }}>{userDisplayName}</span>
                  <CaretDown size={12} style={{ color: 'var(--text-muted)' }} />
                </button>

                {userDropdownOpen && (
                  <div style={{
                    position: 'absolute', right: 0, top: 'calc(100% + 6px)',
                    width: '200px', backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-default)', borderRadius: '12px',
                    boxShadow: 'var(--shadow-dropdown)', zIndex: 50, padding: '6px',
                    fontFamily: 'var(--font-inter)',
                  }}>
                    <Link
                      href="/workspace-selector"
                      style={{
                        display: 'flex', alignItems: 'center', gap: '8px',
                        padding: '8px 12px', borderRadius: '8px',
                        fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)',
                        textDecoration: 'none', transition: 'all 150ms ease',
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-muted)' }}
                      onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
                    >
                      <SquaresFour size={15} />
                      <span>{isVi ? 'Chuyển vai trò / không gian' : 'Switch role / workspace'}</span>
                    </Link>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      style={{
                        width: '100%', display: 'flex', alignItems: 'center', gap: '8px',
                        padding: '8px 12px', borderRadius: '8px', border: 'none', cursor: 'pointer',
                        fontSize: '13px', fontWeight: 500, color: 'var(--state-danger-text)',
                        backgroundColor: 'transparent', textAlign: 'left', transition: 'all 150ms ease',
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--state-danger-bg)' }}
                      onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
                    >
                      <SignOut size={15} />
                      <span>{isVi ? 'Đăng xuất' : 'Sign out'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Main View */}
          <main className="flex-1 p-4 sm:p-6 md:px-8 overflow-y-auto bg-[var(--bg-app)]">
            <div style={{ maxWidth: '1200px', width: '100%', margin: '0 auto' }}>{children}</div>
          </main>

          {/* Quick Add Dialog */}
          <QuickAddDialog
            type={quickAddType}
            onClose={() => setQuickAddType(null)}
          />

          <FeedbackModal
            open={feedbackModalOpen}
            onClose={() => setFeedbackModalOpen(false)}
          />
        </div>
      </div>
    </StuvinQueryProvider>
  )
}
