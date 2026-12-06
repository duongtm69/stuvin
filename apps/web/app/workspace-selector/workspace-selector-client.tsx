'use client'

import React, { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  Buildings,
  User,
  GraduationCap,
  IdentificationCard,
  SlidersHorizontal,
  ArrowRight,
  Plus,
  SignOut,
  Sparkle,
  SpinnerGap,
} from '@phosphor-icons/react'
import { authClient } from '@/lib/auth-client'
import { groupStudioWorkspaces, type GroupedStudioWorkspace } from '@/lib/workspace-utils'

interface WorkspaceItem {
  id: string
  workspaceId: string
  name: string
  slug: string
  type: 'STUDIO' | 'CUSTOMER'
  role: 'ADMIN' | 'OPERATOR' | 'FRONT_DESK' | 'INSTRUCTOR' | 'CUSTOMER' | string
  roleLabel: string
  destination: string
  organizationId: string | null
  organizationName?: string
  logo?: string | null
  status: string
}

/** Interactive multi-role workspace chooser rendered after server-side session verification. */
export default function WorkspaceSelectorClient() {
  const router = useRouter()
  const locale = useLocale()
  const isVi = locale !== 'en'
  const isCommunity = process.env.NEXT_PUBLIC_STUVIN_EDITION === 'community'
  const [workspaces, setWorkspaces] = useState<WorkspaceItem[]>([])
  const [loading, setLoading] = useState(true)
  const [navigatingId, setNavigatingId] = useState<string | null>(null)
  const [userName, setUserName] = useState<string>('')
  const [userEmail, setUserEmail] = useState<string>('')
  const [sessionToken, setSessionToken] = useState<string>('')

  useEffect(() => {
    async function loadWorkspaces() {
      try {
        const res = await fetch('/api/auth/workspaces')
        if (res.status === 401) {
          router.push('/login')
          return
        }
        const data = await res.json()
        setWorkspaces(data.workspaces || [])
        setUserName(data.userName || '')
        setUserEmail(data.userEmail || '')
        setSessionToken(data.sessionToken || '')
      } catch (err) {
        console.error('Failed to load workspaces:', err)
      } finally {
        setLoading(false)
      }
    }
    loadWorkspaces()
  }, [router])

  async function handleSelectWorkspace(item: GroupedStudioWorkspace) {
    setNavigatingId(item.id)

    // Persist last workspace & role choice
    try {
      fetch('/api/auth/workspaces/context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: item.workspaceId,
          experience: item.highestRole,
        }),
      }).catch((_err) => {
        // Silently ignore context update failure in dev/offline
      })
    } catch (_err) {
      // Ignore background persistence failure
    }

    const protocol = window.location.protocol
    const port = window.location.port ? `:${window.location.port}` : ''
    const isLocalhost = window.location.hostname.endsWith('localhost') || window.location.hostname === 'localhost'
    const hostWithoutPort = window.location.hostname

    // In Community Single-Studio mode or when already on the matching subdomain, navigate directly
    if (isCommunity || hostWithoutPort.startsWith(`${item.slug}.`)) {
      router.push('/dashboard')
      return
    }

    const targetHost = isLocalhost
      ? `${item.slug}.localhost${port}`
      : `${item.slug}.${process.env.NEXT_PUBLIC_APP_DOMAIN ?? 'stuvin.com'}`

    if (isLocalhost && sessionToken) {
      window.location.href = `${protocol}//${targetHost}/api/auth/session-handoff?token=${encodeURIComponent(sessionToken)}&redirect=${encodeURIComponent('/dashboard')}`
    } else {
      window.location.href = `${protocol}//${targetHost}/dashboard`
    }
  }

  function handleSelectCustomerDashboard() {
    setNavigatingId('customer-dashboard')
    router.push('/customer/dashboard')
  }

  async function handleSignOut() {
    await authClient.signOut()
    router.push('/login')
  }

  // Group host workspaces: exactly 1 card per studio with the highest role (Admin > Operator > Front Desk > Instructor)
  const hostWorkspaces = groupStudioWorkspaces(workspaces)
  const hasCustomer = workspaces.some((w) => w.role === 'CUSTOMER')

  function getLocalizedDashboardTitle(item: GroupedStudioWorkspace): string {
    if (!isVi) return item.dashboardTitle
    switch (item.tier) {
      case 'ADMIN':
        return 'Bảng điều khiển Quản trị viên'
      case 'OPERATOR':
        return 'Bảng điều khiển Điều hành'
      case 'FRONT_DESK':
        return 'Bảng điều khiển Lễ tân'
      case 'INSTRUCTOR':
        return 'Bảng điều khiển Giáo viên'
      default:
        return item.dashboardTitle
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between selection:bg-indigo-500 selection:text-white font-sans">
      {/* Top Bar */}
      <header className="border-b border-slate-200 bg-white/80 backdrop-blur-md px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-white shadow-sm">
            S
          </div>
          <span className="font-bold text-lg tracking-tight font-sans text-slate-900">STUVIN</span>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right hidden sm:block">
            <p className="text-sm font-semibold text-slate-800">
              {userName || (isVi ? 'Tài khoản của bạn' : 'Your account')}
            </p>
            <p className="text-xs text-slate-500">{userEmail}</p>
          </div>
          <button
            onClick={handleSignOut}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 transition-colors shadow-xs"
          >
            <SignOut size={14} />
            <span>{isVi ? 'Đăng xuất' : 'Sign out'}</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-3xl w-full mx-auto px-4 py-16 flex-1 flex flex-col items-center justify-center">
        <div className="text-center mb-10">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200/60 text-indigo-700 text-xs font-semibold mb-4">
            <Sparkle size={13} weight="fill" />
            <span>{isVi ? 'Tài khoản đa vai trò hợp nhất' : 'Unified Multi-Role Identity'}</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
            {isVi ? 'Bạn muốn truy cập không gian nào?' : 'Where do you want to go?'}
          </h1>
          <p className="mt-2.5 text-slate-500 text-sm sm:text-base max-w-md mx-auto">
            {isVi
              ? 'Chọn không gian quản trị Studio hoặc cổng học viên của bạn để tiếp tục.'
              : 'Choose your studio management workspace or customer portal to continue.'}
          </p>
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-slate-500">
            <SpinnerGap size={32} className="animate-spin text-indigo-600" />
            <p className="text-sm">
              {isVi ? 'Đang tải danh sách không gian của bạn...' : 'Loading your workspaces...'}
            </p>
          </div>
        ) : workspaces.length === 0 ? (
          <div className="w-full max-w-md p-8 rounded-2xl border border-slate-200 bg-white text-center shadow-sm">
            <Buildings size={40} className="mx-auto text-slate-400 mb-3" />
            <h3 className="text-lg font-bold text-slate-800">
              {isVi ? 'Chưa có Workspace nào' : 'No Workspaces Yet'}
            </h3>
            <p className="text-sm text-slate-500 mt-1 mb-6">
              {isVi
                ? 'Bạn chưa tham gia Studio nào với tư cách nhân viên hoặc học viên.'
                : 'You have not joined any studio as staff or customer yet.'}
            </p>
            <Link
              href="/register"
              className="inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors shadow-sm"
            >
              <Plus size={16} weight="bold" />
              <span>{isVi ? 'Tạo Studio mới ngay' : 'Create a New Studio'}</span>
            </Link>
          </div>
        ) : (
          <div className="w-full max-w-2xl space-y-4">
            {/* Side-by-side or 2-column Grid matching STUVIN "Where do you want to go?" */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* 1. Host Dashboard Cards */}
              {hostWorkspaces.map((item) => (
                <button
                  key={item.id}
                  onClick={() => handleSelectWorkspace(item)}
                  disabled={navigatingId === item.id}
                  className="group relative flex items-center justify-between p-5 rounded-2xl border border-slate-200 bg-white hover:border-indigo-400 hover:shadow-md text-left transition-all duration-150 shadow-xs cursor-pointer"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-12 h-12 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center shrink-0 text-indigo-600 group-hover:scale-105 transition-transform">
                      {item.tier === 'INSTRUCTOR' ? (
                        <GraduationCap size={24} weight="duotone" />
                      ) : item.tier === 'FRONT_DESK' ? (
                        <IdentificationCard size={24} weight="duotone" />
                      ) : item.tier === 'OPERATOR' ? (
                        <SlidersHorizontal size={24} weight="duotone" />
                      ) : (
                        <Buildings size={24} weight="duotone" />
                      )}
                    </div>
                    <div className="min-w-0 pr-2">
                      <div className="font-bold text-slate-900 group-hover:text-indigo-600 transition-colors truncate text-base">
                        {item.name}
                      </div>
                      <div className="text-xs text-slate-500 font-medium mt-0.5">
                        {getLocalizedDashboardTitle(item)}
                      </div>
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-slate-50 group-hover:bg-indigo-600 text-slate-400 group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                    {navigatingId === item.id ? (
                      <SpinnerGap size={16} className="animate-spin text-indigo-600 group-hover:text-white" />
                    ) : (
                      <ArrowRight size={16} weight="bold" />
                    )}
                  </div>
                </button>
              ))}

              {/* 2. Customer Dashboard Card (Unified across all studios customer enrolled in) */}
              {hasCustomer && (
                <button
                  onClick={handleSelectCustomerDashboard}
                  disabled={navigatingId === 'customer-dashboard'}
                  className="group relative flex items-center justify-between p-5 rounded-2xl border border-slate-200 bg-white hover:border-indigo-400 hover:shadow-md text-left transition-all duration-150 shadow-xs cursor-pointer"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-12 h-12 rounded-xl bg-purple-50 border border-purple-100 flex items-center justify-center shrink-0 text-purple-600 group-hover:scale-105 transition-transform">
                      <User size={24} weight="duotone" />
                    </div>
                    <div className="min-w-0 pr-2">
                      <div className="font-bold text-slate-900 group-hover:text-purple-600 transition-colors truncate text-base">
                        {userEmail || userName || (isVi ? 'Tài khoản học viên' : 'Customer Account')}
                      </div>
                      <div className="text-xs text-slate-500 font-medium mt-0.5">
                        {isVi ? 'Cổng học viên' : 'Customer dashboard'}
                      </div>
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-lg bg-slate-50 group-hover:bg-purple-600 text-slate-400 group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                    {navigatingId === 'customer-dashboard' ? (
                      <SpinnerGap size={16} className="animate-spin text-purple-600 group-hover:text-white" />
                    ) : (
                      <ArrowRight size={16} weight="bold" />
                    )}
                  </div>
                </button>
              )}
            </div>

            {/* Bottom Actions */}
            <div className="pt-6 border-t border-slate-200/80 flex flex-col sm:flex-row items-center justify-between gap-4 mt-8">
              {isCommunity ? (
                <a
                  href="https://stuvin.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700 transition-colors"
                >
                  <Sparkle size={14} weight="fill" />
                  <span>
                    {isVi
                      ? 'Quản lý nhiều Studio trên STUVIN Cloud'
                      : 'Manage multiple Studios on STUVIN Cloud'}
                  </span>
                </a>
              ) : (
                <Link
                  href="/register"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700 transition-colors"
                >
                  <Plus size={14} weight="bold" />
                  <span>
                    {isVi
                      ? 'Bạn muốn mở thêm Studio mới? Đăng ký tại đây'
                      : 'Want to open a new studio? Register here'}
                  </span>
                </Link>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 py-6 text-center text-xs text-slate-400 bg-white">
        {isVi
          ? 'Nền tảng Tài khoản Hợp nhất STUVIN • Kiến trúc SaaS Đa vai trò'
          : 'STUVIN Unified Identity Platform • Multi-Role SaaS Architecture'}
      </footer>
    </div>
  )
}
