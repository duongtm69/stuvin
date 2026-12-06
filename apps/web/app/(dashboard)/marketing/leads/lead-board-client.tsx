'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  MagnifyingGlass,
  Plus,
  Funnel,
  Phone,
  EnvelopeSimple,
  X,
} from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { AvatarInitials } from '@/components/ui/shared'

interface PipelineStage {
  id: string
  name: string
  position: number
  terminalType: 'NONE' | 'WON' | 'LOST'
  archivedAt: string | null
  version: number
}

interface Pipeline {
  id: string
  name: string
  status: string
  isDefault: boolean
  stages: PipelineStage[]
}

interface LeadItem {
  id: string
  source: string
  sourceKey: string | null
  displayName: string
  email: string | null
  phone: string | null
  lifecycleStatus: 'OPEN' | 'CONVERTED' | 'LOST' | 'ARCHIVED'
  pipelineStageId: string
  pipelineStage: PipelineStage
  assigneeStaffProfileId: string | null
  version: number
  convertedCustomerProfileId: string | null
  createdAt: string
  updatedAt: string
}

export function LeadBoardClient() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const SOURCE_LABELS: Record<string, { label: string; bg: string; text: string }> = {
    WEBSITE: { label: 'Website Form', bg: 'var(--state-info-bg)', text: 'var(--state-info-text)' },
    FACEBOOK: { label: 'Facebook Ads', bg: 'var(--brand-surface)', text: 'var(--brand-text)' },
    TIKTOK: { label: 'TikTok', bg: 'var(--state-danger-bg)', text: 'var(--state-danger-text)' },
    REFERRAL: { label: isEn ? 'Referral' : 'Giới thiệu', bg: 'var(--state-success-bg)', text: 'var(--state-success-text)' },
    WALK_IN: { label: isEn ? 'Walk-in' : 'Khách vãng lai', bg: 'var(--state-warning-bg)', text: 'var(--state-warning-text)' },
    PHONE: { label: isEn ? 'Phone Hotline' : 'Gọi hotline', bg: 'var(--brand-surface)', text: 'var(--brand-text)' },
    OTHER: { label: isEn ? 'Other' : 'Khác', bg: 'var(--bg-surface-muted)', text: 'var(--text-secondary)' },
  }

  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [selectedPipelineId, setSelectedPipelineId] = useState<string>('')
  const [leads, setLeads] = useState<LeadItem[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Form State
  const [formData, setFormData] = useState({
    displayName: '',
    email: '',
    phone: '',
    source: 'WEBSITE',
    sourceKey: '',
    initialNote: '',
  })

  async function fetchPipelines() {
    try {
      const res = await fetch('/api/marketing/pipelines')
      if (res.ok) {
        const json = await res.json()
        setPipelines(json.data || [])
        if (json.data && json.data.length > 0 && !selectedPipelineId) {
          const defaultPipe = json.data.find((p: Pipeline) => p.isDefault) || json.data[0]
          setSelectedPipelineId(defaultPipe.id)
        }
      }
    } catch (e) {
      console.error('Error fetching pipelines', e)
    }
  }

  async function fetchLeads() {
    try {
      setLoading(true)
      const url = new URL('/api/leads', window.location.origin)
      if (selectedPipelineId) url.searchParams.set('pipelineId', selectedPipelineId)
      if (search.trim()) url.searchParams.set('search', search.trim())

      const res = await fetch(url.toString())
      if (res.ok) {
        const json = await res.json()
        setLeads(json.items || [])
      }
    } catch (e) {
      console.error('Error fetching leads', e)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchPipelines()
  }, [])

  useEffect(() => {
    if (selectedPipelineId) {
      fetchLeads()
    }
  }, [selectedPipelineId, search])

  const activePipeline = pipelines.find((p) => p.id === selectedPipelineId) || pipelines[0]
  const stages = activePipeline?.stages.filter((s) => !s.archivedAt) || []

  async function handleCreateLead(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)
    setCreating(true)

    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: formData.displayName,
          email: formData.email.trim() || undefined,
          phone: formData.phone.trim() || undefined,
          source: formData.source,
          sourceKey: formData.sourceKey.trim() || undefined,
          initialNote: formData.initialNote.trim() || undefined,
          idempotencyKey: `lead_create_${Date.now()}`,
        }),
      })

      const json = await res.json()
      if (!res.ok) {
        setFormError(json.error || (isEn ? 'Failed to create lead' : 'Không thể tạo khách tiềm năng'))
        return
      }

      setShowCreateModal(false)
      setFormData({
        displayName: '',
        email: '',
        phone: '',
        source: 'WEBSITE',
        sourceKey: '',
        initialNote: '',
      })
      await fetchLeads()
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : (isEn ? 'An error occurred' : 'Đã có lỗi xảy ra'))
    } finally {
      setCreating(false)
    }
  }

  async function handleTransition(leadId: string, targetStageId: string, currentVersion: number) {
    try {
      const res = await fetch(`/api/leads/${leadId}/transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stageId: targetStageId,
          expectedVersion: currentVersion,
        }),
      })

      if (res.ok) {
        await fetchLeads()
      } else {
        const json = await res.json()
        alert(json.error || (isEn ? 'Failed to transition stage' : 'Không thể chuyển giai đoạn'))
      }
    } catch (e) {
      console.error(e)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', fontFamily: 'var(--font-inter)' }}>
      {/* ── Filter Bar & Actions ── */}
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-card)',
          boxShadow: 'var(--shadow-card)',
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Funnel size={16} style={{ color: 'var(--color-primary)' }} />
            <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
              {isEn ? 'Pipeline:' : 'Quy trình:'}
            </span>
          </div>

          <select
            id="pipeline-select"
            value={selectedPipelineId}
            onChange={(e) => setSelectedPipelineId(e.target.value)}
            style={{
              padding: '7px 12px',
              fontSize: '13px',
              fontWeight: 600,
              borderRadius: '6px',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-bg)',
              color: 'var(--color-text-primary)',
              outline: 'none',
            }}
          >
            {pipelines.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} {p.isDefault ? (isEn ? '(Default)' : '(Mặc định)') : ''}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {/* Search */}
          <div style={{ position: 'relative', width: '260px' }}>
            <MagnifyingGlass
              size={14}
              style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }}
            />
            <input
              id="lead-search"
              type="text"
              placeholder={isEn ? 'Search by name, email, phone...' : 'Tìm theo tên, email, SĐT...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                width: '100%',
                padding: '7px 10px 7px 30px',
                fontSize: '13px',
                borderRadius: '6px',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-bg)',
                color: 'var(--color-text-primary)',
                outline: 'none',
              }}
            />
          </div>

          <Button
            variant="primary"
            size="md"
            icon={<Plus size={16} weight="bold" />}
            onClick={() => setShowCreateModal(true)}
            id="btn-new-lead"
          >
            {isEn ? '+ Create New Lead' : '+ Thêm Lead mới'}
          </Button>
        </div>
      </div>

      {/* ── Kanban Columns Board ── */}
      {loading && leads.length === 0 ? (
        <div style={{ padding: '60px 0', textAlign: 'center', fontSize: '13px', color: 'var(--color-text-muted)' }}>
          {isEn ? 'Loading sales pipeline board...' : 'Đang tải danh sách phễu khách hàng...'}
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${Math.max(1, stages.length)}, minmax(260px, 1fr))`,
            gap: '14px',
            alignItems: 'flex-start',
            overflowX: 'auto',
            paddingBottom: '16px',
          }}
        >
          {stages.map((stage) => {
            const stageLeads = leads.filter((l) => l.pipelineStageId === stage.id)

            return (
              <div
                key={stage.id}
                data-testid={`stage-column-${stage.id}`}
                style={{
                  backgroundColor: 'var(--color-bg)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '12px',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  minHeight: '520px',
                }}
              >
                {/* Column Header */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingBottom: '10px',
                    borderBottom: '1px solid var(--color-border)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                      {stage.name}
                    </span>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: '9999px',
                        backgroundColor: 'var(--color-surface)',
                        border: '1px solid var(--color-border)',
                        color: 'var(--color-text-secondary)',
                      }}
                    >
                      {stageLeads.length}
                    </span>
                  </div>

                  {stage.terminalType === 'WON' && (
                    <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 6px', borderRadius: '4px', backgroundColor: 'var(--state-success-bg)', color: 'var(--state-success-text)', border: '1px solid var(--state-success-border)' }}>
                      {isEn ? 'WON' : 'THÀNH CÔNG'}
                    </span>
                  )}
                  {stage.terminalType === 'LOST' && (
                    <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 6px', borderRadius: '4px', backgroundColor: 'var(--state-danger-bg)', color: 'var(--state-danger-text)', border: '1px solid var(--state-danger-border)' }}>
                      {isEn ? 'LOST' : 'THẤT BẠI'}
                    </span>
                  )}
                </div>

                {/* Cards Container */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
                  {stageLeads.length === 0 ? (
                    <div
                      style={{
                        padding: '32px 12px',
                        textAlign: 'center',
                        borderRadius: '8px',
                        border: '1px dashed var(--color-border)',
                        fontSize: '12px',
                        color: 'var(--color-text-muted)',
                      }}
                    >
                      {isEn ? 'No leads in this stage' : 'Chưa có khách ở bước này'}
                    </div>
                  ) : (
                    stageLeads.map((lead) => {
                      const srcConfig = SOURCE_LABELS[lead.source] || SOURCE_LABELS.OTHER

                      return (
                        <div
                          key={lead.id}
                          data-testid={`lead-card-${lead.id}`}
                          style={{
                            backgroundColor: 'var(--color-surface)',
                            border: '1px solid var(--color-border)',
                            borderRadius: '10px',
                            padding: '12px',
                            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px',
                            transition: 'all 120ms ease',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <AvatarInitials name={lead.displayName} size={30} />
                              <div>
                                <Link
                                  href={`/marketing/leads/${lead.id}`}
                                  style={{
                                    fontSize: '13.5px',
                                    fontWeight: 700,
                                    color: 'var(--color-text-primary)',
                                    textDecoration: 'none',
                                  }}
                                >
                                  {lead.displayName}
                                </Link>
                              </div>
                            </div>

                            {lead.lifecycleStatus === 'CONVERTED' && (
                              <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 6px', borderRadius: '4px', backgroundColor: 'var(--brand-surface)', color: 'var(--brand-text)', border: '1px solid var(--border-default)' }}>
                                {isEn ? 'Converted' : 'Đã chuyển đổi'}
                              </span>
                            )}
                          </div>

                          {/* Contact details */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                            {lead.phone && (
                              <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <Phone size={12} style={{ color: 'var(--color-text-muted)' }} />
                                {lead.phone}
                              </span>
                            )}
                            {lead.email && (
                              <span style={{ display: 'flex', alignItems: 'center', gap: '4px', wordBreak: 'break-all' }}>
                                <EnvelopeSimple size={12} style={{ color: 'var(--color-text-muted)' }} />
                                {lead.email}
                              </span>
                            )}
                          </div>

                          {/* Footer: Source badge & Stage mover */}
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              paddingTop: '8px',
                              borderTop: '1px solid var(--color-border)',
                              gap: '6px',
                            }}
                          >
                            <span
                              style={{
                                fontSize: '10.5px',
                                fontWeight: 600,
                                padding: '2px 6px',
                                borderRadius: '4px',
                                backgroundColor: srcConfig?.bg,
                                color: srcConfig?.text,
                              }}
                            >
                              {srcConfig?.label}
                            </span>

                            {lead.lifecycleStatus !== 'CONVERTED' && (
                              <select
                                value={lead.pipelineStageId}
                                onChange={(e) => handleTransition(lead.id, e.target.value, lead.version)}
                                style={{
                                  fontSize: '11px',
                                  padding: '2px 4px',
                                  borderRadius: '4px',
                                  border: '1px solid var(--color-border)',
                                  backgroundColor: 'var(--color-bg)',
                                  color: 'var(--color-text-secondary)',
                                  outline: 'none',
                                  maxWidth: '120px',
                                }}
                              >
                                {stages.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    → {s.name}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* ── Modal: Thêm khách tiềm năng mới ── */}
      {showCreateModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
        >
          <div
            style={{
              width: '460px',
              backgroundColor: 'var(--color-surface)',
              borderRadius: '14px',
              border: '1px solid var(--color-border)',
              padding: '24px',
              boxShadow: 'var(--shadow-card)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 style={{ margin: 0, fontFamily: 'var(--font-manrope)', fontSize: '18px', fontWeight: 700 }}>
                {isEn ? 'Add New Lead' : 'Thêm khách tiềm năng mới (Lead)'}
              </h3>
              <button
                onClick={() => setShowCreateModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-muted)' }}
              >
                <X size={20} />
              </button>
            </div>

            {formError && (
              <div style={{ padding: '8px 12px', backgroundColor: 'var(--state-danger-bg)', border: '1px solid var(--state-danger-border)', borderRadius: '6px', color: 'var(--state-danger-text)', fontSize: '12.5px' }}>
                {formError}
              </div>
            )}

            <form onSubmit={handleCreateLead} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '4px' }}>
                  {isEn ? 'Full Name *' : 'Họ và tên khách hàng *'}
                </label>
                <input
                  id="create-lead-name"
                  type="text"
                  required
                  placeholder={isEn ? 'e.g. Alex Johnson' : 'VD: Nguyễn Văn An'}
                  value={formData.displayName}
                  onChange={(e) => setFormData({ ...formData, displayName: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--color-border)',
                    backgroundColor: 'var(--color-bg)',
                    color: 'var(--color-text-primary)',
                    fontSize: '13px',
                  }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '4px' }}>
                    {isEn ? 'Phone Number' : 'Số điện thoại'}
                  </label>
                  <input
                    id="create-lead-phone"
                    type="tel"
                    placeholder={isEn ? '+1 555-0100' : '09xx xxx xxx'}
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--color-border)',
                      backgroundColor: 'var(--color-bg)',
                      color: 'var(--color-text-primary)',
                      fontSize: '13px',
                    }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '4px' }}>
                    Email
                  </label>
                  <input
                    id="create-lead-email"
                    type="email"
                    placeholder="alex@example.com"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--color-border)',
                      backgroundColor: 'var(--color-bg)',
                      color: 'var(--color-text-primary)',
                      fontSize: '13px',
                    }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '4px' }}>
                    {isEn ? 'Acquisition Source' : 'Nguồn tiếp cận'}
                  </label>
                  <select
                    value={formData.source}
                    onChange={(e) => setFormData({ ...formData, source: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--color-border)',
                      backgroundColor: 'var(--color-bg)',
                      color: 'var(--color-text-primary)',
                      fontSize: '13px',
                    }}
                  >
                    <option value="WEBSITE">Website Form</option>
                    <option value="FACEBOOK">Facebook / Meta Ads</option>
                    <option value="TIKTOK">TikTok Ads</option>
                    <option value="REFERRAL">{isEn ? 'Customer Referral' : 'Khách hàng giới thiệu'}</option>
                    <option value="WALK_IN">{isEn ? 'Walk-in at studio' : 'Vãng lai tại studio'}</option>
                    <option value="PHONE">{isEn ? 'Hotline Call' : 'Gọi điện hotline'}</option>
                    <option value="OTHER">{isEn ? 'Other' : 'Khác'}</option>
                  </select>
                </div>

                <div>
                  <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '4px' }}>
                    {isEn ? 'Campaign / Source Key' : 'Chiến dịch / Mã nguồn'}
                  </label>
                  <input
                    type="text"
                    placeholder={isEn ? 'e.g. promo_summer_2026' : 'VD: promo_summer_2026'}
                    value={formData.sourceKey}
                    onChange={(e) => setFormData({ ...formData, sourceKey: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--color-border)',
                      backgroundColor: 'var(--color-bg)',
                      color: 'var(--color-text-primary)',
                      fontSize: '13px',
                    }}
                  />
                </div>
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '4px' }}>
                  {isEn ? 'Consultation & Inquiry Notes' : 'Ghi chú nhu cầu tư vấn'}
                </label>
                <textarea
                  rows={2}
                  placeholder={isEn ? 'Interested classes, fitness goals, preferences...' : 'Khách quan tâm gói tập nào, mục tiêu thể trạng...'}
                  value={formData.initialNote}
                  onChange={(e) => setFormData({ ...formData, initialNote: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--color-border)',
                    backgroundColor: 'var(--color-bg)',
                    color: 'var(--color-text-primary)',
                    fontSize: '13px',
                    resize: 'none',
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                <Button variant="secondary" type="button" onClick={() => setShowCreateModal(false)}>
                  {isEn ? 'Cancel' : 'Hủy'}
                </Button>
                <Button variant="primary" type="submit" disabled={creating} id="submit-create-lead">
                  {creating ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Create Lead' : 'Tạo Lead')}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
