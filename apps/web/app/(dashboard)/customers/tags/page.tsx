'use client'

import React, { useState, useMemo } from 'react'
import Link from 'next/link'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  ArrowLeft,
  Plus,
  MagnifyingGlass,
  SlidersHorizontal,
  DotsThreeVertical,
  Trash,
  PencilSimple,
  X,
  Check,
} from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'

interface CustomerTagItem {
  id: string
  name: string
  color: string
  description?: string | null
  count?: number
}

const DEFAULT_SCOPES = [
  'Appointments',
  'Video collections',
  'On-demand courses',
  'Customer',
  'Leads',
  'Memberships',
  'Products',
  'Classes',
  'Instructors',
]

const COLOR_PRESETS = [
  '#5b52d6',
  '#4f46e5',
  '#3b82f6',
  '#0ea5e9',
  '#10b981',
  '#84cc16',
  '#f59e0b',
  '#f97316',
  '#ef4444',
  '#ec4899',
  '#8b5cf6',
  '#64748b',
]

const SCOPE_LABELS_VI: Record<string, string> = {
  Appointments: 'Lịch hẹn',
  'Video collections': 'Bộ sưu tập video',
  'On-demand courses': 'Khóa học theo yêu cầu',
  Customer: 'Khách hàng',
  Leads: 'Khách tiềm năng',
  Memberships: 'Gói hội viên',
  Products: 'Sản phẩm',
  Classes: 'Lớp học',
  Instructors: 'Huấn luyện viên',
}

export default function TagsPage() {
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()

  const formatScopeLabel = (scope: string) => (isEn ? scope : (SCOPE_LABELS_VI[scope] || scope))

  const [search, setSearch] = useState('')
  const [onlyWithUsage, setOnlyWithUsage] = useState(false)
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([])
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null)

  // Modal State
  const [showModal, setShowModal] = useState(false)
  const [editingTag, setEditingTag] = useState<CustomerTagItem | null>(null)
  const [tagName, setTagName] = useState('')
  const [tagColor, setTagColor] = useState('#5b52d6')
  const [selectedScopes, setSelectedScopes] = useState<string[]>(DEFAULT_SCOPES)

  // Query Tags
  const { data: tagsRes, isLoading } = useQuery<{
    data: CustomerTagItem[]
  }>({
    queryKey: ['customers-tags'],
    queryFn: async () => {
      const res = await fetch('/api/crm/tags')
      if (!res.ok) return { data: [] }
      return res.json()
    },
  })

  const tags = tagsRes?.data || []

  // Filter tags
  const filteredTags = useMemo(() => {
    const q = search.toLowerCase().trim()
    return tags.filter((t) => {
      if (q && !t.name.toLowerCase().includes(q)) return false
      if (onlyWithUsage && (t.count ?? 0) <= 0) return false
      return true
    })
  }, [tags, search, onlyWithUsage])

  // Create / Update Mutation
  const saveMutation = useMutation({
    mutationFn: async (payload: {
      id?: string | undefined
      name: string
      color: string
      description: string
    }) => {
      const scopesStr = selectedScopes.join(', ')
      const res = await fetch('/api/crm/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: payload.name,
          color: payload.color,
          description: scopesStr,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to save tag' : 'Không thể lưu thẻ'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers-tags'] })
      handleCloseModal()
    },
    onError: (err: Error) => alert(err.message),
  })

  // Delete Mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/crm/tags/${id}`, { method: 'DELETE' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to delete tag' : 'Không thể xóa thẻ'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers-tags'] })
      setActiveMenuId(null)
    },
    onError: (err: Error) => alert(err.message),
  })

  const handleOpenCreate = () => {
    setEditingTag(null)
    setTagName('')
    setTagColor('#5b52d6')
    setSelectedScopes(DEFAULT_SCOPES)
    setShowModal(true)
  }

  const handleOpenEdit = (tag: CustomerTagItem) => {
    setEditingTag(tag)
    setTagName(tag.name)
    setTagColor(tag.color || '#5b52d6')
    if (tag.description) {
      const parsed = tag.description.split(',').map((s) => s.trim()).filter(Boolean)
      setSelectedScopes(parsed.length > 0 ? parsed : DEFAULT_SCOPES)
    } else {
      setSelectedScopes(DEFAULT_SCOPES)
    }
    setActiveMenuId(null)
    setShowModal(true)
  }

  const handleCloseModal = () => {
    setShowModal(false)
    setEditingTag(null)
    setTagName('')
    setTagColor('#5b52d6')
  }

  const toggleScope = (scope: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    )
  }

  const handleSelectAll = () => {
    if (selectedTagIds.length === filteredTags.length) {
      setSelectedTagIds([])
    } else {
      setSelectedTagIds(filteredTags.map((t) => t.id))
    }
  }

  const toggleSelectTag = (id: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  return (
    <div className="font-inter space-y-5 max-w-6xl mx-auto pb-12">
      {/* ── Top Header (STUVIN Image 3 Parity) ── */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/customers"
            className="p-1.5 -ml-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
            title={isEn ? 'Back to CRM' : 'Quay lại CRM'}
          >
            <ArrowLeft size={22} weight="bold" />
          </Link>
          <h1 className="text-2xl sm:text-[28px] font-bold text-[var(--text-primary)] font-manrope tracking-tight">
            {isEn ? 'Tags' : 'Thẻ phân loại'}
          </h1>
        </div>

        <Button
          variant="primary"
          size="md"
          icon={<Plus size={16} weight="bold" />}
          onClick={handleOpenCreate}
          className="bg-[#5B52D6] hover:bg-[#4d44c7] text-white rounded-xl font-semibold shadow-xs"
        >
          {isEn ? 'Create new tag' : 'Tạo thẻ mới'}
        </Button>
      </div>

      {/* ── Info Description Box (STUVIN Image 3 Parity) ── */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-5 shadow-xs">
        <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] leading-relaxed">
          {isEn
            ? 'Tags are a powerful tool that you can use to sort your offerings and reports, or to apply rules to specific customers. Tags can be associated with customers, classes, appointments, memberships, on-demand collections, and more. Use tags to filter sales reports, restrict customer access to specific classes, and to create discounts for customers with specific tags.'
            : 'Thẻ (Tags) là công cụ mạnh mẽ giúp phân loại dịch vụ, báo cáo và áp dụng quy tắc riêng cho từng khách hàng. Thẻ có thể liên kết với khách hàng, lớp học, lịch hẹn, gói hội viên, video và nhiều hơn nữa. Dùng thẻ để lọc báo cáo doanh thu, giới hạn quyền truy cập hoặc áp dụng chiết khấu đặc quyền.'}
        </p>
      </div>

      {/* ── Table Container Card (STUVIN Image 3 Parity) ── */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl shadow-xs overflow-hidden">
        {/* Action / Search Bar */}
        <div className="p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-3 border-b border-[var(--border-subtle)]">
          <div className="relative w-full sm:w-80">
            <MagnifyingGlass
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isEn ? 'Search by tag name...' : 'Tìm theo tên thẻ...'}
              className="w-full pl-9 pr-4 py-2 text-xs rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--focus-ring)] focus:ring-1 focus:ring-[var(--focus-ring)]/20 transition-all"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={() => setOnlyWithUsage((prev) => !prev)}
              aria-pressed={onlyWithUsage}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--state-info-bg)] hover:bg-[var(--state-info-bg)]/80 text-[var(--state-info-text)] text-xs font-semibold cursor-pointer transition-colors"
            >
              <SlidersHorizontal size={15} weight="bold" />
              <span>{onlyWithUsage ? (isEn ? 'Filter: In Use' : 'Lọc: Đang dùng') : (isEn ? 'Filters' : 'Bộ lọc')}</span>
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] font-semibold bg-[var(--bg-surface)]">
                <th className="py-3.5 px-5 w-12 text-center">
                  <input
                    type="checkbox"
                    checked={
                      filteredTags.length > 0 &&
                      selectedTagIds.length === filteredTags.length
                    }
                    onChange={handleSelectAll}
                    className="rounded text-[var(--brand-primary)] w-4 h-4 cursor-pointer"
                  />
                </th>
                <th className="py-3.5 px-5 font-semibold">
                  {isEn ? 'Tag name' : 'Tên thẻ'}
                </th>
                <th className="py-3.5 px-5 font-semibold">
                  {isEn ? 'Can be tagged' : 'Áp dụng cho'}
                </th>
                <th className="py-3.5 px-5 font-semibold">
                  {isEn ? 'Tag preview' : 'Xem trước thẻ'}
                </th>
                <th className="py-3.5 px-5 text-right w-16"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-xs text-[var(--text-muted)]">
                    {isEn ? 'Loading tags...' : 'Đang tải danh sách thẻ...'}
                  </td>
                </tr>
              ) : filteredTags.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-xs text-[var(--text-muted)]">
                    {isEn ? 'No tags found.' : 'Không có thẻ nào.'}
                  </td>
                </tr>
              ) : (
                filteredTags.map((tag) => {
                  const isChecked = selectedTagIds.includes(tag.id)
                  const rawScopes = tag.description
                    ? tag.description.split(',').map((s) => s.trim()).filter(Boolean)
                    : DEFAULT_SCOPES
                  const scopesList = rawScopes.map(formatScopeLabel).join(', ')

                  return (
                    <tr
                      key={tag.id}
                      className={`hover:bg-[var(--bg-surface-hover)] transition-colors ${
                        isChecked ? 'bg-[var(--brand-surface)]' : ''
                      }`}
                    >
                      <td className="py-3.5 px-5 text-center">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectTag(tag.id)}
                          className="rounded text-[var(--brand-primary)] w-4 h-4 cursor-pointer"
                        />
                      </td>
                      <td className="py-3.5 px-5 font-semibold text-[var(--text-primary)]">
                        {tag.name}
                      </td>
                      <td className="py-3.5 px-5 text-[var(--text-secondary)] text-xs max-w-md leading-relaxed">
                        {scopesList}
                      </td>
                      <td className="py-3.5 px-5">
                        <span
                          className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold text-white shadow-2xs"
                          style={{ backgroundColor: tag.color || '#5B52D6' }}
                        >
                          {tag.name}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right relative">
                        <button
                          type="button"
                          onClick={() =>
                            setActiveMenuId(activeMenuId === tag.id ? null : tag.id)
                          }
                          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
                        >
                          <DotsThreeVertical size={18} weight="bold" />
                        </button>

                        {activeMenuId === tag.id && (
                          <div className="absolute right-5 top-10 w-36 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl shadow-lg py-1 z-30 text-xs text-left">
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(tag)}
                              className="w-full text-left px-3 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 cursor-pointer font-medium"
                            >
                              <PencilSimple size={14} />
                              <span>{isEn ? 'Edit tag' : 'Chỉnh sửa'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (
                                  confirm(
                                    isEn
                                      ? `Delete tag "${tag.name}"?`
                                      : `Xác nhận xóa thẻ "${tag.name}"?`
                                  )
                                ) {
                                  deleteMutation.mutate(tag.id)
                                }
                              }}
                              className="w-full text-left px-3 py-2 text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] flex items-center gap-2 cursor-pointer font-medium"
                            >
                              <Trash size={14} />
                              <span>{isEn ? 'Delete tag' : 'Xóa thẻ'}</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Create / Edit Tag Modal ── */}
      {showModal && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 max-w-lg w-full shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                {editingTag
                  ? isEn
                    ? 'Edit tag'
                    : 'Chỉnh sửa thẻ'
                  : isEn
                  ? 'Create new tag'
                  : 'Tạo thẻ mới'}
              </h3>
              <button
                type="button"
                onClick={handleCloseModal}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg cursor-pointer"
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!tagName.trim()) return
                saveMutation.mutate({
                  id: editingTag?.id,
                  name: tagName.trim(),
                  color: tagColor,
                  description: selectedScopes.join(', '),
                })
              }}
              className="space-y-4 text-xs"
            >
              <div>
                <label className="font-semibold block mb-1.5 text-[var(--text-secondary)]">
                  {isEn ? 'Tag name *' : 'Tên thẻ *'}
                </label>
                <input
                  required
                  placeholder={isEn ? 'e.g. VIP, dance, pilates' : 'VD: VIP, dance, pilates'}
                  value={tagName}
                  onChange={(e) => setTagName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-ring)]"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1.5 text-[var(--text-secondary)]">
                  {isEn ? 'Tag color' : 'Màu sắc thẻ'}
                </label>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  {COLOR_PRESETS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setTagColor(color)}
                      className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                        tagColor === color ? 'scale-110 ring-2 ring-offset-2 ring-[var(--focus-ring)]' : ''
                      }`}
                      style={{ backgroundColor: color }}
                    >
                      {tagColor === color && <Check size={14} weight="bold" className="text-white" />}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={tagColor}
                    onChange={(e) => setTagColor(e.target.value)}
                    className="w-9 h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] cursor-pointer p-0.5"
                  />
                  <input
                    type="text"
                    value={tagColor}
                    onChange={(e) => setTagColor(e.target.value)}
                    placeholder="#5b52d6"
                    className="w-28 px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-[var(--text-primary)]"
                  />
                  <span
                    className="px-3 py-1 rounded-full text-xs font-semibold text-white ml-auto"
                    style={{ backgroundColor: tagColor }}
                  >
                    {tagName || (isEn ? 'Tag preview' : 'Xem trước')}
                  </span>
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1.5 text-[var(--text-secondary)]">
                  {isEn ? 'Can be tagged (Scopes)' : 'Phạm vi áp dụng thẻ'}
                </label>
                <div className="grid grid-cols-2 gap-2 bg-[var(--bg-surface-muted)] p-3 rounded-xl border border-[var(--border-default)]">
                  {DEFAULT_SCOPES.map((scope) => {
                    const isSelected = selectedScopes.includes(scope)
                    return (
                      <label
                        key={scope}
                        className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer py-1"
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleScope(scope)}
                          className="rounded text-[var(--brand-primary)] w-4 h-4 cursor-pointer"
                        />
                        <span>{formatScopeLabel(scope)}</span>
                      </label>
                    )
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="px-4 py-2 rounded-xl border border-[var(--border-strong)] text-[var(--text-secondary)] font-semibold cursor-pointer hover:bg-[var(--bg-surface-hover)]"
                >
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="submit"
                  disabled={saveMutation.isPending}
                  className="px-5 py-2 rounded-xl bg-[#5B52D6] text-white font-bold cursor-pointer hover:bg-[#4d44c7] disabled:opacity-50"
                >
                  {saveMutation.isPending
                    ? isEn
                      ? 'Saving...'
                      : 'Đang lưu...'
                    : isEn
                    ? 'Save tag'
                    : 'Lưu thẻ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
