'use client'

import { currentOfferingPrice } from '@/lib/offering-price'

import { useOfferingRequestHeaders } from '@/lib/use-offering-request-headers'

import React, { useState, useEffect, useMemo, useRef } from 'react'
import Link from 'next/link'
import { formatMoney } from '@/lib/money'
import { getCurrencyOptions } from '@/lib/i18n-options'
import { matchesScopedPermission } from '@stuvin/auth/permission-match'
import { useStudioPermissions } from '@/components/studio-permissions'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import {
  Tag,
  Plus,
  CaretDown,
  CaretUp,
  Info,
  X,
  MagnifyingGlass,
  DotsThreeVertical,
  PencilSimple,
  Copy,
  CreditCard,
  ArrowSquareOut,
  EyeSlash,
  Eye,
  Trash,
  ShareNetwork,
  ArrowsDownUp,
  Funnel,
  SlidersHorizontal,
  Check,
  SpinnerGap,
  DownloadSimple,
  WarningCircle,
  Snowflake,
  PlusMinus,
  User,
  ArrowRight,
} from '@phosphor-icons/react'
import { GrantMembershipModal } from '@/components/memberships/grant-membership-modal'
import { FreezeModal, type FreezeModalEntitlement } from '@/components/memberships/freeze-modal'
import { AdjustCreditsModal, type AdjustCreditsEntitlement } from '@/components/memberships/adjust-credits-modal'
import { EntitlementDetailSheet } from '@/components/memberships/entitlement-detail-sheet'

// ─── TYPES ───────────────────────────────────────────────────────────────────

export type MembershipTab = 'SUBSCRIPTIONS' | 'PACKAGES' | 'ON_DEMAND' | 'GIFT_CARDS'

export interface OfferingPriceItem {
  id: string
  amount: number | string
  currency: string
  pricingModel: string
  effectiveFrom?: string
  effectiveTo?: string | null
  status: string
}

export interface OfferingItem {
  id: string
  organizationId: string
  name: string
  description?: string | null
  type: string
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED'
  version: number
  featuredAtCheckout: boolean
  tags: string[]
  sortOrder: number
  isAllLocations: boolean
  isNetworkPass: boolean
  networkId?: string | null
  createdAt: string
  updatedAt: string
  prices: OfferingPriceItem[]
  activeHoldersCount?: number
  activeMembersCount?: number
  entitlementType?: string | null
  creditsPerPeriod?: number | null
  intervalCount?: number | null
  intervalUnit?: string | null
  rolloverPolicy?: string | null
}

interface EntitlementCustomerItem {
  id: string
  customerId: string
  status: 'ACTIVE' | 'PAUSED' | 'EXPIRED' | 'CANCELLED' | 'REVOKED' | 'PENDING'
  validFrom?: string | null
  validUntil?: string | null
  initialCredits?: number | null
  remainingCredits?: number | null
  createdAt: string
  offering: {
    id: string
    name: string
    type: string
  }
  student: {
    id: string
    fullName: string
    avatarUrl?: string | null
    phone?: string | null
    email?: string | null
  }
}

// ─── MAIN COMPONENT ─────────────────────────────────────────────────────────

export default function MembershipsPage() {
  const offeringHeaders = useOfferingRequestHeaders()
  const canReadNetworkPasses = useStudioPermissions().some(permission => matchesScopedPermission(permission, 'org.settings.read'))
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isEn = locale === 'en'

  // URL state
  const rawTab = (searchParams.get('tab') || '').toUpperCase().replace(/-/g, '_')
  const tabParam = (rawTab === 'GIFTCARDS' ? 'GIFT_CARDS' : rawTab) as MembershipTab
  const activeTab: MembershipTab = ['SUBSCRIPTIONS', 'PACKAGES', 'ON_DEMAND', 'GIFT_CARDS'].includes(tabParam)
    ? tabParam
    : 'SUBSCRIPTIONS'

  // Local state
  const [searchQuery, setSearchQuery] = useState('')
  const [showNoteBanner, setShowNoteBanner] = useState(true)
  const [isEditingOrder, setIsEditingOrder] = useState(false)
  const [showCreateDropdown, setShowCreateDropdown] = useState(false)
  const [showOptionsDropdown, setShowOptionsDropdown] = useState(false)
  const [showFiltersDropdown, setShowFiltersDropdown] = useState(false)
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'ARCHIVED'>('ACTIVE')
  const [checkoutFilter, setCheckoutFilter] = useState<'ALL' | 'FEATURED' | 'HIDDEN'>('ALL')

  // Modals state
  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [createDefaultType, setCreateDefaultType] = useState<MembershipTab>('SUBSCRIPTIONS')
  const [editingOffering, setEditingOffering] = useState<OfferingItem | null>(null)
  const [tagsModalOffering, setTagsModalOffering] = useState<OfferingItem | null>(null)
  const [shareModalOffering, setShareModalOffering] = useState<OfferingItem | null>(null)
  const [deleteOffering, setDeleteOffering] = useState<OfferingItem | null>(null)

  // Sell modal & Entitlement drawer state
  const [sellModalOpen, setSellModalOpen] = useState(false)
  const [sellOfferingId, setSellOfferingId] = useState<string | undefined>(undefined)
  const [activeEntitlementsOffering, setActiveEntitlementsOffering] = useState<OfferingItem | null>(null)

  // Entitlement action modals (freeze, adjust, details)
  const [freezeEntitlement, setFreezeEntitlement] = useState<FreezeModalEntitlement | null>(null)
  const [adjustEntitlement, setAdjustEntitlement] = useState<AdjustCreditsEntitlement | null>(null)
  const [sheetEntitlementId, setSheetEntitlementId] = useState<string | null>(null)

  // Toast feedback
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const showToast = (msg: string) => {
    setToastMessage(msg)
    setTimeout(() => setToastMessage(null), 3500)
  }

  // Load note banner preference from localStorage
  useEffect(() => {
    const hidden = localStorage.getItem('hide_memberships_note_banner')
    if (hidden === 'true') {
      setShowNoteBanner(false)
    }
  }, [])

  const handleDismissNote = () => {
    setShowNoteBanner(false)
    localStorage.setItem('hide_memberships_note_banner', 'true')
  }

  const handleTabChange = (tab: MembershipTab) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', tab === 'GIFT_CARDS' ? 'gift-cards' : tab.toLowerCase())
    router.replace(`/memberships?${params.toString()}`, { scroll: false })
  }

  // Fetch Offerings
  const { data: offeringsData, isLoading, refetch } = useQuery<{
    data: OfferingItem[]
    offerings: OfferingItem[]
    counts: { active: number; draft: number; inactive: number; all: number }
  }>({
    queryKey: ['offerings-catalog', statusFilter],
    queryFn: async () => {
      const res = await fetch(`/api/offerings?status=${statusFilter}`)
      if (!res.ok) throw new Error('Failed to load offerings')
      return res.json()
    },
  })

  const allOfferings = useMemo(() => offeringsData?.data || [], [offeringsData])

  // Filter offerings by active tab
  const tabOfferings = useMemo(() => {
    return allOfferings.filter((item) => {
      if (activeTab === 'SUBSCRIPTIONS') {
        return ['MEMBERSHIP', 'FAMILY_MEMBERSHIP', 'CORPORATE_MEMBERSHIP', 'GIFT_MEMBERSHIP'].includes(item.type)
      }
      if (activeTab === 'PACKAGES') {
        return item.type === 'CREDIT_PACK'
      }
      if (activeTab === 'ON_DEMAND') {
        return item.type === 'BUNDLE_PACKAGE'
      }
      if (activeTab === 'GIFT_CARDS') {
        return item.type === 'GIFT_MEMBERSHIP'
      }
      return true
    })
  }, [allOfferings, activeTab])

  // Filter by search & checkout filter
  const filteredOfferings = useMemo(() => {
    return tabOfferings.filter((item) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchesName = item.name.toLowerCase().includes(q)
        const matchesDesc = item.description?.toLowerCase().includes(q)
        const matchesTag = item.tags?.some((t) => t.toLowerCase().includes(q))
        if (!matchesName && !matchesDesc && !matchesTag) return false
      }
      if (checkoutFilter === 'FEATURED' && !item.featuredAtCheckout) return false
      if (checkoutFilter === 'HIDDEN' && item.featuredAtCheckout) return false
      return true
    })
  }, [tabOfferings, searchQuery, checkoutFilter])

  // Toggle Featured At Checkout
  const handleToggleFeatured = async (offering: OfferingItem) => {
    const newFeatured = !offering.featuredAtCheckout
    // Optimistic cache update
    queryClient.setQueryData<{ data: OfferingItem[] }>(['offerings-catalog', statusFilter], (old) => {
      if (!old?.data) return old
      return {
        ...old,
        data: old.data.map((o: OfferingItem) =>
          o.id === offering.id ? { ...o, featuredAtCheckout: newFeatured } : o
        ),
      }
    })

    try {
      const res = await fetch(`/api/offerings/${offering.id}`, {
        method: 'PATCH',
        headers: offeringHeaders(),
        body: JSON.stringify({ featuredAtCheckout: newFeatured, expectedVersion: offering.version }),
      })
      if (!res.ok) throw new Error('Failed to update')
      queryClient.invalidateQueries({ queryKey: ['offerings-catalog'] })
      showToast(
        newFeatured
          ? (isEn ? `"${offering.name}" is now featured at checkout` : `Đã hiển thị "${offering.name}" tại trang thanh toán`)
          : (isEn ? `"${offering.name}" is hidden from checkout` : `Đã ẩn "${offering.name}" khỏi trang thanh toán`)
      )
    } catch {
      queryClient.invalidateQueries({ queryKey: ['offerings-catalog'] })
      showToast(isEn ? 'Failed to update checkout visibility' : 'Cập nhật thất bại, vui lòng thử lại')
    }
  }

  // Duplicate Offering
  const handleDuplicate = async (offering: OfferingItem) => {
    try {
      const res = await fetch(`/api/offerings/${offering.id}/duplicate`, {
        method: 'POST',
        headers: offeringHeaders(),
        body: JSON.stringify({ expectedVersion: offering.version }),
      })
      if (!res.ok) throw new Error('Failed to duplicate')
      const json = await res.json()
      queryClient.invalidateQueries({ queryKey: ['offerings-catalog'] })
      showToast(
        isEn
          ? `Duplicated "${offering.name}" to "${json.data?.name || 'Copy'}"`
          : `Đã nhân bản "${offering.name}" thành công`
      )
    } catch {
      showToast(isEn ? 'Failed to duplicate plan' : 'Không thể nhân bản gói này')
    }
  }

  // Toggle Disable / Enable status
  const handleToggleStatus = async (offering: OfferingItem) => {
    const nextStatus = offering.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE'
    try {
      const res = await fetch(`/api/offerings/${offering.id}`, {
        method: 'PATCH',
        headers: offeringHeaders(),
        body: JSON.stringify({ status: nextStatus, expectedVersion: offering.version }),
      })
      if (!res.ok) throw new Error('Failed to update status')
      queryClient.invalidateQueries({ queryKey: ['offerings-catalog'] })
      showToast(
        nextStatus === 'ACTIVE'
          ? (isEn ? `Plan "${offering.name}" enabled` : `Đã kích hoạt lại "${offering.name}"`)
          : (isEn ? `Plan "${offering.name}" disabled` : `Đã tạm ngưng "${offering.name}"`)
      )
    } catch {
      showToast(isEn ? 'Failed to change status' : 'Lỗi khi cập nhật trạng thái')
    }
  }

  // Delete / Archive Offering
  const handleConfirmDelete = async () => {
    if (!deleteOffering) return
    try {
      const res = await fetch(`/api/offerings/${deleteOffering.id}`, {
        method: 'DELETE',
        headers: offeringHeaders(),
        body: JSON.stringify({ expectedVersion: deleteOffering.version }),
      })
      if (!res.ok) throw new Error('Failed to delete')
      queryClient.invalidateQueries({ queryKey: ['offerings-catalog'] })
      showToast(isEn ? `Deleted "${deleteOffering.name}"` : `Đã xoá "${deleteOffering.name}"`)
      setDeleteOffering(null)
    } catch {
      showToast(isEn ? 'Failed to delete plan' : 'Xoá gói thất bại')
    }
  }

  // Move order up / down
  const handleMoveOrder = async (offering: OfferingItem, direction: 'up' | 'down') => {
    const index = filteredOfferings.findIndex((o) => o.id === offering.id)
    if (index < 0) return
    const targetIndex = direction === 'up' ? index - 1 : index + 1
    if (targetIndex < 0 || targetIndex >= filteredOfferings.length) return

    const targetOffering = filteredOfferings[targetIndex]
    if (!targetOffering) return
    const currentOrder = offering.sortOrder ?? index
    const targetOrder = targetOffering.sortOrder ?? targetIndex

    // Swap sortOrder
    try {
      await Promise.all([
        fetch(`/api/offerings/${offering.id}`, {
          method: 'PATCH',
          headers: offeringHeaders(),
          body: JSON.stringify({ sortOrder: targetOrder, expectedVersion: offering.version }),
        }),
        fetch(`/api/offerings/${targetOffering.id}`, {
          method: 'PATCH',
          headers: offeringHeaders(),
          body: JSON.stringify({ sortOrder: currentOrder, expectedVersion: targetOffering.version }),
        }),
      ])
      queryClient.invalidateQueries({ queryKey: ['offerings-catalog'] })
    } catch {
      showToast(isEn ? 'Failed to save order' : 'Không thể lưu thứ tự')
    }
  }

  // Export to CSV
  const handleExportCSV = () => {
    const headers = ['Name', 'Type', 'Status', 'Active Members', 'Price', 'Currency', 'Featured At Checkout', 'Tags']
    const rows = filteredOfferings.map((o) => {
      const price = o.prices?.find((p) => p.status === 'ACTIVE')?.amount || ''
      const currency = o.prices?.find((p) => p.status === 'ACTIVE')?.currency || 'VND'
      return [
        `"${o.name.replace(/"/g, '""')}"`,
        `"${o.type}"`,
        `"${o.status}"`,
        o.activeHoldersCount ?? 0,
        price,
        currency,
        o.featuredAtCheckout ? 'Yes' : 'No',
        `"${(o.tags || []).join(', ')}"`,
      ]
    })
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `stuvin_${activeTab.toLowerCase()}_${new Date().toISOString().slice(0, 10)}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  const searchPlaceholder =
    activeTab === 'SUBSCRIPTIONS'
      ? isEn ? 'Search subscriptions...' : 'Tìm kiếm gói đăng ký...'
      : activeTab === 'PACKAGES'
      ? isEn ? 'Search packages...' : 'Tìm kiếm gói thẻ tập...'
      : activeTab === 'GIFT_CARDS'
      ? isEn ? 'Search gift cards...' : 'Tìm kiếm thẻ quà tặng...'
      : isEn ? 'Search on-demand subscriptions...' : 'Tìm kiếm gói xem video...'

  return (
    <div className="min-h-screen bg-slate-50/60 dark:bg-slate-950 p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white dark:bg-white dark:text-slate-900 px-4 py-2.5 rounded-lg shadow-xl text-sm font-medium flex items-center gap-2 border border-slate-700 animate-in fade-in slide-in-from-bottom-3 duration-200">
          <Check size={18} className="text-emerald-400 dark:text-emerald-600 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* ─── PAGE HEADER (STUVIN EXACT) ─────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            {isEn ? 'Subscriptions and packs' : 'Gói Hội viên & Gói tập'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isEn
              ? 'Manage memberships, class packages, video access, and public checkout display'
              : 'Quản lý gói hội viên định kỳ, gói số buổi, video theo yêu cầu và cài đặt hiển thị'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          {canReadNetworkPasses && <Link href="/memberships/network" className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 sm:flex-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
            <ShareNetwork size={16} aria-hidden />{isEn ? 'Network passes' : 'Thẻ liên studio'}
          </Link>}
          {/* Button 1: New Sale */}
          <button
            type="button"
            onClick={() => {
              setSellOfferingId(undefined)
              setSellModalOpen(true)
            }}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-750 rounded-lg text-sm font-medium shadow-sm transition active:scale-[0.98]"
          >
            <Tag size={16} weight="bold" className="text-slate-500 dark:text-slate-400" />
            <span>{isEn ? 'New sale' : 'Bán mới'}</span>
          </button>

          {/* Button 2: + Create Dropdown */}
          <div className="relative flex-1 sm:flex-none">
            <button
              type="button"
              onClick={() => setShowCreateDropdown(!showCreateDropdown)}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#6366F1] hover:bg-[#5558E6] text-white rounded-lg text-sm font-medium shadow-sm transition active:scale-[0.98]"
            >
              <Plus size={16} weight="bold" />
              <span>{isEn ? 'Create' : 'Tạo mới'}</span>
              <CaretDown size={14} weight="bold" className={`transition-transform duration-150 ${showCreateDropdown ? 'rotate-180' : ''}`} />
            </button>

            {showCreateDropdown && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setShowCreateDropdown(false)} />
                <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-800 py-1.5 z-30 animate-in fade-in duration-100">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreateDropdown(false)
                      setCreateDefaultType('SUBSCRIPTIONS')
                      setCreateModalOpen(true)
                    }}
                    className="w-full text-left px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 transition"
                  >
                    <Plus size={15} className="text-[#6366F1]" weight="bold" />
                    <span>{isEn ? 'Add new subscription' : 'Thêm gói đăng ký mới'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreateDropdown(false)
                      setCreateDefaultType('PACKAGES')
                      setCreateModalOpen(true)
                    }}
                    className="w-full text-left px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 transition"
                  >
                    <Plus size={15} className="text-[#6366F1]" weight="bold" />
                    <span>{isEn ? 'Add new package' : 'Thêm gói thẻ tập mới'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreateDropdown(false)
                      setCreateDefaultType('ON_DEMAND')
                      setCreateModalOpen(true)
                    }}
                    className="w-full text-left px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 transition"
                  >
                    <Plus size={15} className="text-[#6366F1]" weight="bold" />
                    <span>{isEn ? 'Add new on-demand subscription' : 'Thêm gói video xem theo yêu cầu'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreateDropdown(false)
                      setCreateDefaultType('GIFT_CARDS')
                      setCreateModalOpen(true)
                    }}
                    className="w-full text-left px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 transition"
                  >
                    <Plus size={15} className="text-[#6366F1]" weight="bold" />
                    <span>{isEn ? 'Add new gift card' : 'Thêm thẻ quà tặng mới'}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ─── NOTE ALERT BANNER (STUVIN EXACT) ─────────────────────────────── */}
      {showNoteBanner && (
        <div className="bg-[#FEF8ED] dark:bg-amber-950/20 border border-[#F6E0B5] dark:border-amber-800/40 rounded-xl px-4 py-3.5 flex items-start justify-between gap-3 text-[#7B4D12] dark:text-amber-200 text-sm shadow-xs transition">
          <div className="flex items-start gap-3">
            <Info size={19} weight="bold" className="text-[#B47820] dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="leading-relaxed text-[13.5px]">
              <strong className="font-semibold">{isEn ? 'Note: ' : 'Lưu ý: '}</strong>
              {isEn
                ? 'Subscriptions are recurring memberships, packages are fixed number of uses/credits packs, on-demand subscriptions are memberships for on-demand content only. If a customer doesn\'t have an account, a password will be automatically generated and sent to them upon purchase.'
                : 'Subscriptions là gói hội viên gia hạn định kỳ, packages là gói số buổi/credit cố định, on-demand subscriptions là gói truy cập kho video. Nếu khách hàng chưa có tài khoản, mật khẩu sẽ được tự động tạo và gửi cho họ ngay sau khi thanh toán.'}
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismissNote}
            aria-label="Dismiss note"
            className="text-[#B47820] hover:text-[#7B4D12] dark:text-amber-400 dark:hover:text-amber-200 p-1 rounded-md hover:bg-amber-100/60 dark:hover:bg-amber-900/40 transition shrink-0"
          >
            <X size={16} weight="bold" />
          </button>
        </div>
      )}

      {/* ─── MAIN CARD CONTAINER ─────────────────────────────────────────── */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        {/* TABS ROW (STUVIN EXACT) */}
        <div className="border-b border-slate-200 dark:border-slate-800 px-6 pt-2 flex items-center justify-between">
          <div className="flex items-center gap-8 -mb-px">
            <button
              type="button"
              onClick={() => handleTabChange('SUBSCRIPTIONS')}
              className={`pb-3.5 text-sm font-medium transition cursor-pointer relative ${
                activeTab === 'SUBSCRIPTIONS'
                  ? 'text-[#6366F1] font-semibold border-b-2 border-[#6366F1]'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 border-b-2 border-transparent'
              }`}
            >
              {isEn ? 'Subscriptions' : 'Gói định kỳ (Subscriptions)'}
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('PACKAGES')}
              className={`pb-3.5 text-sm font-medium transition cursor-pointer relative ${
                activeTab === 'PACKAGES'
                  ? 'text-[#6366F1] font-semibold border-b-2 border-[#6366F1]'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 border-b-2 border-transparent'
              }`}
            >
              {isEn ? 'Packages' : 'Gói thẻ tập (Packages)'}
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('ON_DEMAND')}
              className={`pb-3.5 text-sm font-medium transition cursor-pointer relative ${
                activeTab === 'ON_DEMAND'
                  ? 'text-[#6366F1] font-semibold border-b-2 border-[#6366F1]'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 border-b-2 border-transparent'
              }`}
            >
              {isEn ? 'On-demand subscriptions' : 'Video theo yêu cầu (On-demand)'}
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('GIFT_CARDS')}
              className={`pb-3.5 text-sm font-medium transition cursor-pointer relative ${
                activeTab === 'GIFT_CARDS'
                  ? 'text-[#6366F1] font-semibold border-b-2 border-[#6366F1]'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 border-b-2 border-transparent'
              }`}
            >
              {isEn ? 'Gift cards' : 'Thẻ quà tặng (Gift cards)'}
            </button>
          </div>

          {/* + Add new contextual button */}
          <button
            type="button"
            onClick={() => {
              setCreateDefaultType(activeTab)
              setCreateModalOpen(true)
            }}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-[#6366F1] border border-[#6366F1] rounded-lg hover:bg-[#6366F1]/10 transition"
          >
            <Plus size={15} weight="bold" />
            <span>{isEn ? '+ Add new' : '+ Thêm mới'}</span>
          </button>
        </div>

        {/* TOOLBAR & SEARCH (STUVIN EXACT) */}
        <div className="px-6 py-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800/60 bg-white dark:bg-slate-900">
          {/* Search Box */}
          <div className="relative flex-1 max-w-md">
            <MagnifyingGlass
              size={17}
              weight="bold"
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full pl-10 pr-4 py-2 bg-slate-50/80 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#6366F1]/30 focus:border-[#6366F1] transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X size={14} weight="bold" />
              </button>
            )}
          </div>

          {/* Actions: Edit order, Options, Filters */}
          <div className="flex items-center gap-2.5 self-end md:self-auto">
            {/* Edit order toggle */}
            <button
              type="button"
              onClick={() => setIsEditingOrder(!isEditingOrder)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 border rounded-lg text-sm font-medium transition ${
                isEditingOrder
                  ? 'bg-[#6366F1] text-white border-[#6366F1]'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-750'
              }`}
            >
              <ArrowsDownUp size={15} weight="bold" />
              <span>{isEditingOrder ? (isEn ? 'Done ordering' : 'Xong') : (isEn ? 'Edit order' : 'Sắp xếp thứ tự')}</span>
            </button>

            {/* Options Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowOptionsDropdown(!showOptionsDropdown)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-750 rounded-lg text-sm font-medium transition"
              >
                <SlidersHorizontal size={15} weight="bold" />
                <span>{isEn ? 'Options' : 'Tùy chọn'}</span>
                <CaretDown size={13} weight="bold" />
              </button>

              {showOptionsDropdown && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setShowOptionsDropdown(false)} />
                  <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-800 py-1 z-30">
                    <button
                      type="button"
                      onClick={() => {
                        setShowOptionsDropdown(false)
                        handleExportCSV()
                      }}
                      className="w-full text-left px-4 py-2.5 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                    >
                      <DownloadSimple size={16} />
                      <span>{isEn ? 'Export to CSV' : 'Xuất dữ liệu CSV'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowOptionsDropdown(false)
                        setStatusFilter(statusFilter === 'ALL' ? 'ACTIVE' : 'ALL')
                      }}
                      className="w-full text-left px-4 py-2.5 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                    >
                      <Eye size={16} />
                      <span>{statusFilter === 'ALL' ? (isEn ? 'Hide archived plans' : 'Ẩn các gói đã ngưng') : (isEn ? 'Show archived plans' : 'Hiện các gói đã ngưng')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowOptionsDropdown(false)
                        refetch()
                      }}
                      className="w-full text-left px-4 py-2.5 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                    >
                      <SpinnerGap size={16} />
                      <span>{isEn ? 'Refresh catalog' : 'Tải lại danh mục'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Filters Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowFiltersDropdown(!showFiltersDropdown)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 border rounded-lg text-sm font-medium transition ${
                  checkoutFilter !== 'ALL' || statusFilter !== 'ACTIVE'
                    ? 'bg-[#6366F1]/10 text-[#6366F1] border-[#6366F1]'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-750'
                }`}
              >
                <Funnel size={15} weight="bold" />
                <span>{isEn ? 'Filters' : 'Bộ lọc'}</span>
              </button>

              {showFiltersDropdown && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setShowFiltersDropdown(false)} />
                  <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-800 p-3 z-30 space-y-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                        {isEn ? 'Status' : 'Trạng thái'}
                      </div>
                      <div className="space-y-1">
                        {(['ACTIVE', 'ALL', 'ARCHIVED'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setStatusFilter(st)}
                            className={`w-full text-left px-3 py-1.5 text-xs rounded-lg flex items-center justify-between ${
                              statusFilter === st
                                ? 'bg-[#6366F1] text-white font-medium'
                                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span>
                              {st === 'ACTIVE'
                                ? (isEn ? 'Active only' : 'Đang hoạt động')
                                : st === 'ALL'
                                ? (isEn ? 'All statuses' : 'Tất cả trạng thái')
                                : (isEn ? 'Archived only' : 'Đã lưu trữ')}
                            </span>
                            {statusFilter === st && <Check size={14} weight="bold" />}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="border-t border-slate-100 dark:border-slate-800 pt-2">
                      <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                        {isEn ? 'Checkout display' : 'Hiển thị trang thanh toán'}
                      </div>
                      <div className="space-y-1">
                        {(['ALL', 'FEATURED', 'HIDDEN'] as const).map((cf) => (
                          <button
                            key={cf}
                            type="button"
                            onClick={() => setCheckoutFilter(cf)}
                            className={`w-full text-left px-3 py-1.5 text-xs rounded-lg flex items-center justify-between ${
                              checkoutFilter === cf
                                ? 'bg-[#6366F1] text-white font-medium'
                                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span>
                              {cf === 'ALL'
                                ? (isEn ? 'All items' : 'Tất cả')
                                : cf === 'FEATURED'
                                ? (isEn ? 'Featured only' : 'Chỉ gói nổi bật')
                                : (isEn ? 'Hidden from checkout' : 'Bị ẩn khỏi thanh toán')}
                            </span>
                            {checkoutFilter === cf && <Check size={14} weight="bold" />}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* ─── TABLE VIEW (STUVIN EXACT) ──────────────────────────────────── */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11.5px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-6">{isEn ? 'Name' : 'Tên gói'}</th>
                <th className="py-3 px-6 w-32 text-center">{isEn ? 'Active' : 'Số hội viên'}</th>
                <th className="py-3 px-6 w-48 text-center">{isEn ? 'Featured at checkout' : 'Nổi bật tại trang bán'}</th>
                <th className="py-3 px-6 w-16 text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading ? (
                <tr>
                  <td colSpan={4} className="py-16 text-center text-slate-400">
                    <SpinnerGap size={24} className="animate-spin inline-block mr-2" />
                    <span>{isEn ? 'Loading offerings...' : 'Đang tải danh sách...'}</span>
                  </td>
                </tr>
              ) : filteredOfferings.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-16 text-center">
                    <div className="max-w-sm mx-auto space-y-3">
                      <div className="w-12 h-12 bg-slate-100 dark:bg-slate-800 text-slate-400 rounded-full flex items-center justify-center mx-auto">
                        <Tag size={24} />
                      </div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {isEn ? 'No offerings found' : 'Chưa có gói dịch vụ nào'}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isEn
                          ? 'Get started by creating your first subscription or package.'
                          : 'Bắt đầu bằng cách tạo gói hội viên hoặc gói thẻ tập đầu tiên.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setCreateDefaultType(activeTab)
                          setCreateModalOpen(true)
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#6366F1] hover:bg-[#5558E6] text-white rounded-lg text-sm font-medium shadow-sm transition"
                      >
                        <Plus size={16} weight="bold" />
                        <span>{isEn ? 'Create plan' : 'Tạo gói ngay'}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredOfferings.map((offering, idx) => (
                  <OfferingRow
                    key={offering.id}
                    offering={offering}
                    isEn={isEn}
                    isEditingOrder={isEditingOrder}
                    canMoveUp={idx > 0}
                    canMoveDown={idx < filteredOfferings.length - 1}
                    onMoveUp={() => handleMoveOrder(offering, 'up')}
                    onMoveDown={() => handleMoveOrder(offering, 'down')}
                    onToggleFeatured={() => handleToggleFeatured(offering)}
                    onEdit={() => setEditingOffering(offering)}
                    onEditTags={() => setTagsModalOffering(offering)}
                    onShare={() => setShareModalOffering(offering)}
                    onDuplicate={() => handleDuplicate(offering)}
                    onSell={() => {
                      setSellOfferingId(offering.id)
                      setSellModalOpen(true)
                    }}
                    onToggleStatus={() => handleToggleStatus(offering)}
                    onDelete={() => setDeleteOffering(offering)}
                    onClickActiveCount={() => setActiveEntitlementsOffering(offering)}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ─── MODAL 1: CREATE OR EDIT OFFERING ─────────────────────────────── */}
      {(createModalOpen || editingOffering) && (
        <CreateEditOfferingModal
          isOpen={true}
          isEn={isEn}
          defaultType={createDefaultType}
          initialData={editingOffering}
          onClose={() => {
            setCreateModalOpen(false)
            setEditingOffering(null)
          }}
          onSuccess={(saved) => {
            setCreateModalOpen(false)
            setEditingOffering(null)
            queryClient.invalidateQueries({ queryKey: ['offerings-catalog'] })
            showToast(
              isEn
                ? `Plan "${saved.name}" saved successfully`
                : `Đã lưu gói "${saved.name}" thành công`
            )
          }}
        />
      )}

      {/* ─── MODAL 2: EDIT TAGS ───────────────────────────────────────────── */}
      {tagsModalOffering && (
        <EditTagsModal
          isOpen={true}
          isEn={isEn}
          offering={tagsModalOffering}
          onClose={() => setTagsModalOffering(null)}
          onSuccess={() => {
            queryClient.invalidateQueries({ queryKey: ['offerings-catalog'] })
            showToast(isEn ? 'Tags updated' : 'Đã cập nhật nhãn')
            setTagsModalOffering(null)
          }}
        />
      )}

      {/* ─── MODAL 3: SHARE WITH ANOTHER HOST ────────────────────────────── */}
      {shareModalOffering && (
        <ShareOfferingModal
          isOpen={true}
          isEn={isEn}
          offering={shareModalOffering}
          onClose={() => setShareModalOffering(null)}
          onSuccess={() => {
            queryClient.invalidateQueries({ queryKey: ['offerings-catalog'] })
            showToast(isEn ? 'Sharing settings updated' : 'Đã cập nhật chia sẻ mạng lưới')
            setShareModalOffering(null)
          }}
        />
      )}

      {/* ─── MODAL 4: DELETE CONFIRMATION ─────────────────────────────────── */}
      {deleteOffering && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-xl shadow-2xl max-w-md w-full p-6 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="w-11 h-11 bg-rose-50 dark:bg-rose-950/40 text-rose-600 rounded-full flex items-center justify-center">
              <Trash size={22} weight="bold" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                {isEn ? 'Delete offering?' : 'Xoá gói dịch vụ?'}
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {isEn
                  ? `Are you sure you want to delete "${deleteOffering.name}"? Active subscribers will retain their current period, but new sales will be discontinued.`
                  : `Bạn có chắc chắn muốn xoá "${deleteOffering.name}"? Các học viên đang sở hữu vẫn giữ quyền lợi hiện tại, nhưng gói sẽ không còn bán nữa.`}
              </p>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteOffering(null)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-sm font-medium shadow-sm transition"
              >
                {isEn ? 'Delete plan' : 'Xoá gói'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── MODAL 5: SELL / GRANT MEMBERSHIP ────────────────────────────── */}
      <GrantMembershipModal
        isOpen={sellModalOpen}
        {...(sellOfferingId ? { defaultOfferingId: sellOfferingId } : {})}
        onClose={() => setSellModalOpen(false)}
        onSuccess={() => {
          setSellModalOpen(false)
          queryClient.invalidateQueries({ queryKey: ['offerings-catalog'] })
          showToast(isEn ? 'Membership pass granted/sold successfully' : 'Đã cấp/bán thẻ tập thành công')
        }}
      />

      {/* ─── DRAWER: ACTIVE ENTITLEMENTS VIEW ─────────────────────────────── */}
      {activeEntitlementsOffering && (
        <ActiveHoldersDrawer
          isOpen={true}
          isEn={isEn}
          offering={activeEntitlementsOffering}
          onClose={() => setActiveEntitlementsOffering(null)}
          onFreeze={(ent) => setFreezeEntitlement(ent)}
          onAdjustCredits={(ent) => setAdjustEntitlement(ent)}
          onViewDetails={(id) => setSheetEntitlementId(id)}
        />
      )}

      {/* Freeze Modal */}
      {freezeEntitlement && (
        <FreezeModal
          isOpen={true}
          entitlement={freezeEntitlement}
          onClose={() => setFreezeEntitlement(null)}
          onSuccess={() => {
            setFreezeEntitlement(null)
            queryClient.invalidateQueries({ queryKey: ['offerings-catalog'] })
            queryClient.invalidateQueries({ queryKey: ['active-holders-list'] })
            showToast(isEn ? 'Membership paused/frozen' : 'Đã bảo lưu thẻ tập')
          }}
        />
      )}

      {/* Adjust Credits Modal */}
      {adjustEntitlement && (
        <AdjustCreditsModal
          isOpen={true}
          entitlement={adjustEntitlement}
          onClose={() => setAdjustEntitlement(null)}
          onSuccess={() => {
            setAdjustEntitlement(null)
            queryClient.invalidateQueries({ queryKey: ['offerings-catalog'] })
            queryClient.invalidateQueries({ queryKey: ['active-holders-list'] })
            showToast(isEn ? 'Credits adjusted' : 'Đã điều chỉnh buổi tập')
          }}
        />
      )}

      {/* Entitlement Detail Sheet */}
      {sheetEntitlementId && (
        <EntitlementDetailSheet
          isOpen={true}
          entitlementId={sheetEntitlementId}
          onClose={() => setSheetEntitlementId(null)}
          onOpenFreeze={(entitlement) => setFreezeEntitlement({
            id: entitlement.id,
            validUntil: entitlement.validUntil ?? null,
            remainingCredits: entitlement.remainingCredits ?? null,
            offering: { name: entitlement.offering.name, type: entitlement.offering.type },
            student: {
              fullName: entitlement.student.fullName,
              avatarUrl: entitlement.student.avatarUrl ?? null,
              phone: entitlement.student.phone ?? null,
            },
          })}
          onOpenAdjustCredits={(entitlement) => setAdjustEntitlement({
            id: entitlement.id,
            remainingCredits: entitlement.remainingCredits ?? null,
            offering: { name: entitlement.offering.name, type: entitlement.offering.type },
            student: { fullName: entitlement.student.fullName },
          })}
          onOpenUnfreeze={async (freezeId) => {
            if (!sheetEntitlementId) return
            try {
              const response = await fetch(`/api/entitlements/${sheetEntitlementId}/freeze/${freezeId}`, { method: 'DELETE' })
              if (!response.ok) throw new Error('Unable to resume membership')
              await queryClient.invalidateQueries({ queryKey: ['entitlement-detail', sheetEntitlementId] })
              await queryClient.invalidateQueries({ queryKey: ['active-holders-list'] })
              showToast(isEn ? 'Membership resumed' : 'Đã tiếp tục thẻ tập')
            } catch {
              showToast(isEn ? 'Unable to resume membership' : 'Không thể tiếp tục thẻ tập')
            }
          }}
        />
      )}
    </div>
  )
}

// ─── COMPONENT: OFFERING ROW (STUVIN EXACT) ─────────────────────────────────

interface OfferingRowProps {
  offering: OfferingItem
  isEn: boolean
  isEditingOrder: boolean
  canMoveUp: boolean
  canMoveDown: boolean
  onMoveUp: () => void
  onMoveDown: () => void
  onToggleFeatured: () => void
  onEdit: () => void
  onEditTags: () => void
  onShare: () => void
  onDuplicate: () => void
  onSell: () => void
  onToggleStatus: () => void
  onDelete: () => void
  onClickActiveCount: () => void
}

function OfferingRow({
  offering,
  isEn,
  isEditingOrder,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  onToggleFeatured,
  onEdit,
  onEditTags,
  onShare,
  onDuplicate,
  onSell,
  onToggleStatus,
  onDelete,
  onClickActiveCount,
}: OfferingRowProps) {
  const [menuOpen, setMenuOpen] = useState(false)

  // Active price
  const activePrice = currentOfferingPrice(offering.prices)
  const formattedPrice = activePrice ? formatMoney(activePrice.amount, activePrice.currency, isEn ? 'en' : 'vi') : null

  const activeCount = offering.activeHoldersCount ?? offering.activeMembersCount ?? 0

  return (
    <tr className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition group">
      {/* 1. Name */}
      <td className="py-4 px-6">
        <div className="flex items-center gap-3">
          {/* Reorder arrows if in edit order mode */}
          {isEditingOrder && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={!canMoveUp}
                onClick={onMoveUp}
                className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-20 transition"
              >
                <CaretUp size={16} weight="bold" />
              </button>
              <button
                type="button"
                disabled={!canMoveDown}
                onClick={onMoveDown}
                className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-20 transition"
              >
                <CaretDown size={16} weight="bold" />
              </button>
            </div>
          )}

          <div>
            <button
              type="button"
              onClick={onEdit}
              className="font-medium text-slate-900 dark:text-slate-100 text-[14px] hover:text-[#6366F1] dark:hover:text-[#818cf8] text-left transition"
            >
              {offering.name}
            </button>

            <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {formattedPrice && <span>{formattedPrice}</span>}
              {offering.creditsPerPeriod && (
                <span>• {offering.creditsPerPeriod} {isEn ? 'credits' : 'buổi'}</span>
              )}
              {offering.status === 'ARCHIVED' && (
                <span className="px-1.5 py-0.5 rounded text-[10.5px] bg-slate-100 dark:bg-slate-800 text-slate-500 font-medium">
                  {isEn ? 'Archived' : 'Đã lưu trữ'}
                </span>
              )}
            </div>

            {/* Tags Pills */}
            {offering.tags && offering.tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                {offering.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/40"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </td>

      {/* 2. Active count */}
      <td className="py-4 px-6 text-center">
        <button
          type="button"
          onClick={onClickActiveCount}
          className="inline-flex items-center justify-center min-w-8 px-2.5 py-1 rounded-md text-sm font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-[#6366F1] transition cursor-pointer"
        >
          {activeCount}
        </button>
      </td>

      {/* 3. Featured at checkout (IOS / STUVIN STYLE TOGGLE SWITCH) */}
      <td className="py-4 px-6 text-center">
        <button
          type="button"
          role="switch"
          aria-label={isEn ? `Feature ${offering.name} at checkout` : `Hiển thị ${offering.name} tại trang thanh toán`}
          aria-checked={offering.featuredAtCheckout}
          onClick={onToggleFeatured}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#22C55E]/40 ${
            offering.featuredAtCheckout
              ? 'bg-[#22C55E]'
              : 'bg-slate-300 dark:bg-slate-700'
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
              offering.featuredAtCheckout ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </td>

      {/* 4. Action Menu ⋮ (STUVIN EXACT - 8 ITEMS) */}
      <td className="py-4 px-6 text-right relative">
        <div className="inline-block text-left">
          <button
            type="button"
            onClick={() => setMenuOpen(!menuOpen)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <DotsThreeVertical size={18} weight="bold" />
          </button>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 mt-1 w-56 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-800 py-1.5 z-40 text-left text-sm divide-y divide-slate-100 dark:divide-slate-800/80 animate-in fade-in duration-100">
                {/* Group 1 */}
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false)
                      onEdit()
                    }}
                    className="w-full px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-3 transition"
                  >
                    <PencilSimple size={16} className="text-slate-400" />
                    <span>{isEn ? 'Edit' : 'Chỉnh sửa'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false)
                      onEditTags()
                    }}
                    className="w-full px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-3 transition"
                  >
                    <Tag size={16} className="text-slate-400" />
                    <span>{isEn ? 'Edit tags' : 'Chỉnh sửa nhãn (tags)'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false)
                      onShare()
                    }}
                    className="w-full px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-3 transition"
                  >
                    <ShareNetwork size={16} className="text-slate-400" />
                    <span>{isEn ? 'Share with another host' : 'Chia sẻ với studio đối tác'}</span>
                  </button>
                </div>

                {/* Group 2 */}
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false)
                      onDuplicate()
                    }}
                    className="w-full px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-3 transition"
                  >
                    <Copy size={16} className="text-slate-400" />
                    <span>{isEn ? 'Duplicate' : 'Nhân bản (Duplicate)'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false)
                      onSell()
                    }}
                    className="w-full px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-3 transition"
                  >
                    <CreditCard size={16} className="text-slate-400" />
                    <span>{isEn ? 'Sell' : 'Bán / Cấp thẻ'}</span>
                  </button>

                  <a
                    href={`/checkout?offeringId=${offering.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMenuOpen(false)}
                    className="w-full px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-3 transition"
                  >
                    <ArrowSquareOut size={16} className="text-slate-400" />
                    <span>{isEn ? 'Open purchase page' : 'Mở trang mua thẻ'}</span>
                  </a>
                </div>

                {/* Group 3 */}
                <div className="py-1">
                  {offering.status !== 'ARCHIVED' && <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false)
                      onToggleStatus()
                    }}
                    className="w-full px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-3 transition"
                  >
                    {offering.status === 'ACTIVE' ? (
                      <>
                        <EyeSlash size={16} className="text-slate-400" />
                        <span>{isEn ? 'Archive' : 'Lưu trữ'}</span>
                      </>
                    ) : (
                      <>
                        <Eye size={16} className="text-emerald-500" />
                        <span>{isEn ? 'Publish' : 'Mở bán'}</span>
                      </>
                    )}
                  </button>}

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false)
                      onDelete()
                    }}
                    className="w-full px-4 py-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-3 transition"
                  >
                    <Trash size={16} className="text-rose-600" />
                    <span>{isEn ? 'Delete' : 'Xoá gói'}</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </td>
    </tr>
  )
}

// ─── MODAL: CREATE OR EDIT OFFERING ──────────────────────────────────────────

interface CreateEditOfferingModalProps {
  isOpen: boolean
  isEn: boolean
  defaultType: MembershipTab
  initialData?: OfferingItem | null
  onClose: () => void
  onSuccess: (offering: OfferingItem) => void
}

function CreateEditOfferingModal({
  isEn,
  defaultType,
  initialData,
  onClose,
  onSuccess,
}: CreateEditOfferingModalProps) {
  const offeringHeaders = useOfferingRequestHeaders()
  const dialogRef = useRef<HTMLDialogElement>(null)
  useEffect(() => { const node = dialogRef.current; node?.showModal(); return () => node?.close() }, [])
  const isEditing = !!initialData
  const currencyOptions = useMemo(() => getCurrencyOptions(isEn ? 'en' : 'vi').all, [isEn])

  const [name, setName] = useState(initialData?.name || '')
  const [description, setDescription] = useState(initialData?.description || '')
  const [type, setType] = useState<string>(
    initialData?.type ||
      (defaultType === 'SUBSCRIPTIONS'
        ? 'MEMBERSHIP'
        : defaultType === 'PACKAGES'
        ? 'CREDIT_PACK'
        : defaultType === 'GIFT_CARDS'
        ? 'GIFT_MEMBERSHIP'
        : 'BUNDLE_PACKAGE')
  )

  const activePrice = currentOfferingPrice(initialData?.prices)
  const [price, setPrice] = useState<string>(activePrice ? String(activePrice.amount) : '1500000')
  const [currency, setCurrency] = useState(activePrice?.currency || 'VND')
  const [featuredAtCheckout, setFeaturedAtCheckout] = useState(initialData?.featuredAtCheckout ?? true)
  const [tagInput, setTagInput] = useState(initialData?.tags?.join(', ') || '')
  const [credits, setCredits] = useState<string>(initialData?.creditsPerPeriod ? String(initialData.creditsPerPeriod) : '10')
  const [packExpires, setPackExpires] = useState(Boolean(initialData?.intervalUnit && initialData?.intervalCount))
  const [intervalUnit, setIntervalUnit] = useState<string>(initialData?.intervalUnit || 'MONTH')
  const [intervalCount, setIntervalCount] = useState<string>(initialData?.intervalCount ? String(initialData.intervalCount) : '1')
  const [isAllLocations] = useState(initialData?.isAllLocations ?? true)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      setError(isEn ? 'Please enter a name for the plan' : 'Vui lòng nhập tên gói')
      return
    }

    if (!/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/.test(price.trim())) {
      setError(isEn ? 'Enter a valid decimal price without thousands separators.' : 'Nhập giá thập phân hợp lệ, không có dấu phân cách hàng nghìn.')
      return
    }
    const hasTerm = type === 'MEMBERSHIP' || (type === 'CREDIT_PACK' && packExpires)
    if ((type === 'CREDIT_PACK' && (!Number.isInteger(Number(credits)) || Number(credits) < 1))
      || (hasTerm && (!Number.isInteger(Number(intervalCount)) || Number(intervalCount) < 1))) {
      setError(isEn ? 'Credits and duration must be positive whole numbers.' : 'Số buổi và thời hạn phải là số nguyên dương.')
      return
    }
    setLoading(true)
    setError(null)

    const tagsArray = tagInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)

    const payload = {
      name: name.trim(),
      description: description.trim() || null,
      type,
      price: price.trim(),
      ...(initialData ? { expectedVersion: initialData.version } : {}),
      currency,
      featuredAtCheckout,
      tags: tagsArray,
      isAllLocations,
      entitlementType: type === 'CREDIT_PACK' ? 'CREDIT_BASED' : type === 'MEMBERSHIP' ? (initialData?.entitlementType ?? 'TIME_ACCESS') : (initialData?.entitlementType ?? null),
      creditsPerPeriod: type === 'CREDIT_PACK' ? Number(credits) : type === 'MEMBERSHIP' && initialData?.entitlementType === 'CREDIT_BASED' ? initialData.creditsPerPeriod : null,
      intervalUnit: hasTerm ? intervalUnit : null,
      intervalCount: hasTerm ? Number(intervalCount) : null,
    }

    try {
      const url = isEditing ? `/api/offerings/${initialData.id}` : '/api/offerings'
      const method = isEditing ? 'PATCH' : 'POST'
      const res = await fetch(url, {
        method,
        headers: offeringHeaders(),
        body: JSON.stringify(payload),
      })

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        throw new Error(errJson.error || errJson.message || 'Failed to save')
      }

      const json = await res.json()
      onSuccess(json.data)
    } catch (err) {
      setError(err instanceof Error ? err.message : (isEn ? 'Error saving offering' : 'Không thể lưu gói'))
      setLoading(false)
    }
  }

  return (
    <dialog ref={dialogRef} aria-labelledby="catalog-offering-dialog-title"
      onCancel={(event) => { if (loading) event.preventDefault(); else onClose() }}
      className="m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-xl border-0 bg-transparent p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/50 backdrop:backdrop-blur-xs dark:text-white">
      <div className="bg-white dark:bg-slate-900 rounded-xl shadow-2xl max-w-lg w-full p-6 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <h3 id="catalog-offering-dialog-title" className="text-lg font-bold text-slate-900 dark:text-white">
            {isEditing
              ? isEn ? 'Edit Subscription / Package' : 'Chỉnh sửa gói'
              : type === 'MEMBERSHIP'
              ? isEn ? 'Add new subscription' : 'Thêm gói đăng ký mới (Subscription)'
              : type === 'CREDIT_PACK'
              ? isEn ? 'Add new package' : 'Thêm gói thẻ tập mới (Package)'
              : isEn ? 'Add new on-demand subscription' : 'Thêm gói video xem theo yêu cầu'}
          </h3>
          <button
            type="button"
            aria-label={isEn ? 'Close' : 'Đóng'}
            disabled={loading}
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg"
          >
            <X size={18} weight="bold" />
          </button>
        </div>

        {error && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs rounded-lg flex items-center gap-2">
            <WarningCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-sm">
          {/* Plan Name */}
          <div>
            <label htmlFor="catalog-offering-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isEn ? 'Name *' : 'Tên gói *'}
            </label>
            <input id="catalog-offering-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isEn ? 'e.g. one month, 10-Class Package' : 'VD: one month, Thẻ 10 Buổi'}
              className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6366F1]"
            />
          </div>

          {/* Type Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isEn ? 'Type' : 'Phân loại'}
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setType('MEMBERSHIP')}
                className={`py-2 px-2 text-xs rounded-lg border font-medium transition ${
                  type === 'MEMBERSHIP'
                    ? 'bg-[#6366F1] text-white border-[#6366F1]'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {isEn ? 'Subscription' : 'Định kỳ'}
              </button>
              <button
                type="button"
                onClick={() => setType('CREDIT_PACK')}
                className={`py-2 px-2 text-xs rounded-lg border font-medium transition ${
                  type === 'CREDIT_PACK'
                    ? 'bg-[#6366F1] text-white border-[#6366F1]'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {isEn ? 'Class Pack' : 'Gói buổi'}
              </button>
              <button
                type="button"
                onClick={() => setType('BUNDLE_PACKAGE')}
                className={`py-2 px-2 text-xs rounded-lg border font-medium transition ${
                  type === 'BUNDLE_PACKAGE'
                    ? 'bg-[#6366F1] text-white border-[#6366F1]'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {isEn ? 'On-demand' : 'Video'}
              </button>
            </div>
          </div>

          {/* Price & Currency */}
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor="catalog-offering-price" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isEn ? 'Price' : 'Giá tiền'}
              </label>
              <input id="catalog-offering-price"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                maxLength={20}
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6366F1]"
              />
            </div>
            <div>
              <label htmlFor="catalog-offering-currency" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isEn ? 'Currency' : 'Đơn vị'}
              </label>
              <select id="catalog-offering-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6366F1]"
              >
                {!currencyOptions.some(option => option.value === currency) && <option value={currency}>{currency}</option>}
                {currencyOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
          </div>

          {/* Type specific config */}
          {type === 'CREDIT_PACK' && (
            <div>
              <label htmlFor="package-credits" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isEn ? 'Number of Credits / Sessions' : 'Số buổi tập (Credits)'}
              </label>
              <input
                id="package-credits"
                type="number"
                min="1"
                step="1"
                required
                value={credits}
                onChange={(e) => setCredits(e.target.value)}
                className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6366F1]"
              />
            </div>
          )}

          {type === 'CREDIT_PACK' && (
            <div className="space-y-2">
              <label className="flex min-h-11 items-center gap-3 text-sm text-slate-800 dark:text-slate-100">
                <input type="checkbox" checked={packExpires} onChange={(e) => setPackExpires(e.target.checked)} className="h-5 w-5" />
                {isEn ? 'Set an expiry period' : 'Thiết lập thời hạn sử dụng'}
              </label>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {packExpires
                  ? (isEn ? 'The period starts when payment is complete.' : 'Thời hạn bắt đầu khi thanh toán đủ.')
                  : (isEn ? 'Purchased credits do not expire.' : 'Số buổi đã mua không có ngày hết hạn.')}
              </p>
            </div>
          )}

          {(type === 'MEMBERSHIP' || (type === 'CREDIT_PACK' && packExpires)) && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="package-interval-count" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {type === 'CREDIT_PACK' ? (isEn ? 'Validity period' : 'Thời hạn sử dụng') : (isEn ? 'Billing Cadence Count' : 'Khoảng thời gian')}
                </label>
                <input
                  id="package-interval-count"
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={intervalCount}
                  onChange={(e) => setIntervalCount(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6366F1]"
                />
              </div>
              <div>
                <label htmlFor="package-interval-unit" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {type === 'CREDIT_PACK' ? (isEn ? 'Duration unit' : 'Đơn vị thời hạn') : (isEn ? 'Cadence Unit' : 'Chu kỳ')}
                </label>
                <select
                  id="package-interval-unit"
                  value={intervalUnit}
                  onChange={(e) => setIntervalUnit(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6366F1]"
                >
                  <option value="DAY">{isEn ? 'Day(s)' : 'Ngày'}</option>
                  <option value="MONTH">{isEn ? 'Month(s)' : 'Tháng'}</option>
                  <option value="WEEK">{isEn ? 'Week(s)' : 'Tuần'}</option>
                  <option value="YEAR">{isEn ? 'Year(s)' : 'Năm'}</option>
                </select>
              </div>
            </div>
          )}

          {/* Description */}
          <div>
            <label htmlFor="catalog-offering-description" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isEn ? 'Description' : 'Mô tả chi tiết'}
            </label>
            <textarea id="catalog-offering-description"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={isEn ? 'Optional description or perks...' : 'Mô tả quyền lợi gói...'}
              className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6366F1]"
            />
          </div>

          {/* Tags */}
          <div>
            <label htmlFor="catalog-offering-tagInput" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isEn ? 'Tags (comma separated)' : 'Nhãn (phân cách bằng dấu phẩy)'}
            </label>
            <input id="catalog-offering-tagInput"
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="e.g. Popular, VIP, Morning"
              className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6366F1]"
            />
          </div>

          {/* Featured at checkout toggle */}
          <div className="flex items-center justify-between pt-2">
            <div>
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {isEn ? 'Featured at checkout' : 'Hiển thị nổi bật tại trang bán'}
              </div>
              <div className="text-[11px] text-slate-500">
                {isEn ? 'Display this offering on public checkout and student portal' : 'Cho phép học viên tự mua trên web và ứng dụng'}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-label={isEn ? 'Featured at checkout' : 'Hiển thị tại trang thanh toán'}
              aria-checked={featuredAtCheckout}
              onClick={() => setFeaturedAtCheckout(!featuredAtCheckout)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                featuredAtCheckout ? 'bg-[#22C55E]' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                  featuredAtCheckout ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Submit buttons */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={loading}
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition"
            >
              {isEn ? 'Cancel' : 'Hủy'}
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 px-5 py-2 bg-[#6366F1] hover:bg-[#5558E6] text-white rounded-lg text-sm font-medium shadow-sm transition disabled:opacity-50"
            >
              {loading && <SpinnerGap size={16} className="animate-spin" />}
              <span>{isEditing ? (isEn ? 'Save changes' : 'Lưu thay đổi') : (isEn ? 'Create plan' : 'Tạo gói')}</span>
            </button>
          </div>
        </form>
      </div>
    </dialog>
  )
}

// ─── MODAL: EDIT TAGS ────────────────────────────────────────────────────────

interface EditTagsModalProps {
  isOpen: boolean
  isEn: boolean
  offering: OfferingItem
  onClose: () => void
  onSuccess: (tags: string[]) => void
}

function EditTagsModal({ isEn, offering, onClose, onSuccess }: EditTagsModalProps) {
  const offeringHeaders = useOfferingRequestHeaders()
  const [tags, setTags] = useState<string[]>(offering.tags || [])
  const [newTag, setNewTag] = useState('')
  const [loading, setLoading] = useState(false)

  const handleAddTag = () => {
    const trimmed = newTag.trim()
    if (trimmed && !tags.includes(trimmed)) {
      setTags([...tags, trimmed])
      setNewTag('')
    }
  }

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((t) => t !== tagToRemove))
  }

  const handleSave = async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/offerings/${offering.id}`, {
        method: 'PATCH',
        headers: offeringHeaders(),
        body: JSON.stringify({ tags, expectedVersion: offering.version }),
      })
      if (!res.ok) throw new Error('Failed to update tags')
      onSuccess(tags)
    } catch {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
      <div className="bg-white dark:bg-slate-900 rounded-xl shadow-2xl max-w-sm w-full p-6 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {isEn ? `Edit tags: ${offering.name}` : `Chỉnh sửa nhãn: ${offering.name}`}
          </h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X size={16} weight="bold" />
          </button>
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleAddTag()
                }
              }}
              placeholder={isEn ? 'Add tag (e.g. Popular)...' : 'Thêm nhãn (VD: VIP)...'}
              className="flex-1 px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={handleAddTag}
              className="px-3 py-1.5 bg-[#6366F1] text-white rounded-lg text-xs font-medium"
            >
              {isEn ? 'Add' : 'Thêm'}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 min-h-12 p-2 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200 dark:border-slate-800">
            {tags.length === 0 ? (
              <span className="text-xs text-slate-400 p-1">{isEn ? 'No tags yet' : 'Chưa có nhãn nào'}</span>
            ) : (
              tags.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200"
                >
                  <span>{t}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(t)}
                    className="hover:text-rose-500"
                  >
                    <X size={12} weight="bold" />
                  </button>
                </span>
              ))
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs border rounded-lg text-slate-600 dark:text-slate-300"
          >
            {isEn ? 'Cancel' : 'Hủy'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={handleSave}
            className="px-4 py-1.5 text-xs bg-[#6366F1] text-white rounded-lg font-medium shadow-sm flex items-center gap-1.5"
          >
            {loading && <SpinnerGap size={14} className="animate-spin" />}
            <span>{isEn ? 'Save tags' : 'Lưu nhãn'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── MODAL: SHARE WITH ANOTHER HOST ──────────────────────────────────────────

interface ShareOfferingModalProps {
  isOpen: boolean
  isEn: boolean
  offering: OfferingItem
  onClose: () => void
  onSuccess: () => void
}

function ShareOfferingModal({ isEn, offering, onClose, onSuccess }: ShareOfferingModalProps) {
  const offeringHeaders = useOfferingRequestHeaders()
  const [isNetworkPass, setIsNetworkPass] = useState(offering.isNetworkPass || false)
  const [networkId, setNetworkId] = useState(offering.networkId || '')
  const [loading, setLoading] = useState(false)

  const handleSave = async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/offerings/${offering.id}`, {
        method: 'PATCH',
        headers: offeringHeaders(),
        body: JSON.stringify({ isNetworkPass, networkId: networkId.trim() || null, expectedVersion: offering.version }),
      })
      if (!res.ok) throw new Error('Failed to update share settings')
      onSuccess()
    } catch {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
      <div className="bg-white dark:bg-slate-900 rounded-xl shadow-2xl max-w-md w-full p-6 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <ShareNetwork size={18} className="text-[#6366F1]" weight="bold" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {isEn ? 'Share with another host' : 'Chia sẻ với studio đối tác'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X size={16} weight="bold" />
          </button>
        </div>

        <p className="text-xs text-slate-500 leading-relaxed">
          {isEn
            ? 'Enable cross-studio network access to let holders of this membership check into partnered locations or host studios.'
            : 'Kích hoạt thẻ liên studio để cho phép hội viên sở hữu gói này điểm danh tập tại các studio đối tác liên kết.'}
        </p>

        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              {isEn ? 'Allow multi-host / partner check-in' : 'Cho phép điểm danh tại studio đối tác'}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={isNetworkPass}
              onClick={() => setIsNetworkPass(!isNetworkPass)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                isNetworkPass ? 'bg-[#22C55E]' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ${
                  isNetworkPass ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {isNetworkPass && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isEn ? 'Partner Studio Network ID / Code' : 'Mã mạng lưới studio liên kết'}
              </label>
              <input
                type="text"
                value={networkId}
                onChange={(e) => setNetworkId(e.target.value)}
                placeholder="e.g. NET-PUSW-PILATES-2026"
                className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs border rounded-lg text-slate-600 dark:text-slate-300"
          >
            {isEn ? 'Cancel' : 'Hủy'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={handleSave}
            className="px-4 py-1.5 text-xs bg-[#6366F1] text-white rounded-lg font-medium shadow-sm flex items-center gap-1.5"
          >
            {loading && <SpinnerGap size={14} className="animate-spin" />}
            <span>{isEn ? 'Save' : 'Lưu cài đặt'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── DRAWER: ACTIVE HOLDERS DRAWER ───────────────────────────────────────────

interface ActiveHoldersDrawerProps {
  isOpen: boolean
  isEn: boolean
  offering: OfferingItem
  onClose: () => void
  onFreeze: (ent: FreezeModalEntitlement) => void
  onAdjustCredits: (ent: AdjustCreditsEntitlement) => void
  onViewDetails: (entitlementId: string) => void
}

function ActiveHoldersDrawer({
  isEn,
  offering,
  onClose,
  onFreeze,
  onAdjustCredits,
  onViewDetails,
}: ActiveHoldersDrawerProps) {
  // Query customers holding this offering
  const { data: entitlements = [], isLoading } = useQuery<EntitlementCustomerItem[]>({
    queryKey: ['active-holders-list', offering.id],
    queryFn: async () => {
      const res = await fetch(`/api/entitlements?offeringId=${offering.id}&status=ACTIVE`)
      if (!res.ok) return []
      const json = await res.json()
      return json.data || json.items || []
    },
  })

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-200 border-l border-slate-200 dark:border-slate-800">
        {/* Header */}
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-xs uppercase font-semibold text-slate-400">
              {isEn ? 'Active Subscribers' : 'Hội viên đang sở hữu'}
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
              {offering.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={20} weight="bold" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {isLoading ? (
            <div className="py-12 text-center text-slate-400">
              <SpinnerGap size={24} className="animate-spin inline-block mr-2" />
              <span>{isEn ? 'Loading active members...' : 'Đang tải danh sách...'}</span>
            </div>
          ) : entitlements.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <div className="w-12 h-12 bg-slate-100 dark:bg-slate-800 text-slate-400 rounded-full flex items-center justify-center mx-auto">
                <User size={24} />
              </div>
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {isEn ? 'No active members currently' : 'Chưa có hội viên nào sở hữu gói này'}
              </div>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                {isEn
                  ? 'Use the "Sell" action from the menu to grant or sell this membership to a customer.'
                  : 'Sử dụng nút "Bán / Cấp thẻ" để gán gói này cho học viên.'}
              </p>
            </div>
          ) : (
            entitlements.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 space-y-3 hover:border-indigo-300 dark:hover:border-indigo-700 transition"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300 font-bold text-xs flex items-center justify-center">
                      {item.student?.fullName?.slice(0, 2).toUpperCase() || 'HV'}
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        {item.student?.fullName || 'Khách hàng'}
                      </div>
                      <div className="text-xs text-slate-400">
                        {item.student?.phone || item.student?.email || '—'}
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200">
                    ACTIVE
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-500 pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                  <div>
                    {item.remainingCredits != null
                      ? `${item.remainingCredits} ${isEn ? 'sessions remaining' : 'buổi còn lại'}`
                      : isEn ? 'Unlimited access' : 'Không giới hạn số buổi'}
                  </div>
                  {item.validUntil && (
                    <div>
                      {isEn ? 'Valid to: ' : 'Hết hạn: '}
                      {new Date(item.validUntil).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}
                    </div>
                  )}
                </div>

                {/* Quick actions for student pass */}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onFreeze({
                        id: item.id,
                        offering: { name: item.offering.name, type: item.offering.type },
                        student: { fullName: item.student.fullName, avatarUrl: item.student.avatarUrl ?? null, phone: item.student.phone ?? null },
                        validUntil: item.validUntil ?? null,
                        remainingCredits: item.remainingCredits ?? null,
                      })
                    }
                    className="flex-1 py-1.5 px-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 flex items-center justify-center gap-1.5 transition"
                  >
                    <Snowflake size={14} className="text-sky-500" />
                    <span>{isEn ? 'Freeze' : 'Bảo lưu'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onAdjustCredits({
                        id: item.id,
                        remainingCredits: item.remainingCredits ?? null,
                        offering: { name: item.offering.name, type: item.offering.type },
                        student: { fullName: item.student.fullName },
                      })
                    }
                    className="flex-1 py-1.5 px-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 flex items-center justify-center gap-1.5 transition"
                  >
                    <PlusMinus size={14} className="text-amber-500" />
                    <span>{isEn ? 'Credits' : 'Cộng/Trừ buổi'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onViewDetails(item.id)}
                    className="py-1.5 px-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition"
                  >
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
