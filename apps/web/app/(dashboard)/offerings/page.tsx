'use client'

import { currentOfferingPrice } from '@/lib/offering-price'

import { useOfferingRequestHeaders } from '@/lib/use-offering-request-headers'

import { formatMoney as formatCatalogMoney } from '@/lib/money'

import React, { useState, useEffect, useTransition } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  Package,
  Plus,
  MagnifyingGlass,
  DotsThreeVertical,
  PencilSimple,
  CheckCircle,
  WarningCircle,
  Archive,
} from '@phosphor-icons/react'
import { CreateOfferingModal } from '@/components/offerings/create-offering-modal'
import { OfferingEditDrawer } from '@/components/offerings/offering-edit-drawer'

export interface OfferingPrice {
  id: string
  amount: number | string
  currency: string
  pricingModel: string
  status: string
  effectiveFrom: string
  effectiveTo?: string | null
}

export interface OfferingItem {
  id: string
  name: string
  description?: string | null
  type: string
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED'
  version: number
  prices?: OfferingPrice[]
  createdAt: string
  updatedAt: string
}

interface OfferingsResponse {
  data: OfferingItem[]
  counts?: {
    active: number
    draft: number
    inactive: number
  }
}

export default function OfferingsPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const offeringHeaders = useOfferingRequestHeaders()
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const [_, startTransition] = useTransition()

  // State from URL
  const statusParam = searchParams.get('status') || 'ACTIVE'
  const searchParam = searchParams.get('search') || ''
  const typeParam = searchParams.get('type') || 'ALL'

  const [activeTab, setActiveTab] = useState(statusParam)
  const [searchTerm, setSearchTerm] = useState(searchParam)
  const [debouncedSearch, setDebouncedSearch] = useState(searchParam)
  const [offeringType, setOfferingType] = useState(typeParam)

  // Drawer / Modal states
  const [selectedOfferingId, setSelectedOfferingId] = useState<string | null>(null)
  const [isEditDrawerOpen, setIsEditDrawerOpen] = useState(false)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null)
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Toast auto-dismiss
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 4000)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [toastMessage])

  // Debounce search
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchTerm)
    }, 300)
    return () => clearTimeout(handler)
  }, [searchTerm])

  // Close dropdown on window click
  useEffect(() => {
    const handleOutside = () => setOpenDropdownId(null)
    window.addEventListener('click', handleOutside)
    return () => window.removeEventListener('click', handleOutside)
  }, [])

  // Sync state to URL
  const updateUrl = (newStatus: string, newSearch: string, newType: string) => {
    const params = new URLSearchParams()
    if (newStatus && newStatus !== 'ACTIVE') params.set('status', newStatus)
    if (newSearch) params.set('search', newSearch)
    if (newType && newType !== 'ALL') params.set('type', newType)

    startTransition(() => {
      router.replace(`/offerings${params.toString() ? `?${params.toString()}` : ''}`, { scroll: false })
    })
  }

  const handleTabChange = (tab: string) => {
    setActiveTab(tab)
    updateUrl(tab, debouncedSearch, offeringType)
  }

  const handleTypeChange = (type: string) => {
    setOfferingType(type)
    updateUrl(activeTab, debouncedSearch, type)
  }

  // Data fetching via TanStack Query
  const { data: responseData, isLoading } = useQuery<OfferingsResponse>({
    queryKey: ['offerings', { status: activeTab, search: debouncedSearch, type: offeringType }],
    queryFn: async () => {
      const params = new URLSearchParams()
      params.set('status', activeTab)
      if (debouncedSearch) params.set('search', debouncedSearch)
      if (offeringType && offeringType !== 'ALL') params.set('type', offeringType)

      const res = await fetch(`/api/offerings?${params.toString()}`)
      if (!res.ok) throw new Error(isVi ? 'Không thể tải danh sách gói tập' : 'Failed to load offerings')
      return res.json()
    },
    staleTime: 30_000,
  })

  const offerings = responseData?.data || []
  const counts = responseData?.counts || { active: 0, draft: 0, inactive: 0 }

  // Quick Action: Activate offering
  const handleQuickActivate = async (offering: OfferingItem) => {
    try {
      const res = await fetch(`/api/offerings/${offering.id}/activate`, {
        method: 'POST',
        headers: offeringHeaders(),
        body: JSON.stringify({ expectedVersion: offering.version }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || json.error || (isVi ? 'Kích hoạt thất bại' : 'Failed to activate offering'))

      setToastMessage({
        type: 'success',
        message: isVi
          ? `Đã kích hoạt bán gói "${offering.name}" thành công`
          : `Activated offering "${offering.name}" successfully`,
      })
      queryClient.invalidateQueries({ queryKey: ['offerings'] })
    } catch (err: unknown) {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : isVi ? 'Có lỗi xảy ra khi kích hoạt' : 'An error occurred while activating',
      })
    }
  }

  // Quick Action: Archive offering
  const handleQuickArchive = async (offering: OfferingItem) => {
    if (
      !confirm(
        isVi
          ? `Bạn có chắc chắn muốn tắt / lưu trữ gói "${offering.name}"?`
          : `Are you sure you want to disable / archive "${offering.name}"?`
      )
    )
      return
    try {
      const res = await fetch(`/api/offerings/${offering.id}`, {
        method: 'DELETE',
        headers: offeringHeaders(),
        body: JSON.stringify({ expectedVersion: offering.version }),
      })
      if (!res.ok) {
        const json = await res.json()
        throw new Error(json.message || json.error || (isVi ? 'Lưu trữ thất bại' : 'Failed to archive offering'))
      }

      setToastMessage({
        type: 'success',
        message: isVi
          ? `Đã lưu trữ gói "${offering.name}" thành công`
          : `Archived offering "${offering.name}" successfully`,
      })
      queryClient.invalidateQueries({ queryKey: ['offerings'] })
    } catch (err: unknown) {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : isVi ? 'Có lỗi xảy ra khi lưu trữ' : 'An error occurred while archiving',
      })
    }
  }

  // Helpers
  const formatMoney = (val: number | string | null | undefined, currency: string) => {
    if (val === null || val === undefined) return isVi ? 'Chưa thiết lập giá' : 'Price not set'
    return formatCatalogMoney(val, currency, isVi ? 'vi' : 'en')
  }

  const getTypeBadge = (type: string) => {
    switch (type) {
      case 'MEMBERSHIP':
        return { label: isVi ? 'Gói Hội Viên' : 'Membership', bg: 'rgba(147, 51, 234, 0.14)', color: 'var(--brand-text)' }
      case 'CREDIT_PACK':
        return { label: isVi ? 'Gói Buổi Tập' : 'Class Pack', bg: 'var(--state-info-bg)', color: 'var(--state-info-text)' }
      case 'CLASS':
        return { label: isVi ? 'Lớp Lẻ / Drop-in' : 'Single Class / Drop-in', bg: 'rgba(13, 148, 136, 0.14)', color: 'var(--state-success-text)' }
      case 'SERVICE':
        return { label: isVi ? 'Dịch Vụ 1-on-1' : '1-on-1 Service', bg: 'var(--state-warning-bg)', color: 'var(--state-warning-text)' }
      case 'RETAIL_PRODUCT':
        return { label: isVi ? 'Sản Phẩm Bán Lẻ' : 'Retail Product', bg: 'var(--state-danger-bg)', color: 'var(--state-danger-text)' }
      case 'GIFT_CARD':
        return { label: isVi ? 'Thẻ Quà Tặng' : 'Gift Card', bg: 'var(--state-success-bg)', color: 'var(--state-success-text)' }
      default:
        return { label: type, bg: 'var(--bg-surface-muted)', color: 'var(--text-secondary)' }
    }
  }

  return (
    <div style={{ padding: '24px 32px', maxWidth: '1400px', margin: '0 auto', fontFamily: 'var(--font-inter)' }}>
      {/* Toast Notification */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            top: '24px',
            right: '24px',
            zIndex: 10000,
            padding: '12px 18px',
            borderRadius: '10px',
            backgroundColor: toastMessage.type === 'success' ? '#166534' : '#991B1B',
            color: '#FFFFFF',
            fontSize: '13.5px',
            fontWeight: 600,
            boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            animation: 'fadeIn 0.2s ease-out',
          }}
        >
          {toastMessage.type === 'success' ? <CheckCircle size={18} weight="bold" /> : <WarningCircle size={18} weight="bold" />}
          <span>{toastMessage.message}</span>
        </div>
      )}

      {/* Page Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '24px',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div>
          <h1
            style={{
              fontFamily: 'var(--font-manrope)',
              fontSize: '24px',
              fontWeight: 800,
              color: 'var(--text-primary)',
              margin: '0 0 4px 0',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <Package size={28} weight="duotone" style={{ color: 'var(--brand-primary)' }} />
            <span>{isVi ? 'Danh mục Gói tập & Dịch vụ' : 'Offerings & Pricing Catalog'}</span>
          </h1>
          <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-secondary)' }}>
            {isVi
              ? 'Thiết lập các gói hội viên, thẻ buổi, lớp lẻ và bảng giá niêm yết của Studio'
              : 'Configure memberships, class packs, single drop-ins, and listed pricing for your studio'}
          </p>
        </div>

        <button
          onClick={() => setIsCreateModalOpen(true)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            backgroundColor: '#4F46E5',
            color: '#FFFFFF',
            border: 'none',
            borderRadius: '8px',
            padding: '10px 18px',
            fontSize: '13.5px',
            fontWeight: 600,
            cursor: 'pointer',
            boxShadow: '0 1px 2px rgba(79, 70, 229, 0.2)',
            transition: 'all 0.15s ease',
          }}
        >
          <Plus size={16} weight="bold" />
          <span>{isVi ? 'Tạo gói mới' : 'New offering'}</span>
        </button>
      </div>

      {/* Status Tabs */}
      <div
        style={{
          display: 'flex',
          borderBottom: '1px solid var(--border-default)',
          marginBottom: '20px',
          gap: '24px',
          overflowX: 'auto',
        }}
      >
        {[
          { key: 'ACTIVE', label: isVi ? 'Đang bán' : 'Active', count: counts.active },
          { key: 'DRAFT', label: isVi ? 'Bản nháp' : 'Draft', count: counts.draft },
          { key: 'INACTIVE', label: isVi ? 'Đã tắt / Lưu trữ' : 'Disabled / Archived', count: counts.inactive },
          { key: 'ALL', label: isVi ? 'Tất cả' : 'All' },
        ].map((tab) => {
          const isActive = activeTab === tab.key
          return (
            <button
              key={tab.key}
              onClick={() => handleTabChange(tab.key)}
              style={{
                borderTop: 'none',
                borderLeft: 'none',
                borderRight: 'none',
                background: 'none',
                padding: '12px 4px',
                fontSize: '14px',
                fontWeight: isActive ? 700 : 500,
                color: isActive ? 'var(--brand-text)' : 'var(--text-secondary)',
                borderBottom: isActive ? '2px solid var(--brand-primary)' : '2px solid transparent',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                whiteSpace: 'nowrap',
              }}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  style={{
                    backgroundColor: isActive ? 'var(--brand-surface)' : 'var(--bg-surface-muted)',
                    color: isActive ? 'var(--brand-text)' : 'var(--text-secondary)',
                    padding: '2px 8px',
                    borderRadius: '999px',
                    fontSize: '12px',
                    fontWeight: 700,
                  }}
                >
                  {tab.count}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Toolbar Filter */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          marginBottom: '24px',
          flexWrap: 'wrap',
        }}
      >
        {/* Search */}
        <div style={{ position: 'relative', width: '320px', maxWidth: '100%' }}>
          <MagnifyingGlass size={16} style={{ position: 'absolute', left: '12px', top: '12px', color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={isVi ? 'Tìm gói tập theo tên hoặc mô tả...' : 'Search offerings by name or description...'}
            style={{
              width: '100%',
              padding: '9px 12px 9px 36px',
              borderRadius: '8px',
              border: '1px solid var(--border-default)',
              fontSize: '13px',
              outline: 'none',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        {/* Type Filter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 600 }}>
            {isVi ? 'Loại dịch vụ:' : 'Offering type:'}
          </span>
          <select
            value={offeringType}
            onChange={(e) => handleTypeChange(e.target.value)}
            style={{
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid var(--border-default)',
              fontSize: '13px',
              color: 'var(--text-primary)',
              backgroundColor: 'var(--bg-surface)',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            <option value="ALL">{isVi ? 'Tất cả loại hình' : 'All types'}</option>
            <option value="MEMBERSHIP">{isVi ? 'Gói Hội Viên' : 'Membership'}</option>
            <option value="CREDIT_PACK">{isVi ? 'Gói Buổi Tập' : 'Class Pack'}</option>
            <option value="CLASS">{isVi ? 'Lớp Lẻ / Drop-in' : 'Single Class / Drop-in'}</option>
            <option value="SERVICE">{isVi ? 'Dịch Vụ 1-on-1' : '1-on-1 Service'}</option>
            <option value="RETAIL_PRODUCT">{isVi ? 'Sản Phẩm Bán Lẻ' : 'Retail Product'}</option>
            <option value="GIFT_CARD">{isVi ? 'Thẻ Quà Tặng' : 'Gift Card'}</option>
          </select>
        </div>
      </div>

      {/* Grid 3 Columns */}
      {isLoading ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
            gap: '20px',
          }}
        >
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderRadius: '12px',
                border: '1px solid var(--border-default)',
                padding: '20px',
                height: '200px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <div style={{ width: '80px', height: '18px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px', marginBottom: '12px' }} />
                <div style={{ width: '180px', height: '20px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px', marginBottom: '8px' }} />
                <div style={{ width: '220px', height: '14px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ width: '100px', height: '24px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px' }} />
                <div style={{ width: '60px', height: '32px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '6px' }} />
              </div>
            </div>
          ))}
        </div>
      ) : offerings.length === 0 ? (
        <div
          style={{
            padding: '80px 20px',
            textAlign: 'center',
            backgroundColor: 'var(--bg-surface)',
            borderRadius: '12px',
            border: '1px solid var(--border-default)',
          }}
        >
          <Package size={48} weight="duotone" style={{ color: 'var(--text-muted)', margin: '0 auto 16px auto' }} />
          <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 6px 0' }}>
            {isVi ? 'Không tìm thấy gói dịch vụ nào' : 'No offerings found'}
          </h3>
          <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', margin: '0 0 20px 0' }}>
            {isVi
              ? 'Thử thay đổi bộ lọc hoặc tạo mới gói dịch vụ đầu tiên cho Studio của bạn'
              : 'Try adjusting your filters or create the first offering for your studio'}
          </p>
          <button
            onClick={() => setIsCreateModalOpen(true)}
            style={{
              padding: '10px 20px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: '#4F46E5',
              color: '#FFFFFF',
              fontSize: '13.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {isVi ? '+ Tạo gói tập mới' : '+ Create new offering'}
          </button>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
            gap: '20px',
          }}
        >
          {offerings.map((item) => {
            const typeInfo = getTypeBadge(item.type)
            const activePrice = currentOfferingPrice(item.prices)

            return (
              <div
                key={item.id}
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderRadius: '14px',
                  border: '1px solid var(--border-default)',
                  padding: '20px',
                  boxShadow: 'var(--shadow-card)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '16px',
                  transition: 'all 0.2s ease',
                  position: 'relative',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = 'var(--brand-primary)'
                  e.currentTarget.style.boxShadow = 'var(--shadow-dropdown)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'var(--border-default)'
                  e.currentTarget.style.boxShadow = 'var(--shadow-card)'
                }}
              >
                {/* Card Top: Badges & Dropdown */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {/* Type Badge */}
                      <span
                        style={{
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          backgroundColor: typeInfo.bg,
                          color: typeInfo.color,
                        }}
                      >
                        {typeInfo.label}
                      </span>

                      {/* Status Badge */}
                      <span
                        style={{
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          backgroundColor:
                            item.status === 'ACTIVE'
                              ? 'var(--state-success-bg)'
                              : item.status === 'DRAFT'
                              ? 'var(--state-warning-bg)'
                              : 'var(--bg-surface-muted)',
                          color:
                            item.status === 'ACTIVE'
                              ? 'var(--state-success-text)'
                              : item.status === 'DRAFT'
                              ? 'var(--state-warning-text)'
                              : 'var(--text-secondary)',
                        }}
                      >
                        {item.status === 'ACTIVE'
                          ? isVi
                            ? 'Đang bán'
                            : 'Active'
                          : item.status === 'DRAFT'
                            ? isVi
                              ? 'Bản nháp'
                              : 'Draft'
                            : isVi
                              ? 'Đã tắt'
                              : 'Archived'}
                      </span>
                    </div>

                    {/* Actions Menu */}
                    <div style={{ position: 'relative' }}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setOpenDropdownId(openDropdownId === item.id ? null : item.id)
                        }}
                        style={{
                          border: 'none',
                          background: 'none',
                          cursor: 'pointer',
                          color: 'var(--text-muted)',
                          padding: '4px',
                          borderRadius: '6px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <DotsThreeVertical size={20} weight="bold" />
                      </button>

                      {openDropdownId === item.id && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            position: 'absolute',
                            right: 0,
                            top: '28px',
                            width: '180px',
                            backgroundColor: 'var(--bg-surface)',
                            borderRadius: '10px',
                            boxShadow: 'var(--shadow-dropdown)',
                            border: '1px solid var(--border-default)',
                            zIndex: 100,
                            padding: '6px',
                            textAlign: 'left',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setOpenDropdownId(null)
                              setSelectedOfferingId(item.id)
                              setIsEditDrawerOpen(true)
                            }}
                            style={{
                              width: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              padding: '8px 10px',
                              border: 'none',
                              background: 'none',
                              borderRadius: '6px',
                              fontSize: '12.5px',
                              color: 'var(--text-primary)',
                              cursor: 'pointer',
                            }}
                            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-surface-hover)')}
                            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                          >
                            <PencilSimple size={15} />
                            <span>{isVi ? 'Chỉnh sửa chi tiết' : 'Edit details'}</span>
                          </button>

                          {item.status === 'DRAFT' && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenDropdownId(null)
                                handleQuickActivate(item)
                              }}
                              style={{
                                width: '100%',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                padding: '8px 10px',
                                border: 'none',
                                background: 'none',
                                borderRadius: '6px',
                                fontSize: '12.5px',
                                color: 'var(--state-success-text)',
                                cursor: 'pointer',
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--state-success-bg)')}
                              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                            >
                              <CheckCircle size={15} />
                              <span>{isVi ? 'Kích hoạt bán' : 'Activate'}</span>
                            </button>
                          )}

                          {item.status === 'ACTIVE' && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenDropdownId(null)
                                handleQuickArchive(item)
                              }}
                              style={{
                                width: '100%',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                padding: '8px 10px',
                                border: 'none',
                                background: 'none',
                                borderRadius: '6px',
                                fontSize: '12.5px',
                                color: 'var(--state-danger-text)',
                                cursor: 'pointer',
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--state-danger-bg)')}
                              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                            >
                              <Archive size={15} />
                              <span>{isVi ? 'Tắt / Lưu trữ' : 'Disable / Archive'}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Title & Description */}
                  <h3
                    style={{
                      fontSize: '16px',
                      fontWeight: 700,
                      color: 'var(--text-primary)',
                      margin: '0 0 6px 0',
                      fontFamily: 'var(--font-manrope)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={item.name}
                  >
                    {item.name}
                  </h3>
                  <p
                    style={{
                      fontSize: '13px',
                      color: 'var(--text-secondary)',
                      margin: 0,
                      lineHeight: 1.4,
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      minHeight: '36px',
                    }}
                  >
                    {item.description || (isVi ? 'Không có mô tả chi tiết cho gói dịch vụ này.' : 'No description provided for this offering.')}
                  </p>
                </div>

                {/* Card Bottom: Price & Edit Button */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingTop: '14px',
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>
                      {isVi ? 'GIÁ NIÊM YẾT' : 'LISTED PRICE'}
                    </div>
                    <div style={{ fontSize: '17px', fontWeight: 800, color: activePrice ? 'var(--text-primary)' : 'var(--text-muted)', fontFamily: 'var(--font-manrope)' }}>
                      {formatMoney(activePrice?.amount, activePrice?.currency ?? 'VND')}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedOfferingId(item.id)
                      setIsEditDrawerOpen(true)
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '7px 14px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-default)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      transition: 'all 0.15s',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = 'var(--bg-surface-hover)'
                      e.currentTarget.style.borderColor = 'var(--border-strong)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'var(--bg-surface)'
                      e.currentTarget.style.borderColor = 'var(--border-default)'
                    }}
                  >
                    <PencilSimple size={14} />
                    <span>{isVi ? 'Sửa' : 'Edit'}</span>
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Create Modal */}
      <CreateOfferingModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSuccess={() => {
          setToastMessage({
            type: 'success',
            message: isVi ? 'Tạo gói tập mới thành công' : 'New offering created successfully',
          })
          queryClient.invalidateQueries({ queryKey: ['offerings'] })
        }}
      />

      {/* Edit Drawer */}
      <OfferingEditDrawer
        offeringId={selectedOfferingId}
        isOpen={isEditDrawerOpen}
        onClose={() => {
          setIsEditDrawerOpen(false)
          setSelectedOfferingId(null)
        }}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ['offerings'] })
        }}
      />
    </div>
  )
}
