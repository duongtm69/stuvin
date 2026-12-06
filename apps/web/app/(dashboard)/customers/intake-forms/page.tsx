'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  ArrowLeft,
  Plus,
  Trash,
  PencilSimple,
  X,
  FileText,
  CheckCircle,
  Copy,
  ArrowSquareOut,
  Eye,
  Check,
  ListPlus,
  ShieldCheck,
  Signature,
} from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'

interface FormFieldItem {
  id: string
  label: string
  type: 'TEXT' | 'TEXTAREA' | 'SELECT' | 'CHECKBOX' | 'DATE' | 'NUMBER' | 'WAIVER'
  required: boolean
  placeholder?: string
  options?: string[]
  waiverText?: string
}

interface IntakeFormItem {
  id: string
  title: string
  description: string | null
  fields: FormFieldItem[]
  isPublished: boolean
  isRequired: boolean
  serviceIds: string[]
  createdAt: string
  _count?: {
    submissions: number
  }
}

interface FormSubmissionItem {
  id: string
  formId: string
  customerName: string
  customerEmail: string | null
  customerPhone: string | null
  responses: Record<string, string | number | boolean | null>
  signatureUrl: string | null
  status: string
  submittedAt: string
  reviewedAt: string | null
  reviewedBy: string | null
  form?: {
    id: string
    title: string
    fields: FormFieldItem[]
  }
}

const getDefaultFields = (isEn: boolean): FormFieldItem[] => [
  {
    id: 'field_1',
    label: isEn ? 'Injury history & Musculoskeletal conditions' : 'Tiền sử chấn thương & Vấn đề cơ xương khớp',
    type: 'TEXTAREA',
    required: true,
    placeholder: isEn
      ? 'Please specify any past surgeries, lower back pain, knee issues...'
      : 'Vui lòng ghi rõ nếu bạn từng có tiền sử phẫu thuật, đau thắt lưng, khớp gối...',
  },
  {
    id: 'field_2',
    label: isEn ? 'Primary training goal' : 'Mục tiêu luyện tập chính',
    type: 'SELECT',
    required: true,
    options: isEn
      ? ['Weight loss & Toning', 'Flexibility & Relaxation', 'Injury recovery / Rehab', 'Endurance & Fitness']
      : ['Giảm cân & Săn chắc cơ', 'Tăng độ dẻo dai & Thư giãn', 'Phục hồi chấn thương / Trị liệu', 'Cải thiện sức bền & Thể lực'],
  },
  {
    id: 'field_3',
    label: isEn ? 'Liability Waiver & Health Safety Agreement' : 'Cam kết miễn trừ trách nhiệm & An toàn sức khỏe',
    type: 'WAIVER',
    required: true,
    waiverText: isEn
      ? 'I confirm that my personal health condition is suitable to participate in studio sessions. I agree to follow instructor safety guidelines and release the studio from liability arising from exercising beyond my physical capacity.'
      : 'Tôi xác nhận tình trạng sức khỏe cá nhân hoàn toàn phù hợp để tham gia các buổi tập tại studio. Tôi cam kết tuân thủ hướng dẫn an toàn của giáo viên và miễn trừ trách nhiệm phát sinh do tự ý tập luyện vượt quá khả năng thể chất.',
  },
]

export default function IntakeFormsPage() {
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()

  // Modal & Drawer State
  const [showBuilderModal, setShowBuilderModal] = useState(false)
  const [editingForm, setEditingForm] = useState<IntakeFormItem | null>(null)
  const [selectedFormForSubmissions, setSelectedFormForSubmissions] = useState<IntakeFormItem | null>(null)
  const [viewingSubmission, setViewingSubmission] = useState<FormSubmissionItem | null>(null)
  const [copiedLink, setCopiedLink] = useState<string | null>(null)

  // Builder Form State
  const [formTitle, setFormTitle] = useState('')
  const [formDescription, setFormDescription] = useState('')
  const [isPublished, setIsPublished] = useState(true)
  const [isRequired, setIsRequired] = useState(false)
  const [fields, setFields] = useState<FormFieldItem[]>(() => getDefaultFields(isEn))

  const formatFieldType = (type: FormFieldItem['type']) => {
    switch (type) {
      case 'TEXT': return isEn ? 'Short text' : 'Văn bản ngắn'
      case 'TEXTAREA': return isEn ? 'Long text' : 'Đoạn dài'
      case 'SELECT': return isEn ? 'Dropdown' : 'Danh sách chọn'
      case 'CHECKBOX': return isEn ? 'Checkbox' : 'Hộp kiểm'
      case 'DATE': return isEn ? 'Date' : 'Ngày tháng'
      case 'NUMBER': return isEn ? 'Number' : 'Số'
      case 'WAIVER': return isEn ? 'Waiver & Signature' : 'Cam kết & Chữ ký'
      default: return type
    }
  }

  // Query Forms
  const { data: formsRes, isLoading } = useQuery<{ data: IntakeFormItem[] }>({
    queryKey: ['intake-forms'],
    queryFn: async () => {
      const res = await fetch('/api/customers/intake-forms')
      if (!res.ok) return { data: [] }
      return res.json()
    },
  })
  const forms = formsRes?.data || []

  // Query Submissions for selected form
  const { data: submissionsRes, isLoading: isLoadingSubmissions } = useQuery<{
    data: FormSubmissionItem[]
    total: number
  }>({
    queryKey: ['form-submissions', selectedFormForSubmissions?.id],
    queryFn: async () => {
      if (!selectedFormForSubmissions) return { data: [], total: 0 }
      const res = await fetch(`/api/customers/intake-forms/${selectedFormForSubmissions.id}/submissions`)
      if (!res.ok) return { data: [], total: 0 }
      return res.json()
    },
    enabled: Boolean(selectedFormForSubmissions),
  })
  const submissions = submissionsRes?.data || []

  // Create / Update Mutation
  const saveFormMutation = useMutation({
    mutationFn: async (payload: {
      title: string
      description: string
      fields: FormFieldItem[]
      isPublished: boolean
      isRequired: boolean
    }) => {
      if (editingForm) {
        const res = await fetch(`/api/customers/intake-forms/${editingForm.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to update form' : 'Không thể cập nhật biểu mẫu'))
        return json
      } else {
        const res = await fetch('/api/customers/intake-forms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to create form' : 'Không thể tạo biểu mẫu'))
        return json
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['intake-forms'] })
      handleCloseBuilder()
    },
    onError: (err: Error) => alert(err.message),
  })

  // Delete Mutation
  const deleteFormMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/customers/intake-forms/${id}`, { method: 'DELETE' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to delete form' : 'Không thể xóa biểu mẫu'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['intake-forms'] })
    },
    onError: (err: Error) => alert(err.message),
  })

  // Review Submission Mutation
  const reviewMutation = useMutation({
    mutationFn: async (subId: string) => {
      const res = await fetch(`/api/customers/intake-forms/submissions/${subId}/review`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to review submission' : 'Không thể duyệt phản hồi'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['form-submissions', selectedFormForSubmissions?.id] })
      if (viewingSubmission) {
        setViewingSubmission({ ...viewingSubmission, status: 'REVIEWED', reviewedBy: isEn ? 'Manager' : 'Quản lý' })
      }
    },
    onError: (err: Error) => alert(err.message),
  })

  const handleOpenCreate = () => {
    setEditingForm(null)
    setFormTitle(isEn ? 'New Student Intake Form' : 'Biểu mẫu tiếp nhận học viên mới')
    setFormDescription(
      isEn
        ? 'Please fill out your health history and physical conditions before your first session.'
        : 'Vui lòng cung cấp tiền sử chấn thương và mục tiêu thể lực trước buổi tập đầu tiên.'
    )
    setIsPublished(true)
    setIsRequired(true)
    setFields(getDefaultFields(isEn))
    setShowBuilderModal(true)
  }

  const handleOpenEdit = (form: IntakeFormItem) => {
    setEditingForm(form)
    setFormTitle(form.title)
    setFormDescription(form.description || '')
    setIsPublished(form.isPublished)
    setIsRequired(form.isRequired)
    setFields(Array.isArray(form.fields) ? form.fields : [])
    setShowBuilderModal(true)
  }

  const handleCloseBuilder = () => {
    setShowBuilderModal(false)
    setEditingForm(null)
  }

  const handleAddField = (type: FormFieldItem['type']) => {
    const newField: FormFieldItem = {
      id: `field_${Date.now()}`,
      label:
        type === 'TEXT'
          ? isEn ? 'Occupation / Lifestyle' : 'Nghề nghiệp / Lối sống'
          : type === 'TEXTAREA'
          ? isEn ? 'Additional health notes' : 'Ghi chú thêm về sức khỏe'
          : type === 'SELECT'
          ? isEn ? 'Training experience level' : 'Mức độ kinh nghiệm luyện tập'
          : type === 'DATE'
          ? isEn ? 'Date of birth' : 'Ngày sinh'
          : type === 'WAIVER'
          ? isEn ? 'Safety Agreement & Studio Terms' : 'Bản cam kết an toàn & Điều khoản studio'
          : isEn ? 'Additional information' : 'Thông tin bổ sung',
      type,
      required: true,
      ...(type === 'SELECT'
        ? {
            options: isEn
              ? ['Never exercised before', 'Under 6 months', 'Over 1 year']
              : ['Chưa từng tập bao giờ', 'Tập dưới 6 tháng', 'Tập trên 1 năm'],
          }
        : {}),
      ...(type === 'WAIVER'
        ? {
            waiverText: isEn
              ? 'I have read and agree to all studio policies and terms.'
              : 'Tôi đã đọc và đồng ý với tất cả quy định của studio.',
          }
        : {}),
    }
    setFields([...fields, newField])
  }

  const handleRemoveField = (id: string) => {
    setFields(fields.filter((f) => f.id !== id))
  }

  const handleCopyLink = (formId: string) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    const link = `${origin}/forms/${formId}`
    navigator.clipboard.writeText(link)
    setCopiedLink(formId)
    setTimeout(() => setCopiedLink(null), 2500)
  }

  return (
    <div className="font-inter space-y-6 max-w-6xl mx-auto pb-16">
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
              {isEn ? 'Intake Forms & Waivers' : 'Biểu mẫu tiếp nhận & Cam kết'}
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {isEn
                ? 'Create customized intake surveys, medical waivers, and collect digital signatures seamlessly.'
                : 'Tạo khảo sát thể trạng, cam kết miễn trừ trách nhiệm (waiver) và thu thập chữ ký số của học viên.'}
            </p>
          </div>
        </div>

        <Button
          variant="primary"
          size="md"
          icon={<Plus size={16} weight="bold" />}
          onClick={handleOpenCreate}
          className="bg-[#5B52D6] hover:bg-[#4d44c7] text-white rounded-xl font-semibold shadow-xs"
        >
          {isEn ? 'Create Intake Form' : 'Tạo biểu mẫu mới'}
        </Button>
      </div>

      {/* ── Forms List Card ── */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h2 className="text-sm font-bold text-[var(--text-primary)] font-manrope flex items-center gap-2">
            <FileText size={18} className="text-[var(--brand-text)]" />
            <span>{isEn ? 'Active Intake Forms' : 'Danh sách biểu mẫu tiếp nhận đang hoạt động'}</span>
          </h2>
          <span className="text-xs text-[var(--text-muted)] font-medium">
            {forms.length} {isEn ? 'forms' : 'biểu mẫu'}
          </span>
        </div>

        {isLoading ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">
            {isEn ? 'Loading intake forms...' : 'Đang tải danh sách biểu mẫu...'}
          </div>
        ) : forms.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center mx-auto">
              <FileText size={24} weight="bold" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {isEn ? 'No intake forms created yet' : 'Chưa có biểu mẫu tiếp nhận nào'}
              </p>
              <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
                {isEn
                  ? 'Build your first intake form with custom questions and health waivers for new students.'
                  : 'Tạo biểu mẫu đầu tiên để tự động thu thập thông tin sức khỏe và cam kết miễn trừ trách nhiệm.'}
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              icon={<Plus size={15} weight="bold" />}
              onClick={handleOpenCreate}
              className="bg-[#5B52D6] hover:bg-[#4d44c7] text-white rounded-xl font-semibold"
            >
              {isEn ? 'Create First Form' : 'Tạo biểu mẫu đầu tiên'}
            </Button>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {forms.map((form) => (
              <div
                key={form.id}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[var(--bg-surface-hover)] transition-colors"
              >
                <div className="space-y-1.5 max-w-xl">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-[var(--text-primary)] font-manrope">{form.title}</h3>
                    {form.isPublished ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--state-success-bg)] text-[var(--state-success-text)]">
                        {isEn ? 'Published' : 'Đang nhận phản hồi'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
                        {isEn ? 'Draft' : 'Bản nháp'}
                      </span>
                    )}
                    {form.isRequired && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--state-warning-bg)] text-[var(--state-warning-text)]">
                        {isEn ? 'Mandatory' : 'Bắt buộc trước buổi học'}
                      </span>
                    )}
                  </div>
                  {form.description && (
                    <p className="text-xs text-[var(--text-muted)] line-clamp-1">{form.description}</p>
                  )}
                  <div className="flex items-center gap-4 text-[11px] text-[var(--text-muted)]">
                    <span>
                      {Array.isArray(form.fields) ? form.fields.length : 0} {isEn ? 'questions' : 'trường câu hỏi'}
                    </span>
                    <span>•</span>
                    <span className="text-[var(--brand-text)] font-medium">
                      {form._count?.submissions || 0} {isEn ? 'submissions received' : 'lượt điền đã nhận'}
                    </span>
                    <span>•</span>
                    <span>{new Date(form.createdAt).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyLink(form.id)}
                    className="p-2 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer text-xs font-semibold flex items-center gap-1.5"
                    title={isEn ? 'Copy public link' : 'Sao chép đường dẫn gửi học viên'}
                  >
                    {copiedLink === form.id ? (
                      <>
                        <Check size={14} className="text-[var(--state-success-text)] font-bold" />
                        <span className="text-[var(--state-success-text)]">{isEn ? 'Copied' : 'Đã sao chép'}</span>
                      </>
                    ) : (
                      <>
                        <Copy size={14} />
                        <span>{isEn ? 'Share link' : 'Gửi link'}</span>
                      </>
                    )}
                  </button>

                  <Link
                    href={`/forms/${form.id}`}
                    target="_blank"
                    className="p-2 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer text-xs"
                    title={isEn ? 'Preview form' : 'Xem trước biểu mẫu'}
                  >
                    <ArrowSquareOut size={16} />
                  </Link>

                  <button
                    type="button"
                    onClick={() => setSelectedFormForSubmissions(form)}
                    className="px-3 py-2 rounded-xl bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] font-semibold text-xs transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <Eye size={15} />
                    <span>
                      {isEn ? 'Submissions' : 'Xem phản hồi'} ({form._count?.submissions || 0})
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenEdit(form)}
                    className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
                    title={isEn ? 'Edit form' : 'Chỉnh sửa'}
                  >
                    <PencilSimple size={16} />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (
                        confirm(
                          isEn
                            ? 'Delete this intake form? Past submissions will be preserved.'
                            : 'Xác nhận xóa biểu mẫu này? Các phản hồi cũ vẫn được lưu trong hệ thống.'
                        )
                      ) {
                        deleteFormMutation.mutate(form.id)
                      }
                    }}
                    className="p-2 rounded-xl text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] transition-colors cursor-pointer"
                    title={isEn ? 'Delete form' : 'Xóa biểu mẫu'}
                  >
                    <Trash size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Submissions Drawer / Modal ── */}
      {selectedFormForSubmissions && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl max-w-4xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="p-5 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                  {isEn ? 'Submissions for:' : 'Danh sách phản hồi biểu mẫu:'} {selectedFormForSubmissions.title}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {submissions.length} {isEn ? 'submissions received' : 'lượt điền đã ghi nhận trong cơ sở dữ liệu'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedFormForSubmissions(null)
                  setViewingSubmission(null)
                }}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg cursor-pointer"
              >
                <X size={20} weight="bold" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1">
              {isLoadingSubmissions ? (
                <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                  {isEn ? 'Loading submissions...' : 'Đang tải phản hồi...'}
                </div>
              ) : submissions.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                  {isEn ? 'No submissions yet.' : 'Chưa có học viên nào gửi phản hồi cho biểu mẫu này.'}
                </div>
              ) : viewingSubmission ? (
                /* Submission Detail View */
                <div className="space-y-5 text-xs">
                  <button
                    type="button"
                    onClick={() => setViewingSubmission(null)}
                    className="inline-flex items-center gap-1.5 text-xs text-[var(--brand-text)] font-semibold hover:underline cursor-pointer"
                  >
                    <ArrowLeft size={14} />
                    <span>{isEn ? 'Back to all submissions' : 'Quay lại danh sách phản hồi'}</span>
                  </button>

                  <div className="p-4 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] flex items-center justify-between flex-wrap gap-3">
                    <div>
                      <h4 className="text-sm font-bold text-[var(--text-primary)]">{viewingSubmission.customerName}</h4>
                      <div className="text-[var(--text-muted)] text-[11px] mt-0.5 space-x-3">
                        <span>{viewingSubmission.customerPhone || '—'}</span>
                        <span>•</span>
                        <span>{viewingSubmission.customerEmail || '—'}</span>
                        <span>•</span>
                        <span>{new Date(viewingSubmission.submittedAt).toLocaleString(isEn ? 'en-US' : 'vi-VN')}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {viewingSubmission.status === 'REVIEWED' ? (
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--state-success-bg)] text-[var(--state-success-text)] font-bold text-[11px]">
                          <CheckCircle size={14} weight="fill" />
                          <span>{isEn ? 'Reviewed' : 'Đã duyệt hồ sơ'}</span>
                        </span>
                      ) : (
                        <Button
                          variant="primary"
                          size="sm"
                          icon={<CheckCircle size={14} weight="bold" />}
                          onClick={() => reviewMutation.mutate(viewingSubmission.id)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl"
                        >
                          {isEn ? 'Mark as Reviewed' : 'Xác nhận đã duyệt'}
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Field Responses */}
                  <div className="space-y-3">
                    <h5 className="font-bold text-[var(--text-primary)] uppercase tracking-wider text-[11px]">
                      {isEn ? 'Responses & Answers' : 'Câu trả lời của học viên'}
                    </h5>

                    {selectedFormForSubmissions.fields.map((field) => {
                      const val = viewingSubmission.responses[field.id]
                      return (
                        <div key={field.id} className="p-3.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-1">
                          <span className="font-semibold text-[var(--text-secondary)] block">{field.label}</span>
                          <p className="text-[var(--text-primary)] leading-relaxed font-medium">
                            {val !== undefined && val !== null
                              ? typeof val === 'boolean'
                                ? val
                                  ? isEn ? '✓ Yes / Agreed' : '✓ Có / Đồng ý'
                                  : isEn ? '✗ No' : '✗ Không'
                                : String(val)
                              : '—'}
                          </p>
                        </div>
                      )
                    })}

                    {viewingSubmission.signatureUrl && (
                      <div className="p-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-2">
                        <span className="font-semibold text-[var(--text-secondary)] block flex items-center gap-1.5">
                          <Signature size={16} className="text-[var(--state-success-text)]" />
                          <span>{isEn ? 'Digital Signature' : 'Chữ ký điện tử của học viên'}</span>
                        </span>
                        <div className="p-3 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl inline-block">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={viewingSubmission.signatureUrl}
                            alt={isEn ? 'Student Digital Signature' : 'Chữ ký điện tử của học viên'}
                            className="max-h-24 max-w-xs object-contain"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* Submissions Table */
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-default)] text-[var(--text-muted)] font-semibold">
                      <th className="py-2.5 px-3">{isEn ? 'Customer' : 'Học viên'}</th>
                      <th className="py-2.5 px-3">{isEn ? 'Phone & Email' : 'Liên hệ'}</th>
                      <th className="py-2.5 px-3">{isEn ? 'Submitted Date' : 'Thời gian gửi'}</th>
                      <th className="py-2.5 px-3">{isEn ? 'Status' : 'Trạng thái'}</th>
                      <th className="py-2.5 px-3 text-right"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {submissions.map((sub) => (
                      <tr key={sub.id} className="hover:bg-[var(--bg-surface-hover)]">
                        <td className="py-3 px-3 font-semibold text-[var(--text-primary)]">{sub.customerName}</td>
                        <td className="py-3 px-3 text-[var(--text-secondary)]">{sub.customerPhone || sub.customerEmail || '—'}</td>
                        <td className="py-3 px-3 text-[var(--text-muted)]">
                          {new Date(sub.submittedAt).toLocaleString(isEn ? 'en-US' : 'vi-VN')}
                        </td>
                        <td className="py-3 px-3">
                          {sub.status === 'REVIEWED' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--state-success-bg)] text-[var(--state-success-text)] text-[10px] font-bold">
                              ✓ {isEn ? 'Reviewed' : 'Đã duyệt'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] text-[10px] font-bold">
                              {isEn ? 'New' : 'Mới nộp'}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => setViewingSubmission(sub)}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] font-bold transition-colors cursor-pointer text-xs"
                          >
                            {isEn ? 'View' : 'Chi tiết'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Dynamic Form Builder Modal ── */}
      {showBuilderModal && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 max-w-3xl w-full shadow-2xl space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div className="flex items-center gap-2">
                <FileText size={20} className="text-[var(--brand-text)]" />
                <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                  {editingForm
                    ? isEn
                      ? 'Edit Intake Form'
                      : 'Chỉnh sửa biểu mẫu tiếp nhận'
                    : isEn
                    ? 'Dynamic Intake Form Builder'
                    : 'Thiết kế biểu mẫu tiếp nhận'}
                </h3>
              </div>
              <button
                type="button"
                onClick={handleCloseBuilder}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg cursor-pointer"
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!formTitle.trim()) return
                saveFormMutation.mutate({
                  title: formTitle.trim(),
                  description: formDescription.trim(),
                  fields,
                  isPublished,
                  isRequired,
                })
              }}
              className="space-y-5 text-xs"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                    {isEn ? 'Form Title *' : 'Tên biểu mẫu tiếp nhận *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-ring)]"
                  />
                </div>

                <div className="flex items-center gap-6 pt-5">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isPublished}
                      onChange={(e) => setIsPublished(e.target.checked)}
                      className="rounded text-[var(--brand-primary)] w-4 h-4"
                    />
                    <span className="font-semibold text-[var(--text-primary)]">
                      {isEn ? 'Active & Published' : 'Kích hoạt nhận phản hồi'}
                    </span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isRequired}
                      onChange={(e) => setIsRequired(e.target.checked)}
                      className="rounded text-[var(--brand-primary)] w-4 h-4"
                    />
                    <span className="font-semibold text-[var(--text-primary)]">
                      {isEn ? 'Mandatory for booking' : 'Bắt buộc điền trước khi học'}
                    </span>
                  </label>
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                  {isEn ? 'Description / Guidance' : 'Mô tả & Hướng dẫn dành cho học viên'}
                </label>
                <textarea
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-ring)] resize-none"
                />
              </div>

              {/* Dynamic Fields Section */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-2">
                  <span className="font-bold text-[var(--text-primary)] text-xs uppercase tracking-wider flex items-center gap-1.5">
                    <ListPlus size={16} className="text-[var(--brand-text)]" />
                    <span>{isEn ? 'Form Questions & Fields' : 'Các trường câu hỏi & Cam kết'}</span>
                  </span>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleAddField('TEXT')}
                      className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] font-semibold transition-colors cursor-pointer text-[11px]"
                    >
                      {isEn ? '+ Short text' : '+ Văn bản ngắn'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddField('TEXTAREA')}
                      className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] font-semibold transition-colors cursor-pointer text-[11px]"
                    >
                      {isEn ? '+ Long text' : '+ Đoạn dài'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddField('SELECT')}
                      className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] font-semibold transition-colors cursor-pointer text-[11px]"
                    >
                      {isEn ? '+ Dropdown' : '+ Danh sách chọn'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddField('WAIVER')}
                      className="px-2.5 py-1 rounded-lg bg-[var(--state-success-bg)] hover:bg-[var(--state-success-bg)]/80 text-[var(--state-success-text)] font-bold transition-colors cursor-pointer text-[11px] flex items-center gap-1"
                    >
                      <ShieldCheck size={13} weight="bold" />
                      <span>{isEn ? '+ Waiver & Signature' : '+ Cam kết & Chữ ký'}</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                  {fields.map((field, idx) => (
                    <div
                      key={field.id}
                      className="p-3.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)] space-y-2 relative"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[var(--text-muted)]">
                          {idx + 1}. {formatFieldType(field.type)}
                        </span>
                        <div className="flex items-center gap-3">
                          <label className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={field.required}
                              onChange={(e) => {
                                setFields((current) => current.map((item) => item.id === field.id ? { ...item, required: e.target.checked } : item))
                              }}
                              className="rounded text-[var(--brand-primary)] w-3.5 h-3.5"
                            />
                            <span>{isEn ? 'Required' : 'Bắt buộc'}</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => handleRemoveField(field.id)}
                            className="p-1 text-[var(--text-muted)] hover:text-[var(--state-danger-text)] rounded cursor-pointer"
                          >
                            <Trash size={14} />
                          </button>
                        </div>
                      </div>

                      <input
                        type="text"
                        value={field.label}
                        onChange={(e) => {
                          setFields((current) => current.map((item) => item.id === field.id ? { ...item, label: e.target.value } : item))
                        }}
                        className="w-full px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium focus:outline-none focus:border-[var(--focus-ring)]"
                      />

                      {field.type === 'WAIVER' && (
                        <textarea
                          rows={2}
                          value={field.waiverText || ''}
                          onChange={(e) => {
                            setFields((current) => current.map((item) => item.id === field.id ? { ...item, waiverText: e.target.value } : item))
                          }}
                          placeholder={isEn ? 'Waiver policy text...' : 'Nội dung điều khoản miễn trừ trách nhiệm...'}
                          className="w-full px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs focus:outline-none focus:border-[var(--state-success-text)]"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-default)]">
                <button
                  type="button"
                  onClick={handleCloseBuilder}
                  className="px-4 py-2 rounded-xl border border-[var(--border-strong)] text-[var(--text-secondary)] font-semibold cursor-pointer hover:bg-[var(--bg-surface-hover)]"
                >
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="submit"
                  disabled={saveFormMutation.isPending}
                  className="px-5 py-2 rounded-xl bg-[#5B52D6] hover:bg-[#4d44c7] text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {saveFormMutation.isPending
                    ? isEn
                      ? 'Saving...'
                      : 'Đang lưu...'
                    : isEn
                    ? 'Save Form'
                    : 'Lưu biểu mẫu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
