'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'

interface JourneyItem {
  id: string
  name: string
  subjectType: 'LEAD' | 'CUSTOMER'
  status: 'DRAFT' | 'PUBLISHED' | 'PAUSED' | 'ARCHIVED'
  activeVersionId: string | null
  version: number
  createdBy: string
  createdAt: string
  versions?: Array<{
    id: string
    versionNumber: number
    triggerDefinition: { type: string }
    status: string
  }>
  _count?: {
    enrollments: number
  }
}

export function AutomationsClient() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const TRIGGER_OPTIONS = [
    { value: 'lead.created', label: isEn ? 'Lead Created' : 'Khách tiềm năng mới tạo' },
    { value: 'lead.stage_changed', label: isEn ? 'Lead Stage Changed' : 'Khách chuyển giai đoạn phễu' },
    { value: 'lead.converted', label: isEn ? 'Lead Converted' : 'Khách chuyển đổi thành hội viên' },
    { value: 'customer.created', label: isEn ? 'Customer Created' : 'Hồ sơ học viên mới' },
    { value: 'customer.tag_added', label: isEn ? 'Customer Tag Added' : 'Gắn nhãn học viên' },
    { value: 'membership.started', label: isEn ? 'Membership Started' : 'Kích hoạt gói tập mới' },
    { value: 'membership.expiring', label: isEn ? 'Membership Expiring' : 'Gói tập sắp hết hạn' },
    { value: 'class.booking_created', label: isEn ? 'Class Booking Created' : 'Đặt lịch lớp học' },
    { value: 'class.booking_cancelled', label: isEn ? 'Class Booking Cancelled' : 'Hủy đặt lịch lớp học' },
    { value: 'appointment.confirmed', label: isEn ? 'Appointment Confirmed' : 'Xác nhận lịch hẹn 1:1' },
    { value: 'appointment.cancelled', label: isEn ? 'Appointment Cancelled' : 'Hủy lịch hẹn 1:1' },
    { value: 'invoice.overdue', label: isEn ? 'Invoice Overdue' : 'Hóa đơn quá hạn thanh toán' },
    { value: 'payment.received', label: isEn ? 'Payment Received' : 'Ghi nhận thanh toán thành công' },
  ]

  const [journeys, setJourneys] = useState<JourneyItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filterStatus, setFilterStatus] = useState<string>('ALL')

  // Create Journey Modal
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [name, setName] = useState('')
  const [subjectType, setSubjectType] = useState<'LEAD' | 'CUSTOMER'>('LEAD')
  const [triggerType, setTriggerType] = useState('lead.created')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function loadData() {
    try {
      setLoading(true)
      const url = filterStatus !== 'ALL' ? `/api/marketing/automations?status=${filterStatus}` : '/api/marketing/automations'
      const res = await fetch(url)
      if (!res.ok) throw new Error(isEn ? 'Failed to load journeys' : 'Không thể tải danh sách quy trình tự động')
      const json = await res.json()
      setJourneys(json.data || [])
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : (isEn ? 'Failed to load automations' : 'Không thể tải danh sách quy trình tự động'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [filterStatus])

  async function handleCreateJourney(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) {
      setFormError(isEn ? 'Please enter a journey name' : 'Vui lòng nhập tên chuỗi tự động')
      return
    }

    try {
      setSaving(true)
      setFormError(null)

      const payload = {
        name: name.trim(),
        subjectType,
        triggerDefinition: { type: triggerType },
        steps: [
          {
            actionType: 'CREATE_STAFF_TASK' as const,
            title: `Welcome ${subjectType === 'LEAD' ? 'Lead' : 'Customer'}`,
            description: 'Automated onboarding activity',
          },
        ],
      }

      const res = await fetch('/api/marketing/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (!res.ok) {
        const errJson = await res.json()
        throw new Error(errJson.error || (isEn ? 'Failed to create journey' : 'Không thể tạo chuỗi tự động'))
      }

      setShowCreateModal(false)
      setName('')
      loadData()
    } catch (e: unknown) {
      setFormError(e instanceof Error ? e.message : (isEn ? 'Error creating journey' : 'Có lỗi khi tạo chuỗi tự động'))
    } finally {
      setSaving(false)
    }
  }

  function getStatusBadge(status: JourneyItem['status']) {
    switch (status) {
      case 'PUBLISHED':
        return <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">{isEn ? 'PUBLISHED' : 'ĐÃ KÍCH HOẠT'}</span>
      case 'PAUSED':
        return <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">{isEn ? 'PAUSED' : 'TẠM DỪNG'}</span>
      case 'ARCHIVED':
        return <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-slate-100 text-slate-800 dark:bg-slate-900 dark:text-slate-300">{isEn ? 'ARCHIVED' : 'ĐÃ LƯU TRỮ'}</span>
      default:
        return <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-300">{isEn ? 'DRAFT' : 'BẢN NHÁP'}</span>
    }
  }

  return (
    <div className="space-y-6" data-testid="marketing-automations-view">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            {isEn ? 'Automation Journeys' : 'Chuỗi Tự Động Hóa (Automation Journeys)'}
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {isEn
              ? 'Automated customer journeys triggered by lifecycle and booking domain events.'
              : 'Quy trình tự động tương tác và chăm sóc học viên theo sự kiện và lịch học.'}
          </p>
        </div>
        <button
          onClick={() => setShowCreateModal(true)}
          className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
          data-testid="create-journey-button"
        >
          {isEn ? '+ New Journey' : '+ Tạo quy trình mới'}
        </button>
      </div>

      {/* Navigation Sub-tabs / Filters */}
      <div className="flex border-b border-zinc-200 dark:border-zinc-800 space-x-4">
        {[
          { key: 'ALL', label: isEn ? 'All Status' : 'Tất cả trạng thái' },
          { key: 'PUBLISHED', label: isEn ? 'Published' : 'Đang chạy' },
          { key: 'DRAFT', label: isEn ? 'Draft' : 'Bản nháp' },
          { key: 'PAUSED', label: isEn ? 'Paused' : 'Tạm dừng' },
          { key: 'ARCHIVED', label: isEn ? 'Archived' : 'Đã lưu trữ' },
        ].map((st) => (
          <button
            key={st.key}
            onClick={() => setFilterStatus(st.key)}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
              filterStatus === st.key
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
                : 'border-transparent text-zinc-500 hover:text-zinc-700 hover:border-zinc-300 dark:text-zinc-400'
            }`}
          >
            {st.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-md bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Journeys List */}
      {loading ? (
        <div className="py-12 text-center text-sm text-zinc-500">{isEn ? 'Loading automation journeys...' : 'Đang tải danh sách quy trình tự động...'}</div>
      ) : journeys.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 p-12 text-center dark:border-zinc-800">
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{isEn ? 'No automation journeys found' : 'Chưa có quy trình tự động nào'}</p>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {isEn
              ? 'Create an automation journey to trigger automated emails, tasks, and follow-ups.'
              : 'Tạo quy trình tự động đầu tiên để kích hoạt gửi email, giao việc nhân viên và nhắc nhở học viên.'}
          </p>
          <button
            onClick={() => setShowCreateModal(true)}
            className="mt-4 inline-flex items-center rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            {isEn ? 'Create First Journey' : 'Tạo quy trình đầu tiên'}
          </button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
          <table className="min-w-full divide-y divide-zinc-200 dark:divide-zinc-800">
            <thead className="bg-zinc-50 dark:bg-zinc-900/50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">{isEn ? 'Journey Name' : 'Tên quy trình'}</th>
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">{isEn ? 'Target' : 'Đối tượng'}</th>
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">{isEn ? 'Trigger Event' : 'Sự kiện kích hoạt'}</th>
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">{isEn ? 'Status' : 'Trạng thái'}</th>
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">{isEn ? 'Enrollments' : 'Lượt tham gia'}</th>
                <th className="px-6 py-3 text-right text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">{isEn ? 'Actions' : 'Thao tác'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {journeys.map((j) => {
                const latestVersion = j.versions?.[0]
                const triggerType = latestVersion?.triggerDefinition?.type ?? 'Custom Event'
                return (
                  <tr key={j.id} className="hover:bg-zinc-50/50 dark:hover:bg-zinc-900/20" data-testid={`journey-row-${j.id}`}>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <Link href={`/marketing/automations/${j.id}`} className="font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">
                        {j.name}
                      </Link>
                      <div className="text-xs text-zinc-400">v{latestVersion?.versionNumber ?? 1}</div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-zinc-600 dark:text-zinc-400">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                        {j.subjectType}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-zinc-600 dark:text-zinc-400">
                      <code className="text-xs bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">{triggerType}</code>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {getStatusBadge(j.status)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-zinc-600 dark:text-zinc-400">
                      {j._count?.enrollments ?? 0}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm">
                      <Link
                        href={`/marketing/automations/${j.id}`}
                        className="text-xs font-medium text-indigo-600 hover:text-indigo-800 dark:text-indigo-400"
                      >
                        {isEn ? 'View & Edit →' : 'Xem & Sửa →'}
                      </Link>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">{isEn ? 'Create Automation Journey' : 'Tạo Chuỗi Tự Động Hóa Mới'}</h2>
            <form onSubmit={handleCreateJourney} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">{isEn ? 'Journey Name' : 'Tên chuỗi tự động'}</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={isEn ? 'e.g. Lead Trial Follow-up' : 'VD: Chăm sóc khách tập thử'}
                  className="mt-1 block w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">{isEn ? 'Subject Type' : 'Đối tượng mục tiêu'}</label>
                <select
                  value={subjectType}
                  onChange={(e) => setSubjectType(e.target.value as 'LEAD' | 'CUSTOMER')}
                  className="mt-1 block w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                >
                  <option value="LEAD">{isEn ? 'LEAD (Sales Pipeline)' : 'Khách tiềm năng (LEAD)'}</option>
                  <option value="CUSTOMER">{isEn ? 'CUSTOMER (CRM Profile)' : 'Hội viên (CUSTOMER)'}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">{isEn ? 'Trigger Event' : 'Sự kiện kích hoạt'}</label>
                <select
                  value={triggerType}
                  onChange={(e) => setTriggerType(e.target.value)}
                  className="mt-1 block w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                >
                  {TRIGGER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label} ({opt.value})
                    </option>
                  ))}
                </select>
              </div>

              {formError && (
                <div className="rounded bg-red-50 p-2 text-xs text-red-600 dark:bg-red-950/50 dark:text-red-300">
                  {formError}
                </div>
              )}

              <div className="flex justify-end space-x-3 pt-4 border-t border-zinc-100 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-md border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                  data-testid="submit-create-journey"
                >
                  {saving ? (isEn ? 'Creating...' : 'Đang tạo...') : (isEn ? 'Create Journey' : 'Tạo quy trình')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
