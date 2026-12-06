'use client'

import React, { useState, useEffect, useMemo, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import {
  UserPlus,
  MagnifyingGlass,
  FloppyDisk,
  SlidersHorizontal,
  PaperPlaneTilt,
  DotsThreeVertical,
  Sliders,
  User,
  Tag,
  Trash,
  Check,
  X,
  DownloadSimple,
} from '@phosphor-icons/react'
import { apiClient } from '@stuvin/api-client'
import { Button } from '@/components/ui/button'
import { CustomerDrawer, type CustomerProfileData } from './components/customer-drawer'
import { CreateCustomerModal } from './components/create-customer-modal'

function useDebounce<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState(value)
  useEffect(() => {
    const handler = setTimeout(() => setDebouncedValue(value), delay)
    return () => clearTimeout(handler)
  }, [value, delay])
  return debouncedValue
}

function formatLastSeen(dateStr?: string | null, isEn = true): string {
  if (!dateStr) return isEn ? 'Never' : 'Chưa có'
  const date = new Date(dateStr)
  if (isNaN(date.getTime())) return isEn ? 'Never' : 'Chưa có'

  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  if (diffMs < 0) return isEn ? 'Just now' : 'Vừa xong'

  const diffMins = Math.floor(diffMs / (1000 * 60))
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60))
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))
  const diffMonths = Math.floor(diffDays / 30)
  const diffYears = Math.floor(diffDays / 365)

  if (diffMins < 60) {
    if (diffMins <= 1) return isEn ? 'Just now' : 'Vừa xong'
    return isEn ? `${diffMins} minutes ago` : `${diffMins} phút trước`
  }
  if (diffHours < 24) {
    if (diffHours === 1) return isEn ? '1 hour ago' : '1 giờ trước'
    return isEn ? `${diffHours} hours ago` : `${diffHours} giờ trước`
  }
  if (diffDays < 30) {
    if (diffDays === 1) return isEn ? 'Yesterday' : 'Hôm qua'
    return isEn ? `${diffDays} days ago` : `${diffDays} ngày trước`
  }
  if (diffMonths < 12) {
    if (diffMonths <= 1) return isEn ? 'a month ago' : '1 tháng trước'
    return isEn ? `${diffMonths} months ago` : `${diffMonths} tháng trước`
  }
  if (diffYears <= 1) return isEn ? 'a year ago' : '1 năm trước'
  return isEn ? `${diffYears} years ago` : `${diffYears} năm trước`
}

function CustomersContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const locale = useLocale()
  const isEn = locale === 'en'

  // ── Backward compatibility redirect for legacy ?tab= queries ──
  useEffect(() => {
    const tab = searchParams.get('tab')
    if (tab === 'fields') router.replace('/customers/fields')
    else if (tab === 'tags') router.replace('/customers/tags')
    else if (tab === 'notes') router.replace('/customers/notes')
    else if (tab === 'payment-plans') router.replace('/customers/payment-plans')
  }, [searchParams, router])

  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounce(search, 300)
  const [statusFilter, setStatusFilter] = useState('')
  const [selectedTagFilter, setSelectedTagFilter] = useState('')
  const [showSegmentation, setShowSegmentation] = useState(false)
  const [showOptionsDropdown, setShowOptionsDropdown] = useState(false)
  const [showTopMenuDropdown, setShowTopMenuDropdown] = useState(false)

  // Drawer & Modal state
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [showContactModal, setShowContactModal] = useState(false)
  const [contactChannel, setContactChannel] = useState<'EMAIL' | 'SMS' | 'NOTIFICATION'>('EMAIL')
  const [contactMessage, setContactMessage] = useState('')
  const [showSaveSegmentModal, setShowSaveSegmentModal] = useState(false)
  const [segmentName, setSegmentName] = useState('')

  // Multi-select state
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<string[]>([])
  const [bulkFeedback, setBulkFeedback] = useState<{ type: 'SUCCESS' | 'ERROR'; message: string } | null>(null)

  // Bulk modals state
  const [showAssignStaffModal, setShowAssignStaffModal] = useState(false)
  const [showAddTagsModal, setShowAddTagsModal] = useState(false)
  const [showRemoveTagsModal, setShowRemoveTagsModal] = useState(false)
  const [showDeleteConfirmModal, setShowDeleteConfirmModal] = useState(false)
  const [selectedStaffId, setSelectedStaffId] = useState('')
  const [tagsToAssign, setTagsToAssign] = useState<string[]>([])
  const [tagsToRemove, setTagsToRemove] = useState<string[]>([])
  const [newCustomTag, setNewCustomTag] = useState('')
  const [isBulkOperating, setIsBulkOperating] = useState(false)

  // Sync selectedId from URL query param (?id=... or ?customerId=...)
  useEffect(() => {
    const idParam = searchParams.get('id') || searchParams.get('customerId')
    if (idParam) {
      setSelectedId(idParam)
    }
  }, [searchParams])

  // Query customers
  const { data, isLoading, refetch } = useQuery({
    queryKey: ['customers', { search: debouncedSearch, status: statusFilter }],
    queryFn: async () => {
      const params = new URLSearchParams()
      if (debouncedSearch) params.set('search', debouncedSearch)
      if (statusFilter) params.set('status', statusFilter)
      params.set('pageSize', '50')

      const res = await fetch(`/api/customers?${params.toString()}`)
      if (!res.ok) {
        throw new Error(isEn ? 'Failed to fetch customers' : 'Không thể tải danh sách khách hàng')
      }
      return res.json() as Promise<{
        items: CustomerProfileData[]
        total: number
        page: number
        pageSize: number
        totalPages: number
      }>
    },
  })

  const rawCustomers = data?.items ?? []
  const total = data?.total ?? 0

  // Filter customers with selected tag if segmentation is applied
  const customers = useMemo(() => {
    if (!selectedTagFilter) return rawCustomers
    return rawCustomers.filter((c) =>
      c.tagAssignments?.some((t) => t.tagId === selectedTagFilter || t.tag?.name === selectedTagFilter)
    )
  }, [rawCustomers, selectedTagFilter])

  // Direct fetch fallback if selected customer is not on current page/filter
  const { data: directCustomerRes } = useQuery<{ success?: boolean; data?: CustomerProfileData; customer?: CustomerProfileData; id?: string }>({
    queryKey: ['direct-customer-by-id', selectedId],
    queryFn: async () => {
      if (!selectedId) return null
      const res = await fetch(`/api/customers/${selectedId}`)
      if (res.ok) return res.json()
      const stuRes = await fetch(`/api/students/${selectedId}`)
      if (stuRes.ok) return stuRes.json()
      return null
    },
    enabled: !!selectedId && !customers.some((c) => c.id === selectedId || (c as any).studentId === selectedId),
  })

  const fetchedCustomer = (directCustomerRes?.data || directCustomerRes?.customer || (directCustomerRes?.id ? directCustomerRes : null)) as CustomerProfileData | null
  const selectedCustomer =
    customers.find((c) => c.id === selectedId || (c as any).studentId === selectedId) ||
    fetchedCustomer ||
    null

  // Staff query for bulk assign
  const { data: staffRes } = useQuery({
    queryKey: ['active-staff-members'],
    queryFn: () => apiClient.teachers.list({ page: 1, pageSize: 100, status: 'ACTIVE' }),
  })
  const staffMembers = staffRes?.data ?? []

  // Tags query for segmentation / bulk actions
  const { data: tagsRes } = useQuery<{ data: Array<{ id: string; name: string; color: string }> }>({
    queryKey: ['customers-tags'],
    queryFn: async () => {
      const res = await fetch('/api/crm/tags')
      if (!res.ok) return { data: [] }
      return res.json()
    },
  })
  const availableTags = tagsRes?.data || []

  // Bulk actions handlers
  const handleBulkAssignStaff = async () => {
    if (!selectedStaffId || selectedCustomerIds.length === 0) return
    const staff = staffMembers.find((s) => s.id === selectedStaffId)
    const staffName = staff?.fullName || (isEn ? 'Staff' : 'Nhân viên')
    setIsBulkOperating(true)
    try {
      await Promise.all(
        selectedCustomerIds.map((id) =>
          fetch(`/api/customers/${id}/notes`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              note: isEn
                ? `Assigned staff member: ${staffName}`
                : `Phân công nhân viên phụ trách: ${staffName}`,
            }),
          })
        )
      )
      setBulkFeedback({
        type: 'SUCCESS',
        message: isEn
          ? `Successfully assigned ${selectedCustomerIds.length} customer(s) to ${staffName}.`
          : `Đã phân công ${selectedCustomerIds.length} khách hàng cho ${staffName}.`,
      })
      setShowAssignStaffModal(false)
      refetch()
    } catch {
      setBulkFeedback({
        type: 'ERROR',
        message: isEn ? 'Failed to assign staff member.' : 'Có lỗi xảy ra khi phân công nhân sự.',
      })
    } finally {
      setIsBulkOperating(false)
    }
  }

  const handleBulkAddTags = async () => {
    const finalTags = [...tagsToAssign]
    if (newCustomTag.trim() && !finalTags.includes(newCustomTag.trim())) {
      finalTags.push(newCustomTag.trim())
    }
    if (finalTags.length === 0 || selectedCustomerIds.length === 0) return
    setIsBulkOperating(true)
    try {
      const res = await fetch('/api/customers/bulk-tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerIds: selectedCustomerIds,
          tags: finalTags,
          action: 'ASSIGN',
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to assign tags' : 'Không thể gán nhãn'))
      setBulkFeedback({
        type: 'SUCCESS',
        message: isEn
          ? `Successfully added ${finalTags.length} tag(s) to ${selectedCustomerIds.length} customer(s).`
          : `Đã gán thành công ${finalTags.length} nhãn cho ${selectedCustomerIds.length} khách hàng.`,
      })
      setShowAddTagsModal(false)
      setTagsToAssign([])
      setNewCustomTag('')
      refetch()
    } catch (err: unknown) {
      setBulkFeedback({
        type: 'ERROR',
        message: err instanceof Error ? err.message : (isEn ? 'Error adding tags' : 'Lỗi khi thêm nhãn'),
      })
    } finally {
      setIsBulkOperating(false)
    }
  }

  const handleBulkRemoveTags = async () => {
    if (tagsToRemove.length === 0 || selectedCustomerIds.length === 0) return
    setIsBulkOperating(true)
    try {
      const res = await fetch('/api/customers/bulk-tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerIds: selectedCustomerIds,
          tags: tagsToRemove,
          action: 'REMOVE',
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to remove tags' : 'Không thể gỡ nhãn'))
      setBulkFeedback({
        type: 'SUCCESS',
        message: isEn
          ? `Successfully removed ${tagsToRemove.length} tag(s) from ${selectedCustomerIds.length} customer(s).`
          : `Đã gỡ thành công ${tagsToRemove.length} nhãn khỏi ${selectedCustomerIds.length} khách hàng.`,
      })
      setShowRemoveTagsModal(false)
      setTagsToRemove([])
      refetch()
    } catch (err: unknown) {
      setBulkFeedback({
        type: 'ERROR',
        message: err instanceof Error ? err.message : (isEn ? 'Error removing tags' : 'Lỗi khi gỡ nhãn'),
      })
    } finally {
      setIsBulkOperating(false)
    }
  }

  const handleBulkDelete = async () => {
    if (selectedCustomerIds.length === 0) return
    setIsBulkOperating(true)
    try {
      await Promise.all(
        selectedCustomerIds.map((id) =>
          fetch(`/api/customers/${id}`, {
            method: 'DELETE',
          })
        )
      )
      setBulkFeedback({
        type: 'SUCCESS',
        message: isEn
          ? `Successfully deleted ${selectedCustomerIds.length} customer(s).`
          : `Đã xóa thành công ${selectedCustomerIds.length} khách hàng.`,
      })
      setSelectedCustomerIds([])
      setShowDeleteConfirmModal(false)
      refetch()
    } catch {
      setBulkFeedback({
        type: 'ERROR',
        message: isEn ? 'Failed to delete selected customers.' : 'Có lỗi xảy ra khi xóa khách hàng đã chọn.',
      })
    } finally {
      setIsBulkOperating(false)
    }
  }

  // Export to CSV
  const handleExportCSV = () => {
    if (customers.length === 0) return
    const headers = isEn
      ? ['Name', 'Email', 'Number', 'Last Seen', 'Status']
      : ['Tên', 'Email', 'Số điện thoại', 'Lần gần nhất', 'Trạng thái']
    const rows = customers.map((c) => {
      const lastSeen = formatLastSeen(c.timelineEvents?.[0]?.occurredAt || c.updatedAt || c.createdAt, isEn)
      return [
        `"${c.fullName.replace(/"/g, '""')}"`,
        `"${(c.email || '').replace(/"/g, '""')}"`,
        `"${(c.phone || '').replace(/"/g, '""')}"`,
        `"${lastSeen}"`,
        `"${c.status || 'ACTIVE'}"`,
      ]
    })
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `customers_${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setShowTopMenuDropdown(false)
  }

  return (
    <div className="font-inter space-y-5 max-w-6xl mx-auto pb-12">
      {/* ── Top Header (STUVIN Image 1 Parity: "Your CRM" + "+ New customer") ── */}
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl sm:text-[28px] font-bold text-[var(--text-primary)] font-manrope tracking-tight">
          {isEn ? 'Your CRM' : 'Hệ thống CRM'}
        </h1>

        <Button
          id="btn-create-customer"
          variant="primary"
          size="md"
          icon={<UserPlus size={17} weight="bold" />}
          onClick={() => setIsCreateModalOpen(true)}
          className="bg-[#5B52D6] hover:bg-[#4d44c7] text-white rounded-xl font-semibold shadow-xs"
        >
          {isEn ? 'New customer' : 'Thêm khách hàng'}
        </Button>
      </div>

      {/* ── Main CRM Container Card (STUVIN Image 1 Parity) ── */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl shadow-xs overflow-hidden">
        {/* Top Card Row: Count & Action Buttons */}
        <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)]">
          <div className="flex flex-col">
            <span className="text-2xl sm:text-[28px] font-bold text-[var(--text-primary)] leading-tight">
              {total}
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              {isEn ? 'total customers' : 'tổng số khách hàng'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSaveSegmentModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] text-xs font-semibold cursor-pointer transition-colors"
            >
              <FloppyDisk size={15} weight="bold" />
              <span>{isEn ? 'Save segment' : 'Lưu phân đoạn'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSegmentation(!showSegmentation)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                showSegmentation
                  ? 'bg-[#3B82F6] text-white'
                  : 'bg-[var(--state-info-bg)] hover:bg-[var(--state-info-bg)]/80 text-[var(--state-info-text)]'
              }`}
            >
              <SlidersHorizontal size={15} weight="bold" />
              <span>{isEn ? 'Customer segmentation' : 'Phân khúc khách hàng'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowContactModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] text-xs font-semibold cursor-pointer transition-colors"
            >
              <PaperPlaneTilt size={15} weight="bold" />
              <span>{isEn ? 'Contact customers' : 'Liên hệ khách hàng'}</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowTopMenuDropdown(!showTopMenuDropdown)}
                className="p-2 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] cursor-pointer transition-colors"
              >
                <DotsThreeVertical size={16} weight="bold" />
              </button>

              {showTopMenuDropdown && (
                <div className="absolute right-0 top-10 w-44 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl shadow-lg py-1 z-30 text-xs">
                  <button
                    type="button"
                    onClick={handleExportCSV}
                    className="w-full text-left px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 cursor-pointer"
                  >
                    <DownloadSimple size={14} />
                    <span>{isEn ? 'Export to CSV' : 'Xuất danh sách CSV'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowTopMenuDropdown(false)
                      setIsCreateModalOpen(true)
                    }}
                    className="w-full text-left px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 cursor-pointer"
                  >
                    <UserPlus size={14} />
                    <span>{isEn ? 'Add new customer' : 'Thêm khách hàng'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Optional Customer Segmentation Filter Panel */}
        {showSegmentation && (
          <div className="p-4 bg-[var(--bg-surface-muted)] border-b border-[var(--border-subtle)] flex flex-wrap items-center gap-4 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-[var(--text-secondary)]">{isEn ? 'Status:' : 'Trạng thái:'}</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none"
              >
                <option value="">{isEn ? 'All statuses' : 'Tất cả trạng thái'}</option>
                <option value="ACTIVE">{isEn ? 'Active' : 'Hoạt động'}</option>
                <option value="ARCHIVED">{isEn ? 'Archived' : 'Lưu trữ'}</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <span className="font-semibold text-[var(--text-secondary)]">{isEn ? 'Tag:' : 'Nhãn thẻ:'}</span>
              <select
                value={selectedTagFilter}
                onChange={(e) => setSelectedTagFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none"
              >
                <option value="">{isEn ? 'All tags' : 'Tất cả nhãn'}</option>
                {availableTags.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            {(statusFilter || selectedTagFilter) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('')
                  setSelectedTagFilter('')
                }}
                className="text-xs text-[var(--state-danger-text)] hover:underline cursor-pointer"
              >
                {isEn ? 'Clear filters' : 'Xóa bộ lọc'}
              </button>
            )}
          </div>
        )}

        {/* Second Row: Pill Search Bar & Options Button */}
        <div className="p-4 sm:px-5 sm:py-3.5 flex items-center justify-between gap-3 border-b border-[var(--border-subtle)]">
          <div className="relative w-full sm:w-80">
            <MagnifyingGlass
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isEn ? 'Search by name, email, phone number...' : 'Tìm theo tên, email, số điện thoại...'}
              className="w-full pl-9 pr-4 py-2 text-xs rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--focus-ring)] focus:ring-1 focus:ring-[var(--focus-ring)]/20 transition-all"
            />
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowOptionsDropdown(!showOptionsDropdown)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] text-xs font-semibold cursor-pointer transition-colors"
            >
              <Sliders size={15} weight="bold" />
              <span>{isEn ? 'Options' : 'Tùy chọn'}</span>
            </button>

            {showOptionsDropdown && (
              <div className="absolute right-0 top-10 w-44 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl shadow-lg py-1 z-30 text-xs">
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="w-full text-left px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 cursor-pointer"
                >
                  <DownloadSimple size={14} />
                  <span>{isEn ? 'Export view' : 'Xuất danh sách'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowOptionsDropdown(false)
                    refetch()
                  }}
                  className="w-full text-left px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 cursor-pointer"
                >
                  <span>{isEn ? 'Refresh data' : 'Làm mới dữ liệu'}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Feedback message */}
        {bulkFeedback && (
          <div
            className={`p-3 mx-4 my-2 rounded-xl text-xs font-semibold flex items-center justify-between border ${
              bulkFeedback.type === 'SUCCESS'
                ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)] border-[var(--state-success-border)]'
                : 'bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] border-[var(--state-danger-border)]'
            }`}
          >
            <span>{bulkFeedback.message}</span>
            <button type="button" onClick={() => setBulkFeedback(null)}>
              <X size={14} />
            </button>
          </div>
        )}

        {/* Bulk Action Bar (STUVIN Parity) */}
        {selectedCustomerIds.length > 0 && (
          <div className="bg-[var(--bg-surface-muted)] border-b border-[var(--border-subtle)] px-4 py-2.5 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 pr-3 border-r border-[var(--border-default)]">
              <button
                type="button"
                onClick={() => setSelectedCustomerIds([])}
                className="w-5 h-5 rounded bg-[#5B52D6] text-white flex items-center justify-center cursor-pointer shadow-2xs"
                title={isEn ? 'Deselect all' : 'Bỏ chọn'}
              >
                <Check size={13} weight="bold" />
              </button>
              <span className="text-xs font-semibold text-[var(--text-primary)] font-manrope">
                {isEn ? `${selectedCustomerIds.length} selected` : `${selectedCustomerIds.length} đã chọn`}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectedStaffId(staffMembers[0]?.id || '')
                setShowAssignStaffModal(true)
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
            >
              <User size={14} weight="bold" />
              <span>{isEn ? 'Assign staff member' : 'Phân công nhân sự'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setTagsToAssign([])
                setNewCustomTag('')
                setShowAddTagsModal(true)
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--state-success-text)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
            >
              <Tag size={14} weight="bold" />
              <span>{isEn ? 'Add tags' : 'Thêm nhãn'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setTagsToRemove([])
                setShowRemoveTagsModal(true)
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--state-danger-text)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
            >
              <Tag size={14} weight="bold" />
              <span>{isEn ? 'Remove tags' : 'Gỡ nhãn'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowDeleteConfirmModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] transition-colors cursor-pointer ml-auto"
            >
              <Trash size={14} weight="bold" />
              <span>{isEn ? 'Delete' : 'Xóa'}</span>
            </button>
          </div>
        )}

        {/* ── Table (STUVIN Image 1 Parity: Checkbox | Name | E-mail | Number | Last seen) ── */}
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] font-semibold bg-[var(--bg-surface)]">
                <th className="py-3.5 px-5 w-12 text-center">
                  <input
                    type="checkbox"
                    checked={customers.length > 0 && selectedCustomerIds.length === customers.length}
                    onChange={() => {
                      if (selectedCustomerIds.length === customers.length) {
                        setSelectedCustomerIds([])
                      } else {
                        setSelectedCustomerIds(customers.map((c) => c.id))
                      }
                    }}
                    className="rounded text-[var(--brand-primary)] w-4 h-4 cursor-pointer"
                  />
                </th>
                <th className="py-3.5 px-5 font-semibold">
                  {isEn ? 'Name' : 'Tên'}
                </th>
                <th className="py-3.5 px-5 font-semibold">
                  {isEn ? 'E-mail' : 'Email'}
                </th>
                <th className="py-3.5 px-5 font-semibold">
                  {isEn ? 'Number' : 'Số điện thoại'}
                </th>
                <th className="py-3.5 px-5 font-semibold">
                  {isEn ? 'Last seen' : 'Lần gần nhất'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-xs text-[var(--text-muted)]">
                    {isEn ? 'Loading CRM customers...' : 'Đang tải danh sách khách hàng...'}
                  </td>
                </tr>
              ) : customers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-xs text-[var(--text-muted)]">
                    {isEn ? 'No customers found.' : 'Không tìm thấy khách hàng nào.'}
                  </td>
                </tr>
              ) : (
                customers.map((cust) => {
                  const isChecked = selectedCustomerIds.includes(cust.id)
                  const lastSeenDate =
                    cust.timelineEvents?.[0]?.occurredAt ||
                    cust.updatedAt ||
                    cust.createdAt
                  const lastSeenStr = formatLastSeen(lastSeenDate, isEn)

                  return (
                    <tr
                      key={cust.id}
                      onClick={() => setSelectedId(cust.id)}
                      className={`hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer ${
                        isChecked ? 'bg-[var(--brand-surface)]' : ''
                      }`}
                    >
                      <td
                        className="py-3.5 px-5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            e.stopPropagation()
                            setSelectedCustomerIds((prev) =>
                              prev.includes(cust.id)
                                ? prev.filter((id) => id !== cust.id)
                                : [...prev, cust.id]
                            )
                          }}
                          className="rounded text-[var(--brand-primary)] w-4 h-4 cursor-pointer"
                        />
                      </td>
                      <td className="py-3.5 px-5 font-medium text-[var(--text-primary)]">
                        <div className="flex items-center gap-3">
                          {cust.avatarUrl ? (
                            <img
                              src={cust.avatarUrl}
                              alt={cust.fullName}
                              className="w-8 h-8 rounded-full object-cover shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center shrink-0 border border-[var(--border-default)]">
                              <User size={16} weight="bold" />
                            </div>
                          )}
                          <span className="font-semibold">{cust.fullName}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-5 text-[var(--text-secondary)]">
                        {cust.email || '—'}
                      </td>
                      <td className="py-3.5 px-5 text-[var(--text-secondary)]">
                        {cust.phone || '—'}
                      </td>
                      <td className="py-3.5 px-5 text-[var(--text-muted)] text-xs">
                        {lastSeenStr}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Slide-over Customer Profile Drawer ── */}
      {selectedCustomer && (
        <CustomerDrawer
          customer={selectedCustomer}
          onClose={() => setSelectedId(null)}
          canWrite={true}
        />
      )}

      {/* ── Create Customer Modal ── */}
      <CreateCustomerModal
        open={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSuccess={() => refetch()}
        isEn={isEn}
      />

      {/* ── Save Segment Modal ── */}
      {showSaveSegmentModal && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-2xl p-6 max-w-sm w-full space-y-4 shadow-xl border border-[var(--border-default)]">
            <h3 className="font-bold text-base text-[var(--text-primary)] font-manrope">
              {isEn ? 'Save Customer Segment' : 'Lưu phân đoạn khách hàng'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {isEn
                ? 'Save your current filter criteria as a quick access segment.'
                : 'Lưu bộ lọc hiện tại thành phân đoạn để dễ dàng truy cập sau này.'}
            </p>
            <input
              type="text"
              placeholder={isEn ? 'e.g. Active VIP Members' : 'VD: Khách hàng VIP tích cực'}
              value={segmentName}
              onChange={(e) => setSegmentName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs focus:outline-none focus:border-[#5B52D6]"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSaveSegmentModal(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-default)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                disabled={!segmentName.trim() || isBulkOperating}
                onClick={async () => {
                  const trimmed = segmentName.trim()
                  if (!trimmed) return
                  setIsBulkOperating(true)
                  try {
                    const res = await fetch('/api/crm/tags', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        name: trimmed,
                        color: '#5b52d6',
                        description: statusFilter
                          ? `${isEn ? 'Status' : 'Trạng thái'}: ${statusFilter}`
                          : isEn
                          ? 'Saved CRM Segment'
                          : 'Phân đoạn CRM đã lưu',
                      }),
                    })
                    if (!res.ok) throw new Error(isEn ? 'Failed to save segment' : 'Không thể lưu phân đoạn')
                    setBulkFeedback({
                      type: 'SUCCESS',
                      message: isEn ? `Segment "${trimmed}" saved!` : `Đã lưu phân đoạn "${trimmed}"!`,
                    })
                    setShowSaveSegmentModal(false)
                    setSegmentName('')
                  } catch {
                    setBulkFeedback({
                      type: 'ERROR',
                      message: isEn ? 'Failed to save segment.' : 'Lỗi khi lưu phân đoạn.',
                    })
                  } finally {
                    setIsBulkOperating(false)
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[#5B52D6] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isBulkOperating ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save' : 'Lưu')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Contact Customers Modal ── */}
      {showContactModal && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl border border-[var(--border-default)]">
            <h3 className="font-bold text-base text-[var(--text-primary)] font-manrope">
              {isEn ? 'Contact Customers' : 'Liên hệ khách hàng'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {selectedCustomerIds.length > 0
                ? isEn
                  ? `Send broadcast message to ${selectedCustomerIds.length} selected customer(s).`
                  : `Gửi thông điệp đến ${selectedCustomerIds.length} khách hàng đã chọn.`
                : isEn
                ? `Send broadcast message to all ${total} customers in this view.`
                : `Gửi thông điệp đến toàn bộ ${total} khách hàng trong danh sách.`}
            </p>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                  {isEn ? 'Channel' : 'Kênh liên hệ'}
                </label>
                <select
                  value={contactChannel}
                  onChange={(e) => setContactChannel(e.target.value as 'EMAIL' | 'SMS' | 'NOTIFICATION')}
                  className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[#5B52D6]"
                >
                  <option value="EMAIL">Email</option>
                  <option value="SMS">SMS</option>
                  <option value="NOTIFICATION">{isEn ? 'App Notification' : 'Thông báo ứng dụng'}</option>
                </select>
              </div>
              <div>
                <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                  {isEn ? 'Message' : 'Nội dung tin nhắn'}
                </label>
                <textarea
                  rows={4}
                  value={contactMessage}
                  onChange={(e) => setContactMessage(e.target.value)}
                  placeholder={isEn ? 'Type your message...' : 'Nhập nội dung cần gửi...'}
                  className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[#5B52D6] resize-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowContactModal(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-default)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                disabled={!contactMessage.trim() || isBulkOperating}
                onClick={async () => {
                  const bodyText = contactMessage.trim()
                  if (!bodyText) return
                  const targets =
                    selectedCustomerIds.length > 0
                      ? selectedCustomerIds
                      : customers.map((c) => c.id)
                  setIsBulkOperating(true)
                  try {
                    await Promise.all(
                      targets.slice(0, 20).map((cid) =>
                        fetch(`/api/customers/${cid}/notes`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            body: `[Outreach - ${contactChannel}] ${bodyText}`,
                            isSensitive: false,
                          }),
                        }),
                      ),
                    )
                    setBulkFeedback({
                      type: 'SUCCESS',
                      message: isEn ? 'Message sent successfully!' : 'Đã gửi tin nhắn thành công!',
                    })
                    setShowContactModal(false)
                    setContactMessage('')
                  } catch {
                    setBulkFeedback({
                      type: 'ERROR',
                      message: isEn ? 'Failed to send message.' : 'Lỗi khi gửi tin nhắn.',
                    })
                  } finally {
                    setIsBulkOperating(false)
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[#5B52D6] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isBulkOperating ? (isEn ? 'Sending...' : 'Đang gửi...') : (isEn ? 'Send message' : 'Gửi ngay')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Bulk Assign Staff Modal ── */}
      {showAssignStaffModal && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-2xl p-6 max-w-sm w-full space-y-4 shadow-xl text-xs">
            <h3 className="font-bold text-base text-[var(--text-primary)] font-manrope">
              {isEn ? 'Assign staff member' : 'Phân công nhân sự'}
            </h3>
            <p className="text-[var(--text-muted)]">
              {isEn
                ? `Assign ${selectedCustomerIds.length} customer(s) to:`
                : `Phân công ${selectedCustomerIds.length} khách hàng cho:`}
            </p>
            <select
              value={selectedStaffId}
              onChange={(e) => setSelectedStaffId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-ring)]"
            >
              {staffMembers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({s.email || s.phone || (isEn ? 'Staff' : 'Nhân viên')})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAssignStaffModal(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                disabled={isBulkOperating}
                onClick={handleBulkAssignStaff}
                className="px-4 py-2 rounded-xl bg-[#5B52D6] text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                {isBulkOperating ? (isEn ? 'Assigning...' : 'Đang xử lý...') : (isEn ? 'Assign' : 'Phân công')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Bulk Add Tags Modal ── */}
      {showAddTagsModal && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl text-xs">
            <h3 className="font-bold text-base text-[var(--text-primary)] font-manrope">
              {isEn ? 'Add tags' : 'Thêm nhãn cho khách hàng'}
            </h3>
            <div className="space-y-2">
              <span className="font-semibold text-[var(--text-secondary)]">
                {isEn ? 'Select tags:' : 'Chọn nhãn có sẵn:'}
              </span>
              <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto p-2 border border-[var(--border-default)] rounded-xl">
                {availableTags.map((t) => {
                  const isChecked = tagsToAssign.includes(t.name)
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        setTagsToAssign((prev) =>
                          prev.includes(t.name) ? prev.filter((x) => x !== t.name) : [...prev, t.name]
                        )
                      }
                      className={`px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
                        isChecked
                          ? 'bg-[#5B52D6] text-white border-[#5B52D6]'
                          : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)]'
                      }`}
                    >
                      {t.name}
                    </button>
                  )
                })}
              </div>
            </div>
            <div>
              <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                {isEn ? 'Or add custom tag:' : 'Hoặc nhập nhãn mới:'}
              </label>
              <input
                type="text"
                placeholder={isEn ? 'e.g. VIP, new-lead' : 'VD: VIP, khach-moi'}
                value={newCustomTag}
                onChange={(e) => setNewCustomTag(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-ring)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddTagsModal(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                disabled={isBulkOperating}
                onClick={handleBulkAddTags}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                {isBulkOperating ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Add tags' : 'Thêm nhãn')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Bulk Remove Tags Modal ── */}
      {showRemoveTagsModal && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl text-xs">
            <h3 className="font-bold text-base text-[var(--text-primary)] font-manrope">
              {isEn ? 'Remove tags' : 'Gỡ nhãn khỏi khách hàng'}
            </h3>
            <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto p-2 border border-[var(--border-default)] rounded-xl">
              {availableTags.map((t) => {
                const isChecked = tagsToRemove.includes(t.name)
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      setTagsToRemove((prev) =>
                        prev.includes(t.name) ? prev.filter((x) => x !== t.name) : [...prev, t.name]
                      )
                    }
                    className={`px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
                      isChecked
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    {t.name}
                  </button>
                )
              })}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowRemoveTagsModal(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                disabled={isBulkOperating}
                onClick={handleBulkRemoveTags}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                {isBulkOperating ? (isEn ? 'Removing...' : 'Đang gỡ...') : (isEn ? 'Remove tags' : 'Gỡ nhãn')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Bulk Delete Confirm Modal ── */}
      {showDeleteConfirmModal && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-2xl p-6 max-w-sm w-full space-y-4 shadow-xl text-xs">
            <h3 className="font-bold text-base text-[var(--state-danger-text)] font-manrope">
              {isEn ? 'Delete selected customers?' : 'Xóa khách hàng đã chọn?'}
            </h3>
            <p className="text-[var(--text-secondary)]">
              {isEn
                ? `Are you sure you want to delete ${selectedCustomerIds.length} customer(s)? This action cannot be undone.`
                : `Bạn có chắc chắn muốn xóa ${selectedCustomerIds.length} khách hàng đã chọn? Thao tác này không thể hoàn tác.`}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteConfirmModal(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                disabled={isBulkOperating}
                onClick={handleBulkDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                {isBulkOperating ? (isEn ? 'Deleting...' : 'Đang xóa...') : (isEn ? 'Delete' : 'Xóa')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function CustomersPage() {
  const locale = useLocale()
  const isEn = locale === 'en'
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-[var(--text-muted)]">
          {isEn ? 'Loading CRM...' : 'Đang tải CRM...'}
        </div>
      }
    >
      <CustomersContent />
    </Suspense>
  )
}
