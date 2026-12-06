'use client'

import React, { useState, useEffect, useTransition } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import {
  EnvelopeSimple,
  DeviceMobile,
  Bell,
  ChatCircleText,
  Plus,
  MagnifyingGlass,
  PencilSimple,
  Eye,
  Trash,
  CheckCircle,
  WarningCircle,
  SpinnerGap,
  X,
} from '@phosphor-icons/react'

export interface MarketingTemplateItem {
  id: string
  organizationId: string
  name: string
  subject: string
  content: string
  format: 'TEXT' | 'HTML'
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED'
  version: number
  channel?: 'EMAIL' | 'SMS' | 'ZNS' | 'PUSH'
  createdAt: string
  updatedAt: string
}

interface TemplatesApiResponse {
  success: boolean
  data: MarketingTemplateItem[]
  meta?: {
    total: number
    page: number
    totalPages: number
  }
}

export function TemplatesClient() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const [_, startTransition] = useTransition()
  const locale = useLocale()
  const isEn = locale === 'en'

  // State from URL
  const channelParam = searchParams.get('channel') || 'ALL'
  const searchParam = searchParams.get('search') || ''

  const [activeChannel, setActiveChannel] = useState(channelParam)
  const [searchTerm, setSearchTerm] = useState(searchParam)
  const [debouncedSearch, setDebouncedSearch] = useState(searchParam)

  // Drawer & Modal states
  const [selectedTemplate, setSelectedTemplate] = useState<MarketingTemplateItem | null>(null)
  const [isEditDrawerOpen, setIsEditDrawerOpen] = useState(false)
  const [isPreviewDialogOpen, setIsPreviewDialogOpen] = useState(false)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Auto clear toast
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

  // Sync state to URL
  const updateUrl = (newChannel: string, newSearch: string) => {
    const params = new URLSearchParams()
    if (newChannel && newChannel !== 'ALL') params.set('channel', newChannel)
    if (newSearch) params.set('search', newSearch)

    startTransition(() => {
      router.replace(`/marketing/templates${params.toString() ? `?${params.toString()}` : ''}`, { scroll: false })
    })
  }

  const handleChannelChange = (channel: string) => {
    setActiveChannel(channel)
    updateUrl(channel, debouncedSearch)
  }

  // Data fetching
  const { data: response, isLoading } = useQuery<TemplatesApiResponse>({
    queryKey: ['marketing-templates', { channel: activeChannel, search: debouncedSearch }],
    queryFn: async () => {
      const res = await fetch('/api/marketing/templates?limit=100')
      if (!res.ok) throw new Error(isEn ? 'Failed to fetch templates' : 'Không thể tải danh sách template')
      return res.json()
    },
    staleTime: 30_000,
  })

  const allTemplates = response?.data || []

  // Infer channel from template subject/format or default to EMAIL
  const getTemplateChannel = (tpl: MarketingTemplateItem): 'EMAIL' | 'SMS' | 'ZNS' | 'PUSH' => {
    if (tpl.channel) return tpl.channel
    if (tpl.name.toLowerCase().includes('sms') || tpl.subject.toLowerCase().includes('sms')) return 'SMS'
    if (tpl.name.toLowerCase().includes('zns') || tpl.name.toLowerCase().includes('zalo')) return 'ZNS'
    if (tpl.name.toLowerCase().includes('push') || tpl.format === 'TEXT') return 'PUSH'
    return 'EMAIL'
  }

  // Filter templates
  const filteredTemplates = allTemplates.filter((tpl) => {
    const channel = getTemplateChannel(tpl)
    if (activeChannel !== 'ALL') {
      if (activeChannel === 'EMAIL' && channel !== 'EMAIL') return false
      if (activeChannel === 'SMS' && channel !== 'SMS' && channel !== 'ZNS') return false
      if (activeChannel === 'PUSH' && channel !== 'PUSH') return false
    }

    if (debouncedSearch.trim()) {
      const term = debouncedSearch.toLowerCase()
      return (
        tpl.name.toLowerCase().includes(term) ||
        tpl.subject.toLowerCase().includes(term) ||
        tpl.content.toLowerCase().includes(term)
      )
    }

    return true
  })

  // Delete / Archive Mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/marketing/templates/${id}`, {
        method: 'DELETE',
      })
      if (!res.ok) throw new Error(isEn ? 'Failed to delete template' : 'Không thể xóa template')
      return res.json()
    },
    onSuccess: () => {
      setToastMessage({ type: 'success', message: isEn ? 'Template archived successfully' : 'Đã lưu trữ template thành công' })
      queryClient.invalidateQueries({ queryKey: ['marketing-templates'] })
    },
    onError: (err: unknown) => {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : (isEn ? 'Error deleting template' : 'Có lỗi xảy ra khi xóa template'),
      })
    },
  })

  const getChannelBadge = (channel: 'EMAIL' | 'SMS' | 'ZNS' | 'PUSH') => {
    switch (channel) {
      case 'EMAIL':
        return { icon: EnvelopeSimple, label: 'Email', bg: 'var(--state-info-bg)', color: 'var(--state-info-text)' }
      case 'SMS':
        return { icon: DeviceMobile, label: 'SMS', bg: 'var(--state-success-bg)', color: 'var(--state-success-text)' }
      case 'ZNS':
        return { icon: ChatCircleText, label: 'Zalo ZNS', bg: 'var(--brand-surface)', color: 'var(--brand-text)' }
      case 'PUSH':
        return { icon: Bell, label: 'Push App', bg: 'var(--state-warning-bg)', color: 'var(--state-warning-text)' }
    }
  }

  return (
    <div style={{ maxWidth: '1400px', margin: '0 auto', fontFamily: 'var(--font-inter)' }}>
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

      {/* Header */}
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
            <EnvelopeSimple size={28} weight="duotone" style={{ color: 'var(--brand-text)' }} />
            <span>{isEn ? 'Notification & Marketing Templates' : 'Template Thông Báo & Tiếp Thị'}</span>
          </h1>
          <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-muted)' }}>
            {isEn
              ? 'Design and manage automated message templates for Email, SMS, Zalo ZNS, and push notifications'
              : 'Thiết kế và quản lý các mẫu email, SMS, tin nhắn Zalo ZNS và thông báo đẩy tự động'}
          </p>
        </div>

        <button
          id="btn-new-template"
          onClick={() => setIsCreateModalOpen(true)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            backgroundColor: 'var(--brand-primary)',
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
          <span>{isEn ? 'Create Template' : 'Tạo template mới'}</span>
        </button>
      </div>

      {/* Tabs Kênh */}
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
          { key: 'ALL', label: isEn ? 'All Channels' : 'Tất cả kênh' },
          { key: 'EMAIL', label: 'Email' },
          { key: 'SMS', label: 'SMS & Zalo ZNS' },
          { key: 'PUSH', label: 'Push Notification' },
        ].map((tab) => {
          const isActive = activeChannel === tab.key
          return (
            <button
              key={tab.key}
              onClick={() => handleChannelChange(tab.key)}
              style={{
                borderTop: 'none',
                borderLeft: 'none',
                borderRight: 'none',
                background: 'none',
                padding: '12px 4px',
                fontSize: '14px',
                fontWeight: isActive ? 700 : 500,
                color: isActive ? 'var(--brand-text)' : 'var(--text-muted)',
                borderBottom: isActive ? '2px solid var(--brand-primary)' : '2px solid transparent',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                whiteSpace: 'nowrap',
              }}
            >
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      {/* Toolbar Search */}
      <div style={{ marginBottom: '24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ position: 'relative', width: '340px', maxWidth: '100%' }}>
          <MagnifyingGlass size={16} style={{ position: 'absolute', left: '12px', top: '12px', color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={isEn ? 'Search templates by name or subject...' : 'Tìm template theo tên hoặc tiêu đề...'}
            style={{
              width: '100%',
              padding: '9px 12px 9px 36px',
              borderRadius: '8px',
              border: '1px solid var(--border-strong)',
              fontSize: '13px',
              outline: 'none',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
            }}
          />
        </div>
      </div>

      {/* Grid 2 Columns of Templates */}
      {isLoading ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(420px, 1fr))',
            gap: '20px',
          }}
        >
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderRadius: '12px',
                border: '1px solid var(--border-default)',
                padding: '24px',
                height: '180px',
              }}
            >
              <div style={{ width: '140px', height: '18px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px', marginBottom: '12px' }} />
              <div style={{ width: '280px', height: '14px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px', marginBottom: '8px' }} />
              <div style={{ width: '200px', height: '12px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px' }} />
            </div>
          ))}
        </div>
      ) : filteredTemplates.length === 0 ? (
        <div
          style={{
            padding: '80px 20px',
            textAlign: 'center',
            backgroundColor: 'var(--bg-surface)',
            borderRadius: '12px',
            border: '1px solid var(--border-default)',
          }}
        >
          <EnvelopeSimple size={48} weight="duotone" style={{ color: 'var(--text-muted)', margin: '0 auto 16px auto' }} />
          <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 6px 0' }}>
            {isEn ? 'No matching templates found' : 'Chưa có template nào phù hợp'}
          </h3>
          <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', margin: '0 0 20px 0' }}>
            {isEn
              ? 'Create your first automated message template to send emails and notifications to customers'
              : 'Hãy tạo mẫu thông báo đầu tiên để tự động hóa gửi email và tin nhắn cho khách hàng'}
          </p>
          <button
            onClick={() => setIsCreateModalOpen(true)}
            style={{
              padding: '10px 20px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'var(--brand-primary)',
              color: '#FFFFFF',
              fontSize: '13.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {isEn ? '+ Create Template' : '+ Tạo template mới'}
          </button>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(420px, 1fr))',
            gap: '20px',
          }}
        >
          {filteredTemplates.map((item) => {
            const channel = getTemplateChannel(item)
            const badge = getChannelBadge(channel)
            const ChannelIcon = badge.icon

            return (
              <div
                key={item.id}
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderRadius: '14px',
                  border: '1px solid var(--border-default)',
                  padding: '22px',
                  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '16px',
                  transition: 'all 0.2s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = 'var(--brand-primary)'
                  e.currentTarget.style.boxShadow = '0 10px 15px -3px rgba(0, 0, 0, 0.08)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'var(--border-default)'
                  e.currentTarget.style.boxShadow = '0 1px 3px rgba(0, 0, 0, 0.05)'
                }}
              >
                {/* Top Content */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                    {/* Channel badge */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '12px',
                          fontWeight: 700,
                          backgroundColor: badge.bg,
                          color: badge.color,
                        }}
                      >
                        <ChannelIcon size={14} weight="bold" />
                        <span>{badge.label}</span>
                      </span>

                      <span
                        style={{
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          backgroundColor: item.status === 'ACTIVE' ? 'var(--state-success-bg)' : 'var(--state-warning-bg)',
                          color: item.status === 'ACTIVE' ? 'var(--state-success-text)' : 'var(--state-warning-text)',
                        }}
                      >
                        {item.status === 'ACTIVE' ? (isEn ? 'Active' : 'Sẵn sàng') : (isEn ? 'Draft' : 'Bản nháp')}
                      </span>
                    </div>

                    <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                      {isEn ? 'Updated:' : 'Sửa:'} {new Date(item.updatedAt || item.createdAt).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}
                    </span>
                  </div>

                  {/* Title & Subject */}
                  <h3
                    style={{
                      fontSize: '16px',
                      fontWeight: 700,
                      color: 'var(--text-primary)',
                      margin: '0 0 6px 0',
                      fontFamily: 'var(--font-manrope)',
                    }}
                  >
                    {item.name}
                  </h3>

                  <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '10px', display: 'flex', gap: '6px' }}>
                    <span style={{ fontWeight: 600, color: 'var(--text-muted)' }}>{isEn ? 'Subject:' : 'Tiêu đề:'}</span>
                    <span style={{ color: 'var(--text-primary)' }}>{item.subject || '—'}</span>
                  </div>

                  <p
                    style={{
                      fontSize: '12.5px',
                      color: 'var(--text-muted)',
                      margin: 0,
                      lineHeight: 1.4,
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      backgroundColor: 'var(--bg-surface-muted)',
                      padding: '8px 12px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    {item.content.replace(/<[^>]*>?/gm, '')}
                  </p>
                </div>

                {/* Bottom Actions */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingTop: '14px',
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTemplate(item)
                        setIsEditDrawerOpen(true)
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '6px 12px',
                        borderRadius: '6px',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-secondary)',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      <PencilSimple size={14} />
                      <span>{isEn ? 'Edit' : 'Sửa'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTemplate(item)
                        setIsPreviewDialogOpen(true)
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '6px 12px',
                        borderRadius: '6px',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-secondary)',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      <Eye size={14} />
                      <span>{isEn ? 'Preview' : 'Xem trước'}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (confirm(isEn ? `Are you sure you want to delete template "${item.name}"?` : `Bạn có chắc muốn xóa template "${item.name}"?`)) {
                        deleteMutation.mutate(item.id)
                      }
                    }}
                    style={{
                      border: 'none',
                      background: 'none',
                      cursor: 'pointer',
                      color: 'var(--text-muted)',
                      padding: '6px',
                      borderRadius: '6px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--state-danger-text)')}
                    onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
                  >
                    <Trash size={16} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Create Modal */}
      {isCreateModalOpen && (
        <CreateTemplateModal
          isEn={isEn}
          onClose={() => setIsCreateModalOpen(false)}
          onSuccess={() => {
            setToastMessage({ type: 'success', message: isEn ? 'New template created successfully' : 'Tạo template mới thành công' })
            queryClient.invalidateQueries({ queryKey: ['marketing-templates'] })
          }}
        />
      )}

      {/* Edit Drawer */}
      {selectedTemplate && (
        <TemplateEditDrawer
          isEn={isEn}
          template={selectedTemplate}
          isOpen={isEditDrawerOpen}
          onClose={() => {
            setIsEditDrawerOpen(false)
            setSelectedTemplate(null)
          }}
          onSuccess={() => {
            setToastMessage({ type: 'success', message: isEn ? 'Template updated successfully' : 'Đã cập nhật template thành công' })
            queryClient.invalidateQueries({ queryKey: ['marketing-templates'] })
          }}
        />
      )}

      {/* Preview Dialog */}
      {selectedTemplate && isPreviewDialogOpen && (
        <TemplatePreviewDialog
          isEn={isEn}
          template={selectedTemplate}
          onClose={() => {
            setIsPreviewDialogOpen(false)
            setSelectedTemplate(null)
          }}
        />
      )}
    </div>
  )
}

// ─── Sub-Component: CreateTemplateModal ──────────────────────────────────────

function CreateTemplateModal({ isEn, onClose, onSuccess }: { isEn: boolean; onClose: () => void; onSuccess: () => void }) {
  const [name, setName] = useState('')
  const [subject, setSubject] = useState('')
  const [content, setContent] = useState('')
  const [channel, setChannel] = useState<'EMAIL' | 'SMS' | 'ZNS' | 'PUSH'>('EMAIL')
  const [format, setFormat] = useState<'HTML' | 'TEXT'>('HTML')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !subject.trim() || !content.trim()) {
      setError(isEn ? 'Please fill in all required fields' : 'Vui lòng điền đầy đủ các trường bắt buộc')
      return
    }

    setLoading(true)
    setError(null)

    try {
      const res = await fetch('/api/marketing/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          subject: subject.trim(),
          content: content.trim(),
          format,
          status: 'ACTIVE',
        }),
      })

      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.message || json.error || (isEn ? 'Failed to create template' : 'Tạo template thất bại'))
      }

      onSuccess()
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isEn ? 'Error creating template' : 'Có lỗi xảy ra khi tạo template'))
    } finally {
      setLoading(false)
    }
  }

  const insertVariable = (varName: string) => {
    setContent((prev) => `${prev} {{${varName}}}`)
  }

  return (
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
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '600px',
          backgroundColor: 'var(--bg-surface)',
          borderRadius: '16px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          overflow: 'hidden',
          animation: 'fadeIn 0.2s ease-out',
        }}
      >
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid var(--border-default)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'var(--bg-surface-muted)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                backgroundColor: 'var(--brand-surface)',
                color: 'var(--brand-text)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <EnvelopeSimple size={22} weight="bold" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-manrope)' }}>
                {isEn ? 'Create New Notification Template' : 'Tạo Template Thông Báo Mới'}
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                {isEn ? 'Automated message templates sent via Email, SMS or push channels' : 'Mẫu nội dung tự động gửi tới học viên qua Email hoặc Tin nhắn'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              color: 'var(--text-muted)',
              padding: '6px',
              borderRadius: '8px',
            }}
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '24px' }}>
          {error && (
            <div
              style={{
                backgroundColor: 'var(--state-danger-bg)',
                border: '1px solid var(--state-danger-border)',
                color: 'var(--state-danger-text)',
                padding: '12px 14px',
                borderRadius: '10px',
                fontSize: '13px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '18px',
              }}
            >
              <WarningCircle size={18} weight="bold" />
              <span>{error}</span>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px', marginBottom: '14px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                {isEn ? 'Template Name' : 'Tên template'} <span style={{ color: 'var(--state-danger-text)' }}>*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isEn ? 'e.g. Class Booking Confirmation Email' : 'Ví dụ: Email Xác nhận đặt lịch ca học'}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: '13px',
                  outline: 'none',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                {isEn ? 'Channel' : 'Kênh gửi'}
              </label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as 'EMAIL' | 'SMS' | 'ZNS' | 'PUSH')}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '13px',
                  outline: 'none',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="EMAIL">Email</option>
                <option value="SMS">SMS Brandname</option>
                <option value="ZNS">Zalo ZNS</option>
                <option value="PUSH">Push App</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px', marginBottom: '14px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                {isEn ? 'Subject Line' : 'Tiêu đề (Subject)'} <span style={{ color: 'var(--state-danger-text)' }}>*</span>
              </label>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={isEn ? 'e.g. Booking confirmed at {{studio_name}}' : 'Ví dụ: Xác nhận đặt chỗ thành công tại {{studio_name}}'}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: '13px',
                  outline: 'none',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                {isEn ? 'Format' : 'Định dạng'}
              </label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as 'HTML' | 'TEXT')}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '13px',
                  outline: 'none',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="HTML">HTML</option>
                <option value="TEXT">{isEn ? 'Plain text' : 'Văn bản thuần'}</option>
              </select>
            </div>
          </div>

          <div style={{ marginBottom: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                {isEn ? 'Message Body' : 'Nội dung thông báo'} <span style={{ color: 'var(--state-danger-text)' }}>*</span>
              </label>
              <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                {['name', 'studio_name', 'class_name', 'start_time'].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => insertVariable(v)}
                    style={{
                      padding: '2px 6px',
                      borderRadius: '4px',
                      border: '1px solid var(--border-default)',
                      backgroundColor: 'var(--brand-surface)',
                      color: 'var(--brand-text)',
                      fontSize: '11px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    + {`{{${v}}}`}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              rows={6}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={isEn ? 'Hello {{name}}, Your booking for {{class_name}} on {{start_time}} is confirmed...' : 'Xin chào {{name}}, Bạn đã đặt lịch thành công lớp {{class_name}} vào lúc {{start_time}}...'}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '13px',
                outline: 'none',
                fontFamily: 'monospace',
                resize: 'vertical',
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              style={{
                padding: '10px 18px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isEn ? 'Cancel' : 'Hủy'}
            </button>
            <button
              type="submit"
              disabled={loading}
              style={{
                padding: '10px 20px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: 'var(--brand-primary)',
                color: '#FFFFFF',
                fontSize: '13px',
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              {loading && <SpinnerGap size={16} className="animate-spin" />}
              <span>{loading ? (isEn ? 'Creating...' : 'Đang tạo...') : (isEn ? 'Create Template' : 'Tạo template')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ─── Sub-Component: TemplateEditDrawer ───────────────────────────────────────

function TemplateEditDrawer({
  isEn,
  template,
  isOpen,
  onClose,
  onSuccess,
}: {
  isEn: boolean
  template: MarketingTemplateItem
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
}) {
  const [name, setName] = useState(template.name)
  const [subject, setSubject] = useState(template.subject)
  const [content, setContent] = useState(template.content)
  const [format, setFormat] = useState<'TEXT' | 'HTML'>(template.format || 'HTML')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setName(template.name)
    setSubject(template.subject)
    setContent(template.content)
    setFormat(template.format || 'HTML')
  }, [template])

  if (!isOpen) return null

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    try {
      const res = await fetch(`/api/marketing/templates/${template.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          subject: subject.trim(),
          content: content.trim(),
          format,
          expectedVersion: template.version,
        }),
      })

      const json = await res.json()
      if (!res.ok) throw new Error(json.message || json.error || (isEn ? 'Failed to update template' : 'Cập nhật template thất bại'))

      onSuccess()
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isEn ? 'Error saving changes' : 'Có lỗi xảy ra khi lưu'))
    } finally {
      setLoading(false)
    }
  }

  // Render dummy preview replacing placeholders
  const renderPreview = () => {
    let preview = content
    preview = preview.replace(/{{name}}/g, isEn ? 'John Doe' : 'Nguyễn Văn A')
    preview = preview.replace(/{{studio_name}}/g, 'STUVIN Yoga Studio')
    preview = preview.replace(/{{class_name}}/g, 'Vinyasa Flow 60')
    preview = preview.replace(/{{start_time}}/g, '09:00, 25/08/2026')
    return preview
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(3px)',
        zIndex: 9000,
        display: 'flex',
        justifyContent: 'flex-end',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '840px',
          height: '100%',
          backgroundColor: 'var(--bg-surface)',
          boxShadow: '-4px 0 25px rgba(0, 0, 0, 0.15)',
          display: 'flex',
          flexDirection: 'column',
          animation: 'slideLeft 0.25s ease-out',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 24px',
            borderBottom: '1px solid var(--border-default)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'var(--bg-surface-muted)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                backgroundColor: 'var(--brand-surface)',
                color: 'var(--brand-text)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <PencilSimple size={20} weight="bold" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-manrope)' }}>
                {isEn ? 'Edit Message Template' : 'Chỉnh sửa Template Thông Báo'}
              </h2>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                ID: {template.id}
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              color: 'var(--text-muted)',
              padding: '6px',
              borderRadius: '8px',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* 2-Column Split: Form on Left, Live Preview on Right */}
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', overflow: 'hidden' }}>
          {/* Left: Edit Form */}
          <form onSubmit={handleSave} style={{ padding: '24px', overflowY: 'auto', borderRight: '1px solid var(--border-default)' }}>
            {error && (
              <div
                style={{
                  backgroundColor: 'var(--state-danger-bg)',
                  border: '1px solid var(--state-danger-border)',
                  color: 'var(--state-danger-text)',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  fontSize: '12.5px',
                  marginBottom: '14px',
                }}
              >
                {error}
              </div>
            )}

            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                {isEn ? 'Template Name' : 'Tên template'}
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: '13px',
                  outline: 'none',
                }}
              />
            </div>

            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                {isEn ? 'Subject Line' : 'Tiêu đề (Subject)'}
              </label>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: '13px',
                  outline: 'none',
                }}
              />
            </div>

            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                {isEn ? 'Content Format' : 'Định dạng nội dung'}
              </label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as 'TEXT' | 'HTML')}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '13px',
                  outline: 'none',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="HTML">{isEn ? 'HTML (Rich Formatting)' : 'HTML (Định dạng nâng cao)'}</option>
                <option value="TEXT">{isEn ? 'Plain text' : 'Văn bản thuần (Plain text)'}</option>
              </select>
            </div>

            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                {isEn ? 'Template Content' : 'Nội dung template'}
              </label>
              <textarea
                rows={12}
                required
                value={content}
                onChange={(e) => setContent(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: '13px',
                  fontFamily: 'monospace',
                  outline: 'none',
                  resize: 'vertical',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                style={{
                  padding: '8px 14px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-secondary)',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="submit"
                disabled={loading}
                style={{
                  padding: '8px 16px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: 'var(--brand-primary)',
                  color: '#FFFFFF',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: loading ? 'not-allowed' : 'pointer',
                }}
              >
                {loading ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save Changes' : 'Lưu thay đổi')}
              </button>
            </div>
          </form>

          {/* Right: Live Preview Panel */}
          <div style={{ padding: '24px', backgroundColor: 'var(--bg-surface-muted)', overflowY: 'auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-secondary)' }}>{isEn ? 'Real-time Live Preview' : 'Xem trước nội dung thực tế'}</span>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{isEn ? 'Customer Demo: John Doe' : 'Demo khách hàng: Nguyễn Văn A'}</span>
            </div>

            <div
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderRadius: '10px',
                border: '1px solid var(--border-default)',
                padding: '16px',
                boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
              }}
            >
              <div style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: '10px', marginBottom: '12px' }}>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>{isEn ? 'EMAIL SUBJECT' : 'TIÊU ĐỀ EMAIL'}</div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                  {subject.replace(/{{studio_name}}/g, 'STUVIN Studio')}
                </div>
              </div>

              <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                {renderPreview()}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Sub-Component: TemplatePreviewDialog ────────────────────────────────────

function TemplatePreviewDialog({
  isEn,
  template,
  onClose,
}: {
  isEn: boolean
  template: MarketingTemplateItem
  onClose: () => void
}) {
  return (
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
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '560px',
          backgroundColor: 'var(--bg-surface)',
          borderRadius: '16px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-default)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'var(--bg-surface-muted)',
          }}
        >
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
            {isEn ? 'Preview: ' : 'Xem trước: '}{template.name}
          </h3>
          <button onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: '24px' }}>
          <div style={{ marginBottom: '14px', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>{isEn ? 'NOTIFICATION SUBJECT' : 'TIÊU ĐỀ THÔNG BÁO'}</div>
            <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
              {template.subject}
            </div>
          </div>

          <div
            style={{
              padding: '16px',
              backgroundColor: 'var(--bg-surface-muted)',
              borderRadius: '8px',
              border: '1px solid var(--border-default)',
              fontSize: '13.5px',
              color: 'var(--text-secondary)',
              lineHeight: 1.6,
              whiteSpace: 'pre-wrap',
            }}
          >
            {template.content}
          </div>
        </div>

        <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border-default)', backgroundColor: 'var(--bg-surface-muted)', textAlign: 'right' }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-secondary)',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {isEn ? 'Close' : 'Đóng'}
          </button>
        </div>
      </div>
    </div>
  )
}
