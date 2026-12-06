'use client'

import { useState, useRef, useEffect } from 'react'
import { useLocale } from 'next-intl'
import {
  X,
  ChatTeardropDots,
  PaperPlaneTilt,
  CaretDown,
  Question,
  CircleNotch,
  CheckCircle,
  File,
  Trash,
} from '@phosphor-icons/react'
import { openTawkChat } from '@/components/support/tawk-chat'

interface FeedbackModalProps {
  open: boolean
  onClose: () => void
}

interface AttachedFile {
  name: string
  size: number
  type: string
  url: string // Base64 data URL or uploaded URL
}

const BUSINESS_VALUE_OPTIONS = [
  { labelEn: 'Time savings', labelVi: 'Tiết kiệm thời gian', value: 'TIME_SAVINGS' },
  { labelEn: 'Revenue increase', labelVi: 'Tăng doanh thu', value: 'REVENUE_INCREASE' },
  { labelEn: 'Legal/regulatory compliance', labelVi: 'Tuân thủ pháp lý / quy định', value: 'LEGAL_REGULATORY_COMPLIANCE' },
  { labelEn: 'Improved end-user experience', labelVi: 'Cải thiện trải nghiệm người dùng', value: 'IMPROVED_END_USER_EXPERIENCE' },
  { labelEn: 'Other', labelVi: 'Khác', value: 'OTHER' },
]

const URGENCY_OPTIONS = [
  { labelEn: 'Desirable', labelVi: 'Mong muốn', value: 'DESIRABLE' },
  { labelEn: 'Important', labelVi: 'Quan trọng', value: 'IMPORTANT' },
  { labelEn: 'Critical', labelVi: 'Khẩn cấp', value: 'CRITICAL' },
]

export function FeedbackModal({ open, onClose }: FeedbackModalProps) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [subject, setSubject] = useState('')
  const [problemContext, setProblemContext] = useState('')
  const [proposedSolution, setProposedSolution] = useState('')
  const [businessValue, setBusinessValue] = useState<string>('')
  const [urgency, setUrgency] = useState<string>('')
  const [attachments, setAttachments] = useState<AttachedFile[]>([])

  const [businessValueDropdownOpen, setBusinessValueDropdownOpen] = useState(false)
  const [urgencyDropdownOpen, setUrgencyDropdownOpen] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitSuccess, setSubmitSuccess] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const bvRef = useRef<HTMLDivElement>(null)
  const urgencyRef = useRef<HTMLDivElement>(null)

  // Reset form when modal opens or closes
  useEffect(() => {
    if (open) {
      setSubject('')
      setProblemContext('')
      setProposedSolution('')
      setBusinessValue('')
      setUrgency('')
      setAttachments([])
      setSubmitSuccess(false)
      setErrorMessage(null)
      setIsSubmitting(false)
      setBusinessValueDropdownOpen(false)
      setUrgencyDropdownOpen(false)
    }
  }, [open])

  // Close dropdowns on outside click
  useEffect(() => {
    if (!open) return
    function handleClickOutside(e: MouseEvent) {
      if (bvRef.current && !bvRef.current.contains(e.target as Node)) {
        setBusinessValueDropdownOpen(false)
      }
      if (urgencyRef.current && !urgencyRef.current.contains(e.target as Node)) {
        setUrgencyDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [open])

  // Close on ESC
  useEffect(() => {
    if (!open) return
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open) return null

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return

    Array.from(files).forEach((file) => {
      // 10MB limit per file
      if (file.size > 10 * 1024 * 1024) {
        setErrorMessage(
          isVi
            ? `Tập tin "${file.name}" vượt quá giới hạn 10MB.`
            : `File "${file.name}" exceeds the 10MB limit.`
        )
        return
      }

      const reader = new FileReader()
      reader.onload = () => {
        setAttachments((prev) => [
          ...prev,
          {
            name: file.name,
            size: file.size,
            type: file.type,
            url: reader.result as string,
          },
        ])
      }
      reader.readAsDataURL(file)
    })
  }

  const handleRemoveAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index))
  }

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!subject.trim()) {
      setErrorMessage(isVi ? 'Vui lòng nhập tiêu đề góp ý.' : 'Please enter a subject.')
      return
    }
    if (!problemContext.trim()) {
      setErrorMessage(isVi ? 'Vui lòng mô tả vấn đề hoặc bối cảnh.' : 'Please describe the problem or context.')
      return
    }

    try {
      setIsSubmitting(true)
      setErrorMessage(null)

      const payload = {
        subject: subject.trim(),
        problemContext: problemContext.trim(),
        proposedSolution: proposedSolution.trim() || null,
        businessValue: businessValue || null,
        urgency: urgency || null,
        pageUrl: typeof window !== 'undefined' ? window.location.href : null,
        attachments: attachments.map((a) => ({
          name: a.name,
          url: a.url,
          size: a.size,
          type: a.type,
        })),
      }

      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || (isVi ? 'Có lỗi xảy ra khi gửi phản hồi.' : 'An error occurred while sending feedback.'))
      }

      setSubmitSuccess(true)
      setTimeout(() => {
        onClose()
      }, 1600)
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : (isVi ? 'Không thể gửi phản hồi. Vui lòng thử lại.' : 'Unable to send feedback. Please try again.')
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const selectedBvOpt = BUSINESS_VALUE_OPTIONS.find((o) => o.value === businessValue)
  const selectedBvLabel = selectedBvOpt ? (isVi ? selectedBvOpt.labelVi : selectedBvOpt.labelEn) : undefined
  const selectedUrgencyOpt = URGENCY_OPTIONS.find((o) => o.value === urgency)
  const selectedUrgencyLabel = selectedUrgencyOpt ? (isVi ? selectedUrgencyOpt.labelVi : selectedUrgencyOpt.labelEn) : undefined

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 99999,
        padding: '16px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '560px',
          maxHeight: '90vh',
          backgroundColor: 'var(--color-surface, #FFFFFF)',
          borderRadius: '16px',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          animation: 'fadeInModal 180ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '18px 24px',
            borderBottom: '1px solid var(--color-border, #E2E8F0)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                backgroundColor: '#EEF2FF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#6366F1',
              }}
            >
              <ChatTeardropDots size={20} weight="fill" />
            </div>
            <h2
              style={{
                fontFamily: 'var(--font-manrope, -apple-system, sans-serif)',
                fontSize: '18px',
                fontWeight: 700,
                color: 'var(--color-text-primary, #0F172A)',
                margin: 0,
                letterSpacing: '-0.01em',
              }}
            >
              {isVi ? 'Góp ý về trang này' : 'Feedback on this page'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: '#64748B',
              padding: '6px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background-color 150ms ease, color 150ms ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = '#F1F5F9'
              e.currentTarget.style.color = '#0F172A'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent'
              e.currentTarget.style.color = '#64748B'
            }}
          >
            <X size={18} weight="bold" />
          </button>
        </div>

        {/* Body Content */}
        <div
          style={{
            padding: '20px 24px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}
        >
          {submitSuccess ? (
            <div
              style={{
                padding: '40px 20px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                gap: '12px',
              }}
            >
              <CheckCircle size={48} weight="fill" color="#10B981" />
              <h3 style={{ fontSize: '18px', fontWeight: 700, margin: 0, color: '#0F172A' }}>
                {isVi ? 'Cảm ơn bạn đã đóng góp ý kiến!' : 'Thank you for your feedback!'}
              </h3>
              <p style={{ fontSize: '14px', color: '#64748B', margin: 0, maxWidth: '400px' }}>
                {isVi
                  ? 'Phản hồi của bạn đã được gửi trực tiếp đến đội ngũ phát triển sản phẩm STUVIN. Chúng tôi sẽ xem xét và liên hệ sớm nhất nếu cần thêm thông tin.'
                  : 'Your feedback has been sent directly to the STUVIN product team. We will review it and reach out if we need any further details.'}
              </p>
            </div>
          ) : (
            <form id="feedback-form" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Blue Info Banner */}
              <div
                style={{
                  backgroundColor: '#EFF6FF',
                  border: '1px solid #BFDBFE',
                  borderRadius: '8px',
                  padding: '12px 14px',
                  fontSize: '13px',
                  lineHeight: '1.5',
                  color: '#1E40AF',
                }}
              >
                {isVi
                  ? 'Cảm ơn bạn đã gửi góp ý! Phản hồi của bạn sẽ được chuyển trực tiếp tới đội ngũ sản phẩm STUVIN. Vui lòng mô tả cụ thể nhất có thể để chúng tôi hỗ trợ hiệu quả.'
                  : 'Thank you for providing feedback! Your feedback will be sent directly to our product team. Please be as specific as possible; we will reach out to you for further clarification if necessary.'}
              </div>

              {/* Yellow Support Note Banner */}
              <div
                style={{
                  backgroundColor: '#FFFBEB',
                  border: '1px solid #FDE68A',
                  borderRadius: '8px',
                  padding: '10px 14px',
                  fontSize: '13px',
                  lineHeight: '1.4',
                  color: '#92400E',
                }}
              >
                {isVi ? 'Lưu ý: Nếu bạn cần hỗ trợ kỹ thuật, vui lòng liên hệ ' : 'Note: If this is a support question, please contact our '}
                <button
                  type="button"
                  onClick={() => {
                    openTawkChat()
                    onClose()
                  }}
                  style={{
                    color: '#4F46E5',
                    fontWeight: 600,
                    textDecoration: 'underline',
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    cursor: 'pointer',
                    font: 'inherit',
                    display: 'inline',
                  }}
                >
                  {isVi ? 'đội ngũ hỗ trợ tại đây' : 'support instead'}
                </button>
                .
              </div>

              {errorMessage && (
                <div
                  style={{
                    backgroundColor: '#FEF2F2',
                    border: '1px solid #FCA5A5',
                    borderRadius: '8px',
                    padding: '10px 14px',
                    fontSize: '13px',
                    color: '#B91C1C',
                  }}
                >
                  {errorMessage}
                </div>
              )}

              {/* 1. Subject */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label
                  style={{
                    fontSize: '13.5px',
                    fontWeight: 600,
                    color: 'var(--color-text-primary, #1E293B)',
                  }}
                >
                  {isVi ? 'Tiêu đề' : 'Subject'} <span style={{ color: '#EF4444' }}>*</span>
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder={isVi ? 'VD: "Xuất báo cáo theo bộ lọc"' : 'E.g., "Export filtered reports"'}
                  style={{
                    width: '100%',
                    height: '40px',
                    padding: '0 12px',
                    fontSize: '14px',
                    color: 'var(--color-text-primary, #0F172A)',
                    backgroundColor: 'var(--color-surface, #FFFFFF)',
                    border: '1px solid var(--color-border, #CBD5E1)',
                    borderRadius: '8px',
                    outline: 'none',
                    transition: 'border-color 150ms ease, box-shadow 150ms ease',
                  }}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = '#6366F1'
                    e.currentTarget.style.boxShadow = '0 0 0 3px rgba(99, 102, 241, 0.15)'
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = '#CBD5E1'
                    e.currentTarget.style.boxShadow = 'none'
                  }}
                />
              </div>

              {/* 2. Problem/Context */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label
                  style={{
                    fontSize: '13.5px',
                    fontWeight: 600,
                    color: 'var(--color-text-primary, #1E293B)',
                  }}
                >
                  {isVi ? 'Vấn đề / Bối cảnh' : 'Problem/Context'} <span style={{ color: '#EF4444' }}>*</span>
                </label>
                <textarea
                  rows={3}
                  value={problemContext}
                  onChange={(e) => setProblemContext(e.target.value)}
                  placeholder={
                    isVi
                      ? 'Mô tả tình huống hiện tại và lý do đây là vấn đề trong quy trình làm việc của bạn.'
                      : "Describe the current situation and why it's a problem. Help us understand your actual workflow."
                  }
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    fontSize: '13.5px',
                    lineHeight: '1.5',
                    color: 'var(--color-text-primary, #0F172A)',
                    backgroundColor: 'var(--color-surface, #FFFFFF)',
                    border: '1px solid var(--color-border, #CBD5E1)',
                    borderRadius: '8px',
                    outline: 'none',
                    resize: 'vertical',
                    minHeight: '80px',
                    fontFamily: 'var(--font-inter, sans-serif)',
                    transition: 'border-color 150ms ease, box-shadow 150ms ease',
                  }}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = '#6366F1'
                    e.currentTarget.style.boxShadow = '0 0 0 3px rgba(99, 102, 241, 0.15)'
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = '#CBD5E1'
                    e.currentTarget.style.boxShadow = 'none'
                  }}
                />
              </div>

              {/* 3. Proposed Solution */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label
                  style={{
                    fontSize: '13.5px',
                    fontWeight: 600,
                    color: 'var(--color-text-primary, #1E293B)',
                  }}
                >
                  {isVi ? 'Giải pháp đề xuất' : 'Proposed Solution'}
                </label>
                <textarea
                  rows={3}
                  value={proposedSolution}
                  onChange={(e) => setProposedSolution(e.target.value)}
                  placeholder={
                    isVi
                      ? 'Mô tả tính năng mong muốn và cách bạn kỳ vọng tương tác với tính năng đó.'
                      : 'Describe the ideal functionality and how you imagine interacting with it.'
                  }
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    fontSize: '13.5px',
                    lineHeight: '1.5',
                    color: 'var(--color-text-primary, #0F172A)',
                    backgroundColor: 'var(--color-surface, #FFFFFF)',
                    border: '1px solid var(--color-border, #CBD5E1)',
                    borderRadius: '8px',
                    outline: 'none',
                    resize: 'vertical',
                    minHeight: '80px',
                    fontFamily: 'var(--font-inter, sans-serif)',
                    transition: 'border-color 150ms ease, box-shadow 150ms ease',
                  }}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = '#6366F1'
                    e.currentTarget.style.boxShadow = '0 0 0 3px rgba(99, 102, 241, 0.15)'
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = '#CBD5E1'
                    e.currentTarget.style.boxShadow = 'none'
                  }}
                />
              </div>

              {/* 4. Business Value Dropdown */}
              <div ref={bvRef} style={{ display: 'flex', flexDirection: 'column', gap: '6px', position: 'relative' }}>
                <label
                  style={{
                    fontSize: '13.5px',
                    fontWeight: 600,
                    color: 'var(--color-text-primary, #1E293B)',
                  }}
                >
                  {isVi ? 'Giá trị mang lại' : 'Business Value'}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setBusinessValueDropdownOpen((prev) => !prev)
                    setUrgencyDropdownOpen(false)
                  }}
                  style={{
                    width: '100%',
                    height: '40px',
                    padding: '0 12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    backgroundColor: 'var(--color-surface, #FFFFFF)',
                    border: '1px solid var(--color-border, #CBD5E1)',
                    borderRadius: '8px',
                    fontSize: '14px',
                    color: selectedBvLabel ? 'var(--color-text-primary, #0F172A)' : '#94A3B8',
                    cursor: 'pointer',
                    outline: 'none',
                    textAlign: 'left',
                  }}
                >
                  <span>{selectedBvLabel || (isVi ? 'Chọn...' : 'Select...')}</span>
                  <CaretDown size={16} color="#64748B" />
                </button>

                {businessValueDropdownOpen && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      marginTop: '4px',
                      backgroundColor: 'var(--color-surface, #FFFFFF)',
                      border: '1px solid var(--color-border, #CBD5E1)',
                      borderRadius: '8px',
                      boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -4px rgba(0, 0, 0, 0.1)',
                      zIndex: 10,
                      overflow: 'hidden',
                    }}
                  >
                    {BUSINESS_VALUE_OPTIONS.map((opt) => (
                      <div
                        key={opt.value}
                        onClick={() => {
                          setBusinessValue(opt.value)
                          setBusinessValueDropdownOpen(false)
                        }}
                        style={{
                          padding: '10px 14px',
                          fontSize: '13.5px',
                          color: businessValue === opt.value ? '#4F46E5' : 'var(--color-text-primary, #1E293B)',
                          backgroundColor: businessValue === opt.value ? '#EEF2FF' : 'transparent',
                          fontWeight: businessValue === opt.value ? 600 : 400,
                          cursor: 'pointer',
                          transition: 'background-color 100ms ease',
                        }}
                        onMouseEnter={(e) => {
                          if (businessValue !== opt.value) e.currentTarget.style.backgroundColor = '#F8FAFC'
                        }}
                        onMouseLeave={(e) => {
                          if (businessValue !== opt.value) e.currentTarget.style.backgroundColor = 'transparent'
                        }}
                      >
                        {isVi ? opt.labelVi : opt.labelEn}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 5. Urgency Dropdown */}
              <div ref={urgencyRef} style={{ display: 'flex', flexDirection: 'column', gap: '6px', position: 'relative' }}>
                <label
                  style={{
                    fontSize: '13.5px',
                    fontWeight: 600,
                    color: 'var(--color-text-primary, #1E293B)',
                  }}
                >
                  {isVi ? 'Mức độ ưu tiên' : 'Urgency'}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setUrgencyDropdownOpen((prev) => !prev)
                    setBusinessValueDropdownOpen(false)
                  }}
                  style={{
                    width: '100%',
                    height: '40px',
                    padding: '0 12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    backgroundColor: 'var(--color-surface, #FFFFFF)',
                    border: '1px solid var(--color-border, #CBD5E1)',
                    borderRadius: '8px',
                    fontSize: '14px',
                    color: selectedUrgencyLabel ? 'var(--color-text-primary, #0F172A)' : '#94A3B8',
                    cursor: 'pointer',
                    outline: 'none',
                    textAlign: 'left',
                  }}
                >
                  <span>{selectedUrgencyLabel || (isVi ? 'Chọn...' : 'Select...')}</span>
                  <CaretDown size={16} color="#64748B" />
                </button>

                {urgencyDropdownOpen && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      marginTop: '4px',
                      backgroundColor: 'var(--color-surface, #FFFFFF)',
                      border: '1px solid var(--color-border, #CBD5E1)',
                      borderRadius: '8px',
                      boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -4px rgba(0, 0, 0, 0.1)',
                      zIndex: 10,
                      overflow: 'hidden',
                    }}
                  >
                    {URGENCY_OPTIONS.map((opt) => (
                      <div
                        key={opt.value}
                        onClick={() => {
                          setUrgency(opt.value)
                          setUrgencyDropdownOpen(false)
                        }}
                        style={{
                          padding: '10px 14px',
                          fontSize: '13.5px',
                          color: urgency === opt.value ? '#4F46E5' : 'var(--color-text-primary, #1E293B)',
                          backgroundColor: urgency === opt.value ? '#EEF2FF' : 'transparent',
                          fontWeight: urgency === opt.value ? 600 : 400,
                          cursor: 'pointer',
                          transition: 'background-color 100ms ease',
                        }}
                        onMouseEnter={(e) => {
                          if (urgency !== opt.value) e.currentTarget.style.backgroundColor = '#F8FAFC'
                        }}
                        onMouseLeave={(e) => {
                          if (urgency !== opt.value) e.currentTarget.style.backgroundColor = 'transparent'
                        }}
                      >
                        {isVi ? opt.labelVi : opt.labelEn}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 6. Attachments Dropzone */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <label
                    style={{
                      fontSize: '13.5px',
                      fontWeight: 600,
                      color: 'var(--color-text-primary, #1E293B)',
                    }}
                  >
                    {isVi ? 'Tệp đính kèm' : 'Attachments'}
                  </label>
                  <span
                    title={isVi ? 'Hỗ trợ đính kèm hình ảnh hoặc tài liệu tối đa 10MB' : 'Supports images or documents up to 10MB'}
                    style={{ display: 'inline-flex', cursor: 'help' }}
                  >
                    <Question size={15} color="#94A3B8" />
                  </span>
                </div>

                <div
                  onDragOver={(e) => {
                    e.preventDefault()
                    setIsDragging(true)
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setIsDragging(false)
                    handleFiles(e.dataTransfer.files)
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    border: `1.5px dashed ${isDragging ? '#6366F1' : '#CBD5E1'}`,
                    backgroundColor: isDragging ? '#EEF2FF' : 'var(--color-surface-raised, #F8FAFC)',
                    borderRadius: '8px',
                    padding: '24px 16px',
                    textAlign: 'center',
                    cursor: 'pointer',
                    transition: 'all 150ms ease',
                  }}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    style={{ display: 'none' }}
                    onChange={(e) => handleFiles(e.target.files)}
                  />
                  <p style={{ margin: 0, fontSize: '13.5px', color: '#64748B' }}>
                    {isVi
                      ? 'Kéo thả tập tin vào đây hoặc bấm để chọn tệp.'
                      : "Drag 'n' drop some file here, or click to select file."}
                  </p>
                </div>

                {/* Selected Files List */}
                {attachments.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
                    {attachments.map((att, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 12px',
                          borderRadius: '6px',
                          backgroundColor: '#F1F5F9',
                          border: '1px solid #E2E8F0',
                          fontSize: '13px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                          <File size={16} color="#6366F1" />
                          <span style={{ fontWeight: 500, color: '#0F172A', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                            {att.name}
                          </span>
                          <span style={{ fontSize: '11.5px', color: '#64748B' }}>({formatFileSize(att.size)})</span>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleRemoveAttachment(idx)
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            color: '#94A3B8',
                            padding: '4px',
                            display: 'flex',
                            alignItems: 'center',
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.color = '#EF4444' }}
                          onMouseLeave={(e) => { e.currentTarget.style.color = '#94A3B8' }}
                        >
                          <Trash size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </form>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: '12px',
            padding: '16px 24px',
            borderTop: '1px solid var(--color-border, #E2E8F0)',
            backgroundColor: 'var(--color-surface, #FFFFFF)',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            style={{
              background: 'transparent',
              border: 'none',
              padding: '8px 16px',
              fontSize: '14px',
              fontWeight: 500,
              color: '#475569',
              cursor: 'pointer',
              borderRadius: '8px',
              transition: 'background-color 150ms ease',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#F1F5F9' }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
          >
            {isVi ? 'Hủy' : 'Cancel'}
          </button>

          {!submitSuccess && (
            <button
              type="submit"
              form="feedback-form"
              disabled={isSubmitting || !subject.trim() || !problemContext.trim()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '9px 18px',
                fontSize: '14px',
                fontWeight: 600,
                color: '#FFFFFF',
                backgroundColor: isSubmitting || !subject.trim() || !problemContext.trim() ? '#A5B4FC' : '#6366F1',
                border: 'none',
                borderRadius: '8px',
                cursor: isSubmitting || !subject.trim() || !problemContext.trim() ? 'not-allowed' : 'pointer',
                transition: 'background-color 150ms ease',
              }}
              onMouseEnter={(e) => {
                if (!isSubmitting && subject.trim() && problemContext.trim()) {
                  e.currentTarget.style.backgroundColor = '#4F46E5'
                }
              }}
              onMouseLeave={(e) => {
                if (!isSubmitting && subject.trim() && problemContext.trim()) {
                  e.currentTarget.style.backgroundColor = '#6366F1'
                }
              }}
            >
              {isSubmitting ? (
                <>
                  <CircleNotch size={16} className="animate-spin" />
                  <span>{isVi ? 'Đang gửi...' : 'Sending...'}</span>
                </>
              ) : (
                <>
                  <PaperPlaneTilt size={16} weight="bold" />
                  <span>{isVi ? 'Gửi góp ý' : 'Send feedback'}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
