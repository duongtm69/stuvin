'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  ArrowLeft,
  Plus,
  MagnifyingGlass,
  SlidersHorizontal,
  DownloadSimple,
  DotsThreeVertical,
  Trash,
  PencilSimple,
  X,
  Lock,
  LockKey,
  Copy,
  FirstAid,
  NotePencil,
  CaretDown,
  CaretUp,
  Sparkle,
  CheckCircle,
} from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'

function useDebounce<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState(value)
  React.useEffect(() => {
    const handler = setTimeout(() => setDebouncedValue(value), delay)
    return () => clearTimeout(handler)
  }, [value, delay])
  return debouncedValue
}

interface CustomerNoteItem {
  id: string
  customerId: string
  body: string
  authorName: string
  isSensitive: boolean
  createdAt: string
  noteType?: 'GENERAL' | 'SOAP'
  subjective?: string | null
  objective?: string | null
  assessment?: string | null
  plan?: string | null
  appointmentId?: string | null
  classSessionId?: string | null
  isLocked?: boolean
  lockedAt?: string | null
  lockedByName?: string | null
  customer?: {
    id: string
    fullName: string
    phone: string | null
    email: string | null
  }
}

interface SoapTemplate {
  id: string
  title: string
  description: string
  subjective: string
  objective: string
  assessment: string
  plan: string
}

export default function CustomerNotesPage() {
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()

  const [activeTab, setActiveTab] = useState<'ALL' | 'SOAP' | 'GENERAL'>('ALL')
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounce(search, 300)
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null)
  const [expandedSoapId, setExpandedSoapId] = useState<string | null>(null)

  // Modal State
  const [showAddModal, setShowAddModal] = useState(false)
  const [editingNote, setEditingNote] = useState<CustomerNoteItem | null>(null)
  const [selectedCustomerId, setSelectedCustomerId] = useState('')
  const [noteType, setNoteType] = useState<'GENERAL' | 'SOAP'>('GENERAL')
  const [noteBody, setNoteBody] = useState('')
  const [isSensitive, setIsSensitive] = useState(false)

  // SOAP Fields
  const [subjective, setSubjective] = useState('')
  const [objective, setObjective] = useState('')
  const [assessment, setAssessment] = useState('')
  const [plan, setPlan] = useState('')

  // Query Notes
  const { data: notesRes, isLoading } = useQuery<{
    data: CustomerNoteItem[]
    total: number
  }>({
    queryKey: ['customer-notes', { search: debouncedSearch, noteType: activeTab === 'ALL' ? undefined : activeTab }],
    queryFn: async () => {
      const p = new URLSearchParams()
      if (debouncedSearch) p.set('search', debouncedSearch)
      if (activeTab !== 'ALL') p.set('noteType', activeTab)
      const res = await fetch(`/api/crm/notes?${p.toString()}`)
      if (!res.ok) return { data: [], total: 0 }
      return res.json()
    },
  })

  const notes = notesRes?.data || []

  // Query Templates
  const { data: templatesRes } = useQuery<{ data: SoapTemplate[] }>({
    queryKey: ['soap-templates'],
    queryFn: async () => {
      const res = await fetch('/api/crm/notes/templates')
      if (!res.ok) return { data: [] }
      return res.json()
    },
    enabled: showAddModal && noteType === 'SOAP',
  })
  const soapTemplates = templatesRes?.data || []

  // Query customers for adding note
  const { data: customersRes } = useQuery<{
    items: Array<{ id: string; fullName: string; phone?: string; email?: string }>
  }>({
    queryKey: ['customers-picker'],
    queryFn: async () => {
      const res = await fetch('/api/customers?pageSize=100')
      if (!res.ok) return { items: [] }
      return res.json()
    },
    enabled: showAddModal,
  })

  const customerOptions = customersRes?.items || []

  // Create Mutation
  const createMutation = useMutation({
    mutationFn: async (payload: {
      customerId: string
      body: string
      isSensitive: boolean
      noteType: 'GENERAL' | 'SOAP'
      subjective?: string
      objective?: string
      assessment?: string
      plan?: string
    }) => {
      const res = await fetch('/api/crm/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to create note' : 'Không thể tạo ghi chú'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customer-notes'] })
      handleCloseModal()
    },
    onError: (err: Error) => alert(err.message),
  })

  // Update Mutation
  const updateMutation = useMutation({
    mutationFn: async ({
      id,
      body,
      subjective,
      objective,
      assessment,
      plan,
    }: {
      id: string
      body?: string
      subjective?: string
      objective?: string
      assessment?: string
      plan?: string
    }) => {
      const res = await fetch(`/api/crm/notes/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body, subjective, objective, assessment, plan }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to update note' : 'Không thể cập nhật ghi chú'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customer-notes'] })
      handleCloseModal()
    },
    onError: (err: Error) => alert(err.message),
  })

  // Lock Mutation
  const lockMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/crm/notes/${id}/lock`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to lock note' : 'Không thể khóa ghi chú'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customer-notes'] })
      setActiveMenuId(null)
    },
    onError: (err: Error) => alert(err.message),
  })

  // Clone Mutation
  const cloneMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/crm/notes/${id}/clone`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to clone note' : 'Không thể nhân bản ghi chú'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customer-notes'] })
      setActiveMenuId(null)
    },
    onError: (err: Error) => alert(err.message),
  })

  // Delete Mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/crm/notes/${id}`, { method: 'DELETE' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to delete note' : 'Không thể xóa ghi chú'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customer-notes'] })
      setActiveMenuId(null)
    },
    onError: (err: Error) => alert(err.message),
  })

  const handleOpenAdd = (type: 'GENERAL' | 'SOAP' = 'GENERAL') => {
    setEditingNote(null)
    setSelectedCustomerId(customerOptions[0]?.id || '')
    setNoteType(type)
    setNoteBody('')
    setSubjective('')
    setObjective('')
    setAssessment('')
    setPlan('')
    setIsSensitive(false)
    setShowAddModal(true)
  }

  const handleOpenEdit = (note: CustomerNoteItem) => {
    if (note.isLocked) {
      alert(isEn ? 'This note is locked and cannot be edited.' : 'Ghi chú này đã bị khóa pháp lý, không thể chỉnh sửa.')
      return
    }
    setEditingNote(note)
    setSelectedCustomerId(note.customerId)
    setNoteType(note.noteType === 'SOAP' ? 'SOAP' : 'GENERAL')
    setNoteBody(note.body)
    setSubjective(note.subjective || '')
    setObjective(note.objective || '')
    setAssessment(note.assessment || '')
    setPlan(note.plan || '')
    setIsSensitive(Boolean(note.isSensitive))
    setActiveMenuId(null)
    setShowAddModal(true)
  }

  const handleCloseModal = () => {
    setShowAddModal(false)
    setEditingNote(null)
    setSelectedCustomerId('')
    setNoteBody('')
    setSubjective('')
    setObjective('')
    setAssessment('')
    setPlan('')
    setIsSensitive(false)
  }

  const handleApplyTemplate = (tmpl: SoapTemplate) => {
    setSubjective(tmpl.subjective)
    setObjective(tmpl.objective)
    setAssessment(tmpl.assessment)
    setPlan(tmpl.plan)
    if (!noteBody) setNoteBody(tmpl.title)
  }

  // Export to CSV
  const handleExportCSV = () => {
    if (notes.length === 0) {
      alert(isEn ? 'No notes available to export.' : 'Không có ghi chú nào để xuất CSV.')
      return
    }

    const headers = isEn
      ? ['Type', 'Customer Name', 'Phone', 'Email', 'Author', 'Created At', 'Locked', 'Sensitive', 'Note Body / S-O-A-P']
      : ['Loại', 'Tên khách hàng', 'Điện thoại', 'Email', 'Người tạo', 'Thời gian tạo', 'Đã khóa', 'Bảo mật', 'Nội dung / S-O-A-P']
    const rows = notes.map((n) => [
      n.noteType || 'GENERAL',
      `"${(n.customer?.fullName || '').replace(/"/g, '""')}"`,
      `"${(n.customer?.phone || '').replace(/"/g, '""')}"`,
      `"${(n.customer?.email || '').replace(/"/g, '""')}"`,
      `"${(n.authorName || '').replace(/"/g, '""')}"`,
      `"${new Date(n.createdAt).toLocaleString(isEn ? 'en-US' : 'vi-VN').replace(/"/g, '""')}"`,
      n.isLocked ? (isEn ? 'Yes' : 'Có') : (isEn ? 'No' : 'Không'),
      n.isSensitive ? (isEn ? 'Yes' : 'Có') : (isEn ? 'No' : 'Không'),
      `"${(n.noteType === 'SOAP' ? `[S]: ${n.subjective || ''} | [O]: ${n.objective || ''} | [A]: ${n.assessment || ''} | [P]: ${n.plan || ''}` : n.body).replace(/"/g, '""')}"`,
    ])

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.setAttribute('href', url)
    link.setAttribute('download', `customer_notes_${new Date().toISOString().slice(0, 10)}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  return (
    <div className="font-inter space-y-5 max-w-6xl mx-auto pb-12">
      {/* ── Top Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/customers"
            className="p-1.5 -ml-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
            title={isEn ? 'Back to CRM' : 'Quay lại CRM'}
          >
            <ArrowLeft size={22} weight="bold" />
          </Link>
          <div>
            <h1 className="text-2xl sm:text-[28px] font-bold text-[var(--text-primary)] font-manrope tracking-tight">
              {isEn ? 'Clinical & Customer Notes' : 'Hồ sơ Ghi chú & SOAP Y khoa'}
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {isEn
                ? 'Clinical SOAP therapy notes, general interactions, and legal locking compliance.'
                : 'Theo dõi tiến trình trị liệu chuẩn y khoa SOAP, ghi chú trao đổi và khóa pháp lý.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outlined"
            size="md"
            icon={<FirstAid size={16} weight="bold" className="text-[var(--state-success-text)]" />}
            onClick={() => handleOpenAdd('SOAP')}
            className="rounded-xl font-semibold border-[var(--state-success-border)] text-[var(--state-success-text)] hover:bg-[var(--state-success-bg)] shadow-xs"
          >
            {isEn ? '+ New SOAP note' : '+ Ghi chú SOAP'}
          </Button>

          <Button
            variant="primary"
            size="md"
            icon={<Plus size={16} weight="bold" />}
            onClick={() => handleOpenAdd('GENERAL')}
            className="bg-[#5B52D6] hover:bg-[#4d44c7] text-white rounded-xl font-semibold shadow-xs"
          >
            {isEn ? 'Add note' : 'Thêm ghi chú'}
          </Button>
        </div>
      </div>

      {/* ── Tabs Filter Bar ── */}
      <div className="flex items-center gap-2 border-b border-[var(--border-default)] pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('ALL')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'ALL'
              ? 'bg-[#5B52D6] text-white shadow-xs'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
          }`}
        >
          {isEn ? 'All Notes' : 'Tất cả ghi chú'}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('SOAP')}
          className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'SOAP'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
          }`}
        >
          <FirstAid size={14} weight="bold" />
          <span>{isEn ? 'SOAP Therapy Notes' : 'Ghi chú Trị liệu (SOAP)'}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('GENERAL')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'GENERAL'
              ? 'bg-[#5B52D6] text-white shadow-xs'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
          }`}
        >
          {isEn ? 'General Notes' : 'Ghi chú thông thường'}
        </button>
      </div>

      {/* ── Table Container Card ── */}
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
              placeholder={isEn ? 'Search customer or clinical content...' : 'Tìm học viên hoặc nội dung SOAP...'}
              className="w-full pl-9 pr-4 py-2 text-xs rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--focus-ring)] focus:ring-1 focus:ring-[var(--focus-ring)]/20 transition-all"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={() => setActiveTab((prev) => (prev === 'ALL' ? 'SOAP' : prev === 'SOAP' ? 'GENERAL' : 'ALL'))}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--state-info-bg)] hover:bg-[var(--state-info-bg)]/80 text-[var(--state-info-text)] text-xs font-semibold cursor-pointer transition-colors"
            >
              <SlidersHorizontal size={15} weight="bold" />
              <span>{isEn ? 'Filters' : 'Bộ lọc'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] text-xs font-semibold cursor-pointer transition-colors"
            >
              <DownloadSimple size={15} weight="bold" />
              <span>{isEn ? 'Export to CSV' : 'Xuất CSV'}</span>
            </button>
          </div>
        </div>

        {/* Content / Table */}
        {isLoading ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">
            {isEn ? 'Loading customer notes...' : 'Đang tải danh sách ghi chú...'}
          </div>
        ) : notes.length === 0 ? (
          <div className="p-6 text-[13px] text-[var(--text-secondary)]">
            {isEn ? 'There are no notes matching your criteria.' : 'Không có ghi chú nào phù hợp tiêu chí.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] font-semibold bg-[var(--bg-surface)]">
                  <th className="py-3.5 px-5 font-semibold">
                    {isEn ? 'Customer' : 'Khách hàng'}
                  </th>
                  <th className="py-3.5 px-5 font-semibold">
                    {isEn ? 'Type & Summary' : 'Loại & Nội dung ghi chú'}
                  </th>
                  <th className="py-3.5 px-5 font-semibold">
                    {isEn ? 'Author' : 'Người tạo'}
                  </th>
                  <th className="py-3.5 px-5 font-semibold">
                    {isEn ? 'Created date' : 'Thời gian'}
                  </th>
                  <th className="py-3.5 px-5 text-right w-16"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {notes.map((item) => {
                  const isSoap = item.noteType === 'SOAP'
                  const isExpanded = expandedSoapId === item.id

                  return (
                    <React.Fragment key={item.id}>
                      <tr className="hover:bg-[var(--bg-surface-hover)] transition-colors">
                        <td className="py-3.5 px-5 font-medium text-[var(--text-primary)] whitespace-nowrap align-top">
                          <div>{item.customer?.fullName || (isEn ? 'Customer' : 'Khách hàng')}</div>
                          <div className="text-xs text-[var(--text-muted)]">
                            {item.customer?.phone || item.customer?.email || '—'}
                          </div>
                        </td>
                        <td className="py-3.5 px-5 text-[var(--text-secondary)] max-w-md align-top">
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {isSoap ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--state-success-bg)] text-[var(--state-success-text)]">
                                  <FirstAid size={11} weight="bold" />
                                  SOAP
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
                                  <NotePencil size={11} />
                                  {isEn ? 'General' : 'Thường'}
                                </span>
                              )}

                              {item.isLocked && (
                                <span
                                  title={
                                    item.lockedByName
                                      ? isEn
                                        ? `Locked by ${item.lockedByName}`
                                        : `Khóa bởi ${item.lockedByName}`
                                      : isEn
                                      ? 'Locked'
                                      : 'Đã khóa'
                                  }
                                  className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--brand-surface)] text-[var(--brand-text)]"
                                >
                                  <LockKey size={11} weight="fill" />
                                  {isEn ? 'Locked' : 'Đã khóa'}
                                </span>
                              )}

                              {item.isSensitive && (
                                <span
                                  title={isEn ? 'Confidential note' : 'Ghi chú nội bộ mật'}
                                  className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] shrink-0"
                                >
                                  <Lock size={10} weight="bold" />
                                  {isEn ? 'Confidential' : 'Nội bộ'}
                                </span>
                              )}
                            </div>

                            <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                              {item.body}
                            </p>

                            {isSoap && (
                              <button
                                type="button"
                                onClick={() => setExpandedSoapId(isExpanded ? null : item.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--state-success-text)] hover:underline cursor-pointer pt-0.5"
                              >
                                {isExpanded ? (
                                  <>
                                    <span>{isEn ? 'Hide SOAP details' : 'Thu gọn chi tiết SOAP'}</span>
                                    <CaretUp size={12} weight="bold" />
                                  </>
                                ) : (
                                  <>
                                    <span>{isEn ? 'View S-O-A-P breakdown' : 'Xem chi tiết 4 phần S-O-A-P'}</span>
                                    <CaretDown size={12} weight="bold" />
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-5 text-[var(--text-muted)] text-xs whitespace-nowrap align-top">
                          {item.authorName}
                        </td>
                        <td className="py-3.5 px-5 text-[var(--text-muted)] text-xs whitespace-nowrap align-top">
                          {new Date(item.createdAt).toLocaleString(isEn ? 'en-US' : 'vi-VN', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="py-3.5 px-5 text-right relative align-top">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveMenuId(activeMenuId === item.id ? null : item.id)
                            }
                            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
                          >
                            <DotsThreeVertical size={18} weight="bold" />
                          </button>

                          {activeMenuId === item.id && (
                            <div className="absolute right-5 top-10 w-44 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl shadow-xl py-1 z-30 text-xs text-left">
                              {!item.isLocked && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEdit(item)}
                                  className="w-full text-left px-3 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 cursor-pointer font-medium"
                                >
                                  <PencilSimple size={14} />
                                  <span>{isEn ? 'Edit note' : 'Sửa ghi chú'}</span>
                                </button>
                              )}

                              {!item.isLocked && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (
                                      confirm(
                                        isEn
                                          ? 'Lock this note? Once locked, medical notes cannot be modified or deleted.'
                                          : 'Khóa ghi chú này? Sau khi khóa pháp lý, ghi chú sẽ không thể sửa hoặc xóa.'
                                      )
                                    ) {
                                      lockMutation.mutate(item.id)
                                    }
                                  }}
                                  className="w-full text-left px-3 py-2 text-[var(--brand-text)] hover:bg-[var(--brand-surface)] flex items-center gap-2 cursor-pointer font-medium"
                                >
                                  <LockKey size={14} />
                                  <span>{isEn ? 'Lock Note (Legal)' : 'Khóa pháp lý'}</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => cloneMutation.mutate(item.id)}
                                className="w-full text-left px-3 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] flex items-center gap-2 cursor-pointer font-medium"
                              >
                                <Copy size={14} />
                                <span>{isEn ? 'Duplicate note' : 'Nhân bản ghi chú'}</span>
                              </button>

                              {!item.isLocked && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (
                                      confirm(
                                        isEn
                                          ? 'Delete this customer note?'
                                          : 'Xác nhận xóa ghi chú này?'
                                      )
                                    ) {
                                      deleteMutation.mutate(item.id)
                                    }
                                  }}
                                  className="w-full text-left px-3 py-2 text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] flex items-center gap-2 cursor-pointer font-medium border-t border-[var(--border-subtle)]"
                                >
                                  <Trash size={14} />
                                  <span>{isEn ? 'Delete note' : 'Xóa ghi chú'}</span>
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>

                      {/* Expandable SOAP Breakdown */}
                      {isSoap && isExpanded && (
                        <tr className="bg-[var(--state-success-bg)]/40">
                          <td colSpan={5} className="px-5 py-4 border-b border-[var(--state-success-border)]">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                              <div className="p-3 bg-[var(--bg-surface)] rounded-xl border border-[var(--state-success-border)] shadow-2xs space-y-1">
                                <span className="font-bold text-[var(--state-success-text)] uppercase tracking-wider text-[11px] block">
                                  {isEn ? 'S — Subjective (Symptoms & Feedback)' : 'S — Chủ quan (Cảm nhận & Triệu chứng)'}
                                </span>
                                <p className="text-[var(--text-secondary)] leading-relaxed">
                                  {item.subjective || '—'}
                                </p>
                              </div>

                              <div className="p-3 bg-[var(--bg-surface)] rounded-xl border border-[var(--state-success-border)] shadow-2xs space-y-1">
                                <span className="font-bold text-[var(--state-success-text)] uppercase tracking-wider text-[11px] block">
                                  {isEn ? 'O — Objective (Clinical Observation & Mobility)' : 'O — Khách quan (Khảo sát lâm sàng & Vận động)'}
                                </span>
                                <p className="text-[var(--text-secondary)] leading-relaxed">
                                  {item.objective || '—'}
                                </p>
                              </div>

                              <div className="p-3 bg-[var(--bg-surface)] rounded-xl border border-[var(--state-success-border)] shadow-2xs space-y-1">
                                <span className="font-bold text-[var(--state-success-text)] uppercase tracking-wider text-[11px] block">
                                  {isEn ? 'A — Assessment (Diagnosis & Progress)' : 'A — Đánh giá (Đánh giá & Chẩn đoán)'}
                                </span>
                                <p className="text-[var(--text-secondary)] leading-relaxed">
                                  {item.assessment || '—'}
                                </p>
                              </div>

                              <div className="p-3 bg-[var(--bg-surface)] rounded-xl border border-[var(--state-success-border)] shadow-2xs space-y-1">
                                <span className="font-bold text-[var(--state-success-text)] uppercase tracking-wider text-[11px] block">
                                  {isEn ? 'P — Plan (Treatment & Exercises)' : 'P — Kế hoạch (Kế hoạch trị liệu & Bài tập)'}
                                </span>
                                <p className="text-[var(--text-secondary)] leading-relaxed">
                                  {item.plan || '—'}
                                </p>
                              </div>
                            </div>
                            {item.lockedByName && (
                              <div className="mt-2 text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
                                <CheckCircle size={13} weight="fill" className="text-[var(--state-success-text)]" />
                                <span>
                                  {isEn
                                    ? `Signed and locked by ${item.lockedByName} on ${new Date(item.lockedAt || item.createdAt).toLocaleString('en-US')}`
                                    : `Đã ký duyệt và khóa pháp lý bởi ${item.lockedByName} lúc ${new Date(item.lockedAt || item.createdAt).toLocaleString('vi-VN')}`}
                                </span>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Add / Edit Note Modal (With SOAP Support) ── */}
      {showAddModal && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 max-w-2xl w-full shadow-2xl space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div className="flex items-center gap-2">
                {noteType === 'SOAP' ? (
                  <FirstAid size={20} weight="fill" className="text-[var(--state-success-text)]" />
                ) : (
                  <NotePencil size={20} className="text-[var(--brand-text)]" />
                )}
                <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                  {editingNote
                    ? isEn
                      ? 'Edit Note'
                      : 'Chỉnh sửa ghi chú'
                    : noteType === 'SOAP'
                    ? isEn
                      ? 'New Clinical SOAP Note'
                      : 'Tạo phiếu ghi chú trị liệu SOAP'
                    : isEn
                    ? 'Add Customer Note'
                    : 'Thêm ghi chú khách hàng'}
                </h3>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg cursor-pointer"
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            {/* Note Type Toggle (Only when creating) */}
            {!editingNote && (
              <div className="grid grid-cols-2 gap-2 p-1 bg-[var(--bg-surface-muted)] rounded-xl text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setNoteType('GENERAL')}
                  className={`py-2 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    noteType === 'GENERAL'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <NotePencil size={15} />
                  <span>{isEn ? 'General Note' : 'Ghi chú thông thường'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNoteType('SOAP')}
                  className={`py-2 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    noteType === 'SOAP'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <FirstAid size={15} weight="bold" />
                  <span>{isEn ? 'Clinical SOAP Note' : 'Ghi chú SOAP y khoa'}</span>
                </button>
              </div>
            )}

            {/* Template Selector for SOAP */}
            {noteType === 'SOAP' && !editingNote && soapTemplates.length > 0 && (
              <div className="p-3 bg-[var(--state-success-bg)] rounded-xl border border-[var(--state-success-border)] space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 text-[var(--state-success-text)] font-bold">
                  <Sparkle size={14} weight="fill" />
                  <span>{isEn ? 'Predefined Clinical Templates:' : 'Chọn mẫu SOAP có sẵn:'}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {soapTemplates.map((tmpl) => (
                    <button
                      key={tmpl.id}
                      type="button"
                      onClick={() => handleApplyTemplate(tmpl)}
                      className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--state-success-border)] text-[var(--state-success-text)] font-medium hover:bg-[var(--state-success-bg)] transition-colors cursor-pointer text-[11px]"
                    >
                      {tmpl.title}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (editingNote) {
                  updateMutation.mutate({
                    id: editingNote.id,
                    body: noteBody.trim(),
                    ...(noteType === 'SOAP' ? {
                      subjective: subjective.trim(),
                      objective: objective.trim(),
                      assessment: assessment.trim(),
                      plan: plan.trim(),
                    } : {}),
                  })
                } else {
                  if (!selectedCustomerId) {
                    alert(isEn ? 'Please choose a customer' : 'Vui lòng chọn khách hàng')
                    return
                  }
                  createMutation.mutate({
                    customerId: selectedCustomerId,
                    body: noteBody.trim(),
                    noteType,
                    ...(noteType === 'SOAP' ? {
                      subjective: subjective.trim(),
                      objective: objective.trim(),
                      assessment: assessment.trim(),
                      plan: plan.trim(),
                    } : {}),
                    isSensitive,
                  })
                }
              }}
              className="space-y-4 text-xs"
            >
              {!editingNote && (
                <div>
                  <label className="font-semibold block mb-1.5 text-[var(--text-secondary)]">
                    {isEn ? 'Customer *' : 'Khách hàng / Học viên *'}
                  </label>
                  <select
                    required
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-ring)]"
                  >
                    <option value="">{isEn ? '-- Select customer --' : '-- Chọn khách hàng --'}</option>
                    {customerOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName} {c.phone ? `(${c.phone})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* General Note Input */}
              {noteType === 'GENERAL' ? (
                <div>
                  <label className="font-semibold block mb-1.5 text-[var(--text-secondary)]">
                    {isEn ? 'Note content *' : 'Nội dung ghi chú *'}
                  </label>
                  <textarea
                    required
                    rows={4}
                    placeholder={
                      isEn
                        ? 'Write details about customer preferences, medical history, requests...'
                        : 'Nhập chi tiết yêu cầu, sở thích, thể trạng của khách hàng...'
                    }
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-ring)] resize-none"
                  />
                </div>
              ) : (
                /* SOAP 4-Field Grid */
                <div className="space-y-3">
                  <div>
                    <label className="font-semibold block mb-1 text-[var(--state-success-text)]">
                      {isEn ? 'Session Summary / Title *' : 'Tiêu đề / Tóm tắt buổi trị liệu *'}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={isEn ? 'e.g. Session 3 - Lower back rehabilitation' : 'VD: Buổi 3 - Trị liệu phục hồi cột sống lưng'}
                      value={noteBody}
                      onChange={(e) => setNoteBody(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--state-success-text)]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                        {isEn ? 'S — Subjective (Symptoms & Feedback)' : 'S — Chủ quan (Cảm nhận & Triệu chứng)'}
                      </label>
                      <textarea
                        rows={3}
                        placeholder={isEn ? 'Client reported pain scale, symptoms, feedback...' : 'Học viên chia sẻ mức độ đau, cảm nhận sau buổi trước...'}
                        value={subjective}
                        onChange={(e) => setSubjective(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--state-success-text)] resize-none"
                      />
                    </div>

                    <div>
                      <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                        {isEn ? 'O — Objective (Clinical Observation & Mobility)' : 'O — Khách quan (Khảo sát lâm sàng & Vận động)'}
                      </label>
                      <textarea
                        rows={3}
                        placeholder={isEn ? 'Posture observation, range of motion, tests...' : 'Biên độ gập duỗi, quan sát tư thế, đo lường...'}
                        value={objective}
                        onChange={(e) => setObjective(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--state-success-text)] resize-none"
                      />
                    </div>

                    <div>
                      <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                        {isEn ? 'A — Assessment (Diagnosis & Progress)' : 'A — Đánh giá (Đánh giá & Chẩn đoán)'}
                      </label>
                      <textarea
                        rows={3}
                        placeholder={isEn ? 'Progress analysis, diagnosis, biomechanics...' : 'Chẩn đoán cơ xương khớp, tiến độ hồi phục...'}
                        value={assessment}
                        onChange={(e) => setAssessment(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--state-success-text)] resize-none"
                      />
                    </div>

                    <div>
                      <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                        {isEn ? 'P — Plan (Treatment & Exercises)' : 'P — Kế hoạch (Kế hoạch trị liệu & Bài tập)'}
                      </label>
                      <textarea
                        rows={3}
                        placeholder={isEn ? 'Home exercises, next appointment, modifications...' : 'Bài tập về nhà, tư thế cần tránh, lịch hẹn tới...'}
                        value={plan}
                        onChange={(e) => setPlan(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--state-success-text)] resize-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              {!editingNote && (
                <label className="flex items-center gap-2.5 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={isSensitive}
                    onChange={(e) => setIsSensitive(e.target.checked)}
                    className="rounded text-[var(--brand-primary)] w-4 h-4"
                  />
                  <span className="text-xs text-[var(--text-secondary)]">
                    {isEn
                      ? 'Confidential / Medical privacy (Only authorized staff can view)'
                      : 'Đánh dấu bảo mật hồ sơ y khoa (Chỉ nhân sự quản lý & trị liệu xem được)'}
                  </span>
                </label>
              )}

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
                  disabled={createMutation.isPending || updateMutation.isPending}
                  className={`px-5 py-2 rounded-xl text-white font-bold cursor-pointer disabled:opacity-50 ${
                    noteType === 'SOAP'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-[#5B52D6] hover:bg-[#4d44c7]'
                  }`}
                >
                  {createMutation.isPending || updateMutation.isPending
                    ? isEn
                      ? 'Saving...'
                      : 'Đang lưu...'
                    : isEn
                    ? 'Save note'
                    : 'Lưu ghi chú'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
