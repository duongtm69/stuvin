'use client'

import React, { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  User,
  Phone,
  EnvelopeSimple,
  CalendarCheck,
  NotePencil,
  ClockCounterClockwise,
  ArrowLeft,
  CheckCircle,
  WarningCircle,
  SpinnerGap,
  CaretRight,
  GitBranch,
  ChatCircleText,
  PhoneCall,
  Users,
  PencilSimple,
  X,
  Plus,
  ShieldCheck,
} from '@phosphor-icons/react'

export interface PipelineStage {
  id: string
  name: string
  position: number
  terminalType: 'NONE' | 'WON' | 'LOST'
  archivedAt: string | null
  version: number
}

export interface LeadActivity {
  id: string
  type: string
  actorId: string
  occurredAt: string
  payload: Record<string, unknown>
}

export interface LeadDetail {
  id: string
  source: string
  sourceKey: string | null
  displayName: string
  email: string | null
  phone: string | null
  lifecycleStatus: 'OPEN' | 'CONVERTED' | 'LOST' | 'ARCHIVED'
  pipelineStageId: string
  pipelineStage?: PipelineStage
  assigneeStaffProfileId: string | null
  version: number
  convertedCustomerProfileId: string | null
  studentId?: string | null
  createdAt: string
  updatedAt: string
  activities?: LeadActivity[]
}

export interface ConsentRecordItem {
  id: string
  channel: string
  status: string
  source: string
  occurredAt: string
}

export interface ConsentState {
  history: ConsentRecordItem[]
  effective: Record<string, { status: 'GRANTED' | 'WITHDRAWN'; updatedAt: string | null }>
}

export interface Pipeline {
  id: string
  name: string
  stages: PipelineStage[]
}

export function LeadDetailClient({ leadId }: { leadId: string }) {
  const locale = useLocale()
  const isEn = locale === 'en'

  const queryClient = useQueryClient()
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Edit Lead Modal State
  const [showEditModal, setShowEditModal] = useState(false)
  const [editName, setEditName] = useState('')
  const [editPhone, setEditPhone] = useState('')
  const [editEmail, setEditEmail] = useState('')
  const [editSource, setEditSource] = useState('')

  // Add Activity Form State
  const [activityType, setActivityType] = useState<'NOTE' | 'CALL' | 'EMAIL' | 'MEETING'>('NOTE')
  const [activityContent, setActivityContent] = useState('')

  // Conversion Modal State
  const [showConvertModal, setShowConvertModal] = useState(false)

  // Auto clear toast
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 4000)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [toastMessage])

  // 1. Fetch Lead Details
  const { data: leadData, isLoading: isLeadLoading } = useQuery<{ success: boolean; data: LeadDetail }>({
    queryKey: ['lead-detail', leadId],
    queryFn: async () => {
      const res = await fetch(`/api/leads/${leadId}`)
      if (!res.ok) throw new Error(isEn ? 'Lead details not found' : 'Không tìm thấy thông tin Lead')
      return res.json()
    },
  })

  // 2. Fetch Pipelines for Stages
  const { data: pipelinesData } = useQuery<{ success: boolean; data: Pipeline[] }>({
    queryKey: ['marketing-pipelines'],
    queryFn: async () => {
      const res = await fetch('/api/marketing/pipelines')
      if (!res.ok) return { success: true, data: [] }
      return res.json()
    },
  })

  // 3. Fetch Consents
  const { data: consentsData } = useQuery<{ success: boolean; data: ConsentState }>({
    queryKey: ['lead-consents', leadId],
    queryFn: async () => {
      const res = await fetch(`/api/leads/${leadId}/consents`)
      if (!res.ok) return { success: true, data: { history: [], effective: {} } }
      return res.json()
    },
  })

  const lead = leadData?.data
  const allStages: PipelineStage[] = []
  pipelinesData?.data?.forEach((pipe) => {
    pipe.stages?.forEach((stg) => {
      if (!stg.archivedAt) allStages.push(stg)
    })
  })
  const consents = consentsData?.data

  // Initialize edit fields when lead is loaded
  useEffect(() => {
    if (lead) {
      setEditName(lead.displayName || '')
      setEditPhone(lead.phone || '')
      setEditEmail(lead.email || '')
      setEditSource(lead.source || 'WALK_IN')
    }
  }, [lead])

  // Mutation: Update Lead Info
  const updateLeadMutation = useMutation({
    mutationFn: async (payload: { displayName: string; phone?: string | undefined; email?: string | undefined; source?: string | undefined }) => {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          expectedVersion: lead?.version,
        }),
      })
      if (!res.ok) {
        const errJson = await res.json()
        throw new Error(errJson.message || errJson.error || (isEn ? 'Update failed' : 'Cập nhật thất bại'))
      }
      return res.json()
    },
    onSuccess: () => {
      setToastMessage({ type: 'success', message: isEn ? 'Lead updated successfully!' : 'Đã cập nhật thông tin Lead thành công!' })
      setShowEditModal(false)
      queryClient.invalidateQueries({ queryKey: ['lead-detail', leadId] })
    },
    onError: (err: unknown) => {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : (isEn ? 'An error occurred while updating' : 'Có lỗi xảy ra khi cập nhật'),
      })
    },
  })

  // Mutation: Transition Pipeline Stage
  const transitionStageMutation = useMutation({
    mutationFn: async (targetStageId: string) => {
      const res = await fetch(`/api/leads/${leadId}/transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetStageId,
          expectedVersion: lead?.version,
        }),
      })
      if (!res.ok) {
        const errJson = await res.json()
        throw new Error(errJson.message || errJson.error || (isEn ? 'Stage transition failed' : 'Chuyển giai đoạn thất bại'))
      }
      return res.json()
    },
    onSuccess: () => {
      setToastMessage({ type: 'success', message: isEn ? 'Pipeline stage transitioned!' : 'Đã chuyển giai đoạn phễu tư vấn!' })
      queryClient.invalidateQueries({ queryKey: ['lead-detail', leadId] })
    },
    onError: (err: unknown) => {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : (isEn ? 'Error transitioning stage' : 'Lỗi khi chuyển giai đoạn'),
      })
    },
  })

  // Mutation: Add Activity / Note
  const addActivityMutation = useMutation({
    mutationFn: async ({ type, content }: { type: string; content: string }) => {
      const res = await fetch(`/api/leads/${leadId}/activities`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          payload: { text: content, note: content },
        }),
      })
      if (!res.ok) {
        const errJson = await res.json()
        throw new Error(errJson.message || errJson.error || (isEn ? 'Failed to add note' : 'Thêm ghi chú thất bại'))
      }
      return res.json()
    },
    onSuccess: () => {
      setToastMessage({ type: 'success', message: isEn ? 'New interaction note added!' : 'Đã thêm ghi chú tương tác mới!' })
      setActivityContent('')
      queryClient.invalidateQueries({ queryKey: ['lead-detail', leadId] })
    },
    onError: (err: unknown) => {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : (isEn ? 'Error saving note' : 'Lỗi khi lưu ghi chú'),
      })
    },
  })

  // Mutation: Convert to Customer
  const convertMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/leads/${leadId}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId,
          expectedLeadVersion: lead?.version,
          idempotencyKey: `conv_${leadId}_${Date.now()}`,
          newCustomerData: {
            fullName: lead?.displayName,
            email: lead?.email || undefined,
            phone: lead?.phone || undefined,
          },
        }),
      })
      if (!res.ok) {
        const errJson = await res.json()
        throw new Error(errJson.message || errJson.error || (isEn ? 'Member conversion failed' : 'Chuyển đổi hội viên thất bại'))
      }
      return res.json()
    },
    onSuccess: () => {
      setToastMessage({ type: 'success', message: isEn ? '🎉 Lead successfully converted to full Member Profile!' : '🎉 Chúc mừng! Đã chuyển đổi Lead thành Hội viên chính thức!' })
      setShowConvertModal(false)
      queryClient.invalidateQueries({ queryKey: ['lead-detail', leadId] })
    },
    onError: (err: unknown) => {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : (isEn ? 'Conversion error' : 'Có lỗi khi chuyển đổi'),
      })
    },
  })

  if (isLeadLoading) {
    return (
      <div style={{ padding: '60px 20px', textAlign: 'center', fontFamily: 'var(--font-inter)' }}>
        <SpinnerGap size={36} className="animate-spin" style={{ color: 'var(--brand-text)', margin: '0 auto 12px auto' }} />
        <div style={{ fontSize: '14px', color: 'var(--text-muted)' }}>{isEn ? 'Loading lead profile...' : 'Đang tải thông tin khách tiềm năng...'}</div>
      </div>
    )
  }

  if (!lead) {
    return (
      <div style={{ padding: '60px 20px', textAlign: 'center', fontFamily: 'var(--font-inter)' }}>
        <WarningCircle size={40} style={{ color: 'var(--state-danger-text)', margin: '0 auto 12px auto' }} />
        <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 6px' }}>
          {isEn ? 'Lead Profile Not Found' : 'Không tìm thấy hồ sơ Lead'}
        </h2>
        <p style={{ fontSize: '14px', color: 'var(--text-muted)', marginBottom: '20px' }}>
          {isEn ? 'This profile may have been deleted or you do not have permission.' : 'Hồ sơ này có thể đã bị xóa hoặc bạn không có quyền truy cập.'}
        </p>
        <Link
          href="/marketing/leads"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 16px',
            borderRadius: '8px',
            backgroundColor: 'var(--brand-primary)',
            color: '#FFFFFF',
            fontSize: '13px',
            fontWeight: 600,
            textDecoration: 'none',
          }}
        >
          <ArrowLeft size={16} />
          <span>{isEn ? 'Back to Leads Board' : 'Về danh sách Leads'}</span>
        </Link>
      </div>
    )
  }

  const isConverted = lead.lifecycleStatus === 'CONVERTED'

  // Filter notes vs other activities
  const allActivities = lead.activities || []
  const noteActivities = allActivities.filter((a) => a.type === 'NOTE')

  return (
    <div style={{ fontFamily: 'var(--font-inter)' }}>
      {/* Toast */}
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

      {/* Header Breadcrumb & Actions */}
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
          {/* Breadcrumb */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '6px' }}>
            <Link href="/marketing/leads" style={{ color: 'var(--text-muted)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <ArrowLeft size={14} />
              <span>{isEn ? 'Leads CRM' : 'Khách tiềm năng (Leads)'}</span>
            </Link>
            <CaretRight size={12} />
            <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{lead.displayName}</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <h1 style={{ fontFamily: 'var(--font-manrope)', fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
              {lead.displayName}
            </h1>
            <span
              style={{
                padding: '3px 10px',
                borderRadius: '999px',
                fontSize: '12px',
                fontWeight: 700,
                backgroundColor: isConverted ? 'var(--state-success-bg)' : 'var(--state-warning-bg)',
                color: isConverted ? 'var(--state-success-text)' : 'var(--state-warning-text)',
              }}
            >
              {isConverted ? (isEn ? 'Converted to Member' : 'Đã chuyển đổi Hội viên') : (isEn ? 'Open Lead' : 'Đang tư vấn (Open)')}
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: '10px' }}>
          {!isConverted && (
            <button
              onClick={() => setShowConvertModal(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '10px 18px',
                borderRadius: '8px',
                backgroundColor: '#16A34A',
                color: '#FFFFFF',
                border: 'none',
                fontSize: '13.5px',
                fontWeight: 600,
                cursor: 'pointer',
                boxShadow: '0 1px 2px rgba(22, 163, 74, 0.2)',
              }}
            >
              <CheckCircle size={16} weight="bold" />
              <span>{isEn ? 'Convert to Member' : 'Chuyển thành Hội viên'}</span>
            </button>
          )}

          <button
            onClick={() => setShowEditModal(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 16px',
              borderRadius: '8px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <PencilSimple size={15} />
            <span>{isEn ? 'Edit Info' : 'Sửa thông tin'}</span>
          </button>
        </div>
      </div>

      {/* 2-Column Responsive Layout (LEFT 2/3, RIGHT 1/3) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(320px, 1fr)', gap: '24px' }}>
        {/* ─── LEFT COLUMN (2/3) ─── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Card 1: Basic Info */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '12px',
              border: '1px solid var(--border-default)',
              padding: '24px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
            }}
          >
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 16px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <User size={18} weight="bold" style={{ color: 'var(--brand-text)' }} />
              <span>{isEn ? 'Contact & Lead Profile' : 'Thông tin khách hàng'}</span>
            </h2>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <div>
                <span style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '2px' }}>{isEn ? 'Full Name' : 'Họ và tên'}</span>
                <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>{lead.displayName}</span>
              </div>

              <div>
                <span style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '2px' }}>{isEn ? 'Phone Number' : 'Số điện thoại'}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                  <Phone size={14} style={{ color: 'var(--text-muted)' }} />
                  <span>{lead.phone || (isEn ? 'Not updated' : 'Chưa cập nhật')}</span>
                </div>
              </div>

              <div>
                <span style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '2px' }}>{isEn ? 'Email Address' : 'Email'}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                  <EnvelopeSimple size={14} style={{ color: 'var(--text-muted)' }} />
                  <span>{lead.email || (isEn ? 'Not updated' : 'Chưa cập nhật')}</span>
                </div>
              </div>

              <div>
                <span style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '2px' }}>{isEn ? 'Lead Source' : 'Nguồn khách hàng'}</span>
                <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: '4px', backgroundColor: 'var(--bg-surface-muted)', color: 'var(--text-secondary)', fontSize: '12px', fontWeight: 600 }}>
                  {lead.source}
                </span>
              </div>
            </div>
          </div>

          {/* Card 2: Trial Booking */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '12px',
              border: '1px solid var(--border-default)',
              padding: '24px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <CalendarCheck size={18} weight="bold" style={{ color: 'var(--brand-text)' }} />
                <span>{isEn ? 'Trial Experience Booking' : 'Buổi tập trải nghiệm (Trial Booking)'}</span>
              </h2>

              <Link
                href="/classes"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  color: 'var(--brand-text)',
                  textDecoration: 'none',
                }}
              >
                <Plus size={14} weight="bold" />
                <span>{isEn ? 'Book Trial Class' : 'Đặt thêm buổi thử'}</span>
              </Link>
            </div>

            {lead.studentId ? (
              <div
                style={{
                  padding: '14px 18px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--bg-surface-muted)',
                  border: '1px solid var(--border-default)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {isEn ? 'Trial Student Profile (Shadow)' : 'Hồ sơ trải nghiệm (Shadow Student Profile)'}
                  </div>
                  <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {isEn ? 'Student Code: ' : 'Mã học viên: '}{lead.studentId}
                  </div>
                </div>
                <span style={{ padding: '3px 8px', borderRadius: '4px', backgroundColor: 'var(--state-success-bg)', color: 'var(--state-success-text)', fontSize: '11.5px', fontWeight: 700 }}>
                  {isEn ? 'PROFILE ACTIVE' : 'ĐÃ TẠO HỒ SƠ TẬP'}
                </span>
              </div>
            ) : (
              <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '8px', border: '1px dashed var(--border-strong)' }}>
                {isEn ? 'No trial session booked yet. Pick a class from the Schedule to reserve a spot for this lead.' : 'Khách hàng chưa đăng ký buổi tập thử nào. Hãy chọn ca học từ Lịch lớp để đặt chỗ cho khách.'}
              </div>
            )}
          </div>

          {/* Card 3: Notes & Interaction Activities */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '12px',
              border: '1px solid var(--border-default)',
              padding: '24px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
            }}
          >
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 16px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <NotePencil size={18} weight="bold" style={{ color: 'var(--brand-text)' }} />
              <span>{isEn ? 'Staff Interaction & Consultation Notes' : 'Ghi chú của tư vấn viên'}</span>
            </h2>

            {/* Form add note */}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (activityContent.trim()) {
                  addActivityMutation.mutate({ type: activityType, content: activityContent.trim() })
                }
              }}
              style={{ marginBottom: '20px' }}
            >
              <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                {[
                  { key: 'NOTE', label: isEn ? 'Note' : 'Ghi chú', icon: NotePencil },
                  { key: 'CALL', label: isEn ? 'Call' : 'Cuộc gọi', icon: PhoneCall },
                  { key: 'EMAIL', label: isEn ? 'Email' : 'Email', icon: EnvelopeSimple },
                  { key: 'MEETING', label: isEn ? 'Meeting' : 'Gặp mặt', icon: Users },
                ].map((tab) => {
                  const Icon = tab.icon
                  const isAct = activityType === tab.key
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActivityType(tab.key as 'NOTE' | 'CALL' | 'EMAIL' | 'MEETING')}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '6px',
                        border: 'none',
                        backgroundColor: isAct ? 'var(--brand-primary)' : 'var(--bg-surface-muted)',
                        color: isAct ? '#FFFFFF' : 'var(--text-secondary)',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <Icon size={14} />
                      <span>{tab.label}</span>
                    </button>
                  )
                })}
              </div>

              <textarea
                rows={3}
                required
                value={activityContent}
                onChange={(e) => setActivityContent(e.target.value)}
                placeholder={isEn ? 'Enter interaction notes, lead interests, schedule callback...' : 'Nhập nội dung tương tác, nhu cầu khách hàng, thời gian hẹn gọi lại...'}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: '13px',
                  outline: 'none',
                  resize: 'vertical',
                }}
              />

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
                <button
                  type="submit"
                  disabled={addActivityMutation.isPending || !activityContent.trim()}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'var(--brand-primary)',
                    color: '#FFFFFF',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: addActivityMutation.isPending || !activityContent.trim() ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  {addActivityMutation.isPending && <SpinnerGap size={14} className="animate-spin" />}
                  <span>{isEn ? 'Add Note' : 'Thêm ghi chú'}</span>
                </button>
              </div>
            </form>

            {/* Notes List */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {noteActivities.length === 0 ? (
                <div style={{ fontSize: '13px', color: 'var(--text-muted)', textAlign: 'center', padding: '16px 0' }}>
                  {isEn ? 'No notes yet. Add your first note above.' : 'Chưa có ghi chú nào. Hãy thêm ghi chú đầu tiên ở trên.'}
                </div>
              ) : (
                noteActivities.map((act) => (
                  <div
                    key={act.id}
                    style={{
                      padding: '12px 14px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--bg-surface-muted)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {isEn ? 'Staff: ' : 'Tư vấn viên: '}{act.actorId}
                      </span>
                      <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                        {new Date(act.occurredAt).toLocaleString(isEn ? 'en-US' : 'vi-VN')}
                      </span>
                    </div>
                    <div style={{ fontSize: '13px', color: 'var(--text-primary)', lineHeight: 1.4 }}>
                      {String(act.payload?.text || act.payload?.note || JSON.stringify(act.payload))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* ─── RIGHT COLUMN (1/3) ─── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Card: Pipeline Stage */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '12px',
              border: '1px solid var(--border-default)',
              padding: '24px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
            }}
          >
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 14px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <GitBranch size={18} weight="bold" style={{ color: 'var(--brand-text)' }} />
              <span>{isEn ? 'Pipeline Stage' : 'Giai đoạn phễu (Pipeline)'}</span>
            </h2>

            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '6px' }}>
                {isEn ? 'Current Stage' : 'Giai đoạn hiện tại'}
              </label>
              <select
                value={lead.pipelineStageId}
                disabled={transitionStageMutation.isPending || isConverted}
                onChange={(e) => transitionStageMutation.mutate(e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '13px',
                  fontWeight: 600,
                  outline: 'none',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                }}
              >
                {allStages.map((stg) => (
                  <option key={stg.id} value={stg.id}>
                    {stg.position}. {stg.name} {stg.terminalType === 'WON' ? '🏆' : stg.terminalType === 'LOST' ? '❌' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
              {isEn
                ? 'Select a new stage to transition this lead across your sales pipeline board.'
                : 'Chọn giai đoạn mới để tự động cập nhật tiến độ chuyển đổi trên bảng Kanban.'}
            </div>
          </div>

          {/* Card: History / Timeline */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '12px',
              border: '1px solid var(--border-default)',
              padding: '24px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
            }}
          >
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 16px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ClockCounterClockwise size={18} weight="bold" style={{ color: 'var(--brand-text)' }} />
              <span>{isEn ? 'Activity Timeline' : 'Lịch sử hoạt động'}</span>
            </h2>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {allActivities.length === 0 ? (
                <div style={{ fontSize: '13px', color: 'var(--text-muted)', textAlign: 'center' }}>
                  {isEn ? 'No activity recorded yet' : 'Chưa ghi nhận hoạt động nào'}
                </div>
              ) : (
                allActivities.slice(0, 10).map((act) => (
                  <div key={act.id} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                    <div
                      style={{
                        width: '28px',
                        height: '28px',
                        borderRadius: '50%',
                        backgroundColor: 'var(--brand-surface)',
                        color: 'var(--brand-text)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        fontSize: '12px',
                      }}
                    >
                      {act.type === 'CALL' ? <PhoneCall size={14} /> : act.type === 'EMAIL' ? <EnvelopeSimple size={14} /> : <ChatCircleText size={14} />}
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--text-primary)' }}>{act.type}</span>
                        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{new Date(act.occurredAt).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}</span>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                        {String(act.payload?.text || act.payload?.note || JSON.stringify(act.payload))}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Card: Marketing Consent */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '12px',
              border: '1px solid var(--border-default)',
              padding: '24px',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
            }}
          >
            <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 14px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ShieldCheck size={18} weight="bold" style={{ color: 'var(--brand-text)' }} />
              <span>{isEn ? 'Marketing Consent' : 'Chấp thuận tiếp thị (Consent)'}</span>
            </h2>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {['EMAIL', 'SMS', 'PHONE', 'ZALO'].map((ch) => {
                const eff = consents?.effective[ch]
                const isGranted = eff?.status === 'GRANTED'
                return (
                  <div
                    key={ch}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      borderRadius: '6px',
                      backgroundColor: 'var(--bg-surface-muted)',
                    }}
                  >
                    <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {isEn ? `Channel ${ch}` : `Kênh ${ch}`}
                    </span>
                    <span
                      style={{
                        padding: '2px 6px',
                        borderRadius: '4px',
                        fontSize: '11px',
                        fontWeight: 700,
                        backgroundColor: isGranted ? 'var(--state-success-bg)' : 'var(--bg-surface-muted)',
                        color: isGranted ? 'var(--state-success-text)' : 'var(--text-muted)',
                      }}
                    >
                      {isGranted ? (isEn ? 'GRANTED' : 'ĐỒNG Ý') : (isEn ? 'WITHDRAWN / NOT GRANTED' : 'CHƯA ĐỒNG Ý')}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Edit Modal */}
      {showEditModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowEditModal(false)
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '500px',
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '16px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border-default)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'var(--bg-surface-muted)' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                {isEn ? 'Edit Lead Information' : 'Chỉnh sửa thông tin Lead'}
              </h3>
              <button onClick={() => setShowEditModal(false)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                updateLeadMutation.mutate({
                  displayName: editName.trim(),
                  phone: editPhone.trim() || undefined,
                  email: editEmail.trim() || undefined,
                  source: editSource,
                })
              }}
              style={{ padding: '24px' }}
            >
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px' }}>
                  {isEn ? 'Full Name *' : 'Họ và tên *'}
                </label>
                <input type="text" required value={editName} onChange={(e) => setEditName(e.target.value)} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '13px', outline: 'none' }} />
              </div>

              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px' }}>
                  {isEn ? 'Phone Number' : 'Số điện thoại'}
                </label>
                <input type="text" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '13px', outline: 'none' }} />
              </div>

              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px' }}>
                  {isEn ? 'Email Address' : 'Email'}
                </label>
                <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '13px', outline: 'none' }} />
              </div>

              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px' }}>
                  {isEn ? 'Lead Source' : 'Nguồn tiếp cận'}
                </label>
                <select value={editSource} onChange={(e) => setEditSource(e.target.value)} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '13px', outline: 'none', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}>
                  <option value="WALK_IN">{isEn ? 'Walk-in' : 'Khách vãng lai (Walk-in)'}</option>
                  <option value="FACEBOOK">{isEn ? 'Facebook / Instagram Ads' : 'Facebook / Instagram Ads'}</option>
                  <option value="GOOGLE">{isEn ? 'Google Search' : 'Google Tìm kiếm'}</option>
                  <option value="REFERRAL">{isEn ? 'Customer Referral' : 'Khách hàng giới thiệu'}</option>
                  <option value="HOTLINE">{isEn ? 'Hotline / Zalo' : 'Hotline / Zalo'}</option>
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" onClick={() => setShowEditModal(false)} style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button type="submit" disabled={updateLeadMutation.isPending} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', backgroundColor: 'var(--brand-primary)', color: '#FFFFFF', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                  {updateLeadMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save Changes' : 'Lưu thay đổi')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Convert Modal */}
      {showConvertModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowConvertModal(false)
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '480px',
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '16px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border-default)', backgroundColor: 'var(--bg-surface-muted)' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)' }}>
                {isEn ? 'Convert to Full Member Profile' : 'Xác nhận chuyển đổi thành Hội viên'}
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                {isEn
                  ? `The system will create an official Customer & Booking profile for ${lead.displayName}`
                  : `Hệ thống sẽ tạo Hồ sơ khách hàng chính thức từ thông tin của ${lead.displayName}`}
              </p>
            </div>

            <div style={{ padding: '24px' }}>
              <div style={{ backgroundColor: 'var(--state-success-bg)', border: '1px solid var(--state-success-border)', padding: '12px 16px', borderRadius: '8px', color: 'var(--state-success-text)', fontSize: '13px', marginBottom: '16px' }}>
                {isEn
                  ? '✓ Syncs full phone number, email, and trial class booking history into the new customer profile.'
                  : '✓ Đồng bộ đầy đủ số điện thoại, email và toàn bộ lịch sử buổi tập thử vào hồ sơ hội viên mới.'}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" onClick={() => setShowConvertModal(false)} style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="button"
                  disabled={convertMutation.isPending}
                  onClick={() => convertMutation.mutate()}
                  style={{
                    padding: '8px 18px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: '#16A34A',
                    color: '#FFFFFF',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: convertMutation.isPending ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  {convertMutation.isPending && <SpinnerGap size={14} className="animate-spin" />}
                  <span>{isEn ? 'Confirm Conversion' : 'Xác nhận chuyển đổi'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
