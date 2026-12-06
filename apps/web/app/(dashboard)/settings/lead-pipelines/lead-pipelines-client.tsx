'use client'

import React, { useState, useEffect } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  GitBranch,
  Plus,
  ArrowUp,
  ArrowDown,
  Trash,
  CheckCircle,
  WarningCircle,
  SpinnerGap,
  X,
  Trophy,
  XCircle,
} from '@phosphor-icons/react'

export interface PipelineStage {
  id: string
  name: string
  position: number
  terminalType: 'NONE' | 'WON' | 'LOST'
  archivedAt: string | null
  version: number
}

export interface Pipeline {
  id: string
  name: string
  status: string
  isDefault: boolean
  version: number
  stages: PipelineStage[]
}

interface PipelinesApiResponse {
  data: Pipeline[]
}

export function LeadPipelinesClient() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const queryClient = useQueryClient()

  const [selectedPipelineId, setSelectedPipelineId] = useState<string>('')
  const [showCreatePipeModal, setShowCreatePipeModal] = useState(false)
  const [newPipeName, setNewPipeName] = useState('')
  const [isDefaultPipe, setIsDefaultPipe] = useState(false)

  // Stage Create State
  const [showAddStage, setShowAddStage] = useState(false)
  const [newStageName, setNewStageName] = useState('')
  const [newStageTerminal, setNewStageTerminal] = useState<'NONE' | 'WON' | 'LOST'>('NONE')

  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Auto clear toast
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 4000)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [toastMessage])

  // Fetch Pipelines
  const { data: response, isLoading } = useQuery<PipelinesApiResponse>({
    queryKey: ['lead-pipelines-settings'],
    queryFn: async () => {
      const res = await fetch('/api/marketing/pipelines')
      if (!res.ok) throw new Error(isEn ? 'Unable to load pipelines' : 'Không thể tải danh sách phễu')
      return res.json()
    },
    staleTime: 30_000,
  })

  const pipelines = response?.data || []
  const activePipeline = pipelines.find((p) => p.id === selectedPipelineId) || pipelines[0]

  // Set default selected pipeline
  useEffect(() => {
    if (pipelines.length > 0 && !selectedPipelineId) {
      const def = pipelines.find((p) => p.isDefault) || pipelines[0]
      if (def) setSelectedPipelineId(def.id)
    }
  }, [pipelines, selectedPipelineId])

  // Mutation: Create Pipeline
  const createPipelineMutation = useMutation({
    mutationFn: async ({ name, isDefault }: { name: string; isDefault: boolean }) => {
      const res = await fetch('/api/marketing/pipelines', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, isDefault }),
      })
      if (!res.ok) {
        const errJson = await res.json()
        throw new Error(errJson.message || errJson.error || (isEn ? 'Failed to create pipeline' : 'Tạo phễu thất bại'))
      }
      return res.json()
    },
    onSuccess: (json) => {
      setToastMessage({ type: 'success', message: isEn ? 'Pipeline created successfully!' : 'Tạo phễu bán hàng mới thành công!' })
      setShowCreatePipeModal(false)
      setNewPipeName('')
      setIsDefaultPipe(false)
      queryClient.invalidateQueries({ queryKey: ['lead-pipelines-settings'] })
      if (json.data?.id) setSelectedPipelineId(json.data.id)
    },
    onError: (err: unknown) => {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : (isEn ? 'Error creating pipeline' : 'Có lỗi khi tạo phễu'),
      })
    },
  })

  // Mutation: Add Stage
  const addStageMutation = useMutation({
    mutationFn: async ({ pipelineId, name, terminalType }: { pipelineId: string; name: string; terminalType: 'NONE' | 'WON' | 'LOST' }) => {
      const res = await fetch(`/api/marketing/pipelines/${pipelineId}/stages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, terminalType }),
      })
      if (!res.ok) {
        const errJson = await res.json()
        throw new Error(errJson.message || errJson.error || (isEn ? 'Failed to add stage' : 'Thêm giai đoạn thất bại'))
      }
      return res.json()
    },
    onSuccess: () => {
      setToastMessage({ type: 'success', message: isEn ? 'New pipeline stage added!' : 'Đã thêm giai đoạn phễu mới!' })
      setShowAddStage(false)
      setNewStageName('')
      setNewStageTerminal('NONE')
      queryClient.invalidateQueries({ queryKey: ['lead-pipelines-settings'] })
    },
    onError: (err: unknown) => {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : (isEn ? 'Error adding stage' : 'Có lỗi khi thêm giai đoạn'),
      })
    },
  })

  // Mutation: Archive / Delete Stage
  const archiveStageMutation = useMutation({
    mutationFn: async ({ pipelineId, stageId }: { pipelineId: string; stageId: string }) => {
      const res = await fetch(`/api/marketing/pipelines/${pipelineId}/stages/${stageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isArchived: true }),
      })
      if (!res.ok) {
        const errJson = await res.json()
        throw new Error(errJson.message || errJson.error || (isEn ? 'Failed to delete stage' : 'Xóa giai đoạn thất bại'))
      }
      return res.json()
    },
    onSuccess: () => {
      setToastMessage({ type: 'success', message: isEn ? 'Stage archived successfully' : 'Đã lưu trữ giai đoạn thành công' })
      queryClient.invalidateQueries({ queryKey: ['lead-pipelines-settings'] })
    },
    onError: (err: unknown) => {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : (isEn ? 'Error archiving stage' : 'Lỗi khi lưu trữ giai đoạn'),
      })
    },
  })

  // Mutation: Reorder Stages
  const reorderStagesMutation = useMutation({
    mutationFn: async ({ pipelineId, stageIds }: { pipelineId: string; stageIds: string[] }) => {
      const res = await fetch(`/api/marketing/pipelines/${pipelineId}/stages/reorder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stageIds }),
      })
      if (!res.ok) {
        const errJson = await res.json()
        throw new Error(errJson.message || errJson.error || (isEn ? 'Failed to reorder stages' : 'Sắp xếp thất bại'))
      }
      return res.json()
    },
    onSuccess: () => {
      setToastMessage({ type: 'success', message: isEn ? 'Stage order updated!' : 'Đã cập nhật thứ tự các giai đoạn!' })
      queryClient.invalidateQueries({ queryKey: ['lead-pipelines-settings'] })
    },
    onError: (err: unknown) => {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : (isEn ? 'Error reordering stages' : 'Lỗi khi sắp xếp giai đoạn'),
      })
    },
  })

  const handleMoveStage = (index: number, direction: 'UP' | 'DOWN') => {
    if (!activePipeline) return
    const activeStages = (activePipeline.stages || []).filter((s) => !s.archivedAt)
    const newStages = [...activeStages]
    const targetIndex = direction === 'UP' ? index - 1 : index + 1
    if (targetIndex < 0 || targetIndex >= newStages.length) return

    const currentItem = newStages[index]
    const targetItem = newStages[targetIndex]
    if (!currentItem || !targetItem) return

    newStages[index] = targetItem
    newStages[targetIndex] = currentItem

    reorderStagesMutation.mutate({
      pipelineId: activePipeline.id,
      stageIds: newStages.map((s) => s.id),
    })
  }

  const activeStages = (activePipeline?.stages || [])
    .filter((s) => !s.archivedAt)
    .sort((a, b) => a.position - b.position)

  return (
    <div style={{ fontFamily: 'var(--font-inter)' }}>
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

      {/* Header & Pipeline Tabs */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '20px',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', gap: '8px', overflowX: 'auto' }}>
          {pipelines.map((pipe) => {
            const isSelected = activePipeline?.id === pipe.id
            return (
              <button
                key={pipe.id}
                onClick={() => setSelectedPipelineId(pipe.id)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  border: isSelected ? '1.5px solid var(--brand-primary)' : '1px solid var(--border-strong)',
                  backgroundColor: isSelected ? 'var(--brand-surface)' : 'var(--bg-surface)',
                  color: isSelected ? 'var(--brand-text)' : 'var(--text-secondary)',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <GitBranch size={16} weight={isSelected ? 'bold' : 'regular'} />
                <span>{pipe.name}</span>
                {pipe.isDefault && (
                  <span style={{ fontSize: '10.5px', padding: '1px 6px', borderRadius: '4px', backgroundColor: 'var(--brand-surface)', color: 'var(--brand-text)' }}>
                    {isEn ? 'Default' : 'Mặc định'}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <button
          onClick={() => setShowCreatePipeModal(true)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            backgroundColor: 'var(--brand-primary)',
            color: '#FFFFFF',
            border: 'none',
            borderRadius: '8px',
            padding: '9px 16px',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <Plus size={15} weight="bold" />
          <span>{isEn ? 'Create Pipeline' : 'Tạo Phễu mới'}</span>
        </button>
      </div>

      {/* Active Pipeline Card */}
      {isLoading ? (
        <div style={{ padding: '40px', textAlign: 'center' }}>
          <SpinnerGap size={32} className="animate-spin" style={{ color: 'var(--brand-text)', margin: '0 auto 8px' }} />
          <div style={{ fontSize: '13.5px', color: 'var(--text-muted)' }}>{isEn ? 'Loading stages...' : 'Đang tải danh sách giai đoạn...'}</div>
        </div>
      ) : !activePipeline ? (
        <div style={{ padding: '60px 20px', textAlign: 'center', backgroundColor: 'var(--bg-surface)', borderRadius: '12px', border: '1px solid var(--border-default)' }}>
          <GitBranch size={40} style={{ color: 'var(--text-muted)', margin: '0 auto 12px' }} />
          <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>{isEn ? 'No sales pipelines yet' : 'Chưa có phễu bán hàng nào'}</h3>
          <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', marginBottom: '16px' }}>
            {isEn ? 'Click "Create Pipeline" to set up your customer conversion workflow' : 'Nhấn "Tạo Phễu mới" để thiết lập quy trình chuyển đổi khách hàng'}
          </p>
        </div>
      ) : (
        <div
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderRadius: '14px',
            border: '1px solid var(--border-default)',
            padding: '24px',
            boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
          }}
        >
          {/* Pipeline Info Header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', paddingBottom: '16px', borderBottom: '1px solid var(--border-subtle)' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
                  {activePipeline.name}
                </h2>
                {activePipeline.isDefault && (
                  <span style={{ fontSize: '11.5px', padding: '2px 8px', borderRadius: '999px', backgroundColor: 'var(--state-success-bg)', color: 'var(--state-success-text)', fontWeight: 700 }}>
                    {isEn ? 'Default Pipeline' : 'Phễu mặc định'}
                  </span>
                )}
              </div>
              <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                {isEn ? 'Drag and drop or use arrow buttons to adjust steps in your Studio consultation journey' : 'Kéo thả hoặc sử dụng nút mũi tên để điều chỉnh các bước trong hành trình tư vấn của Studio'}
              </p>
            </div>

            <button
              onClick={() => setShowAddStage(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 16px',
                borderRadius: '8px',
                border: '1px solid var(--border-default)',
                backgroundColor: 'var(--brand-surface)',
                color: 'var(--brand-text)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Plus size={14} weight="bold" />
              <span>{isEn ? 'Add Stage' : 'Thêm giai đoạn'}</span>
            </button>
          </div>

          {/* Stages List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {activeStages.map((stage, idx) => {
              const isWon = stage.terminalType === 'WON'
              const isLost = stage.terminalType === 'LOST'

              return (
                <div
                  key={stage.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '14px 18px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-default)',
                    backgroundColor: isWon ? 'var(--state-success-bg)' : isLost ? 'var(--state-danger-bg)' : 'var(--bg-surface-muted)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {/* Left: Position & Stage Name */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <div
                      style={{
                        width: '28px',
                        height: '28px',
                        borderRadius: '50%',
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-strong)',
                        color: 'var(--text-primary)',
                        fontSize: '12px',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {idx + 1}
                    </div>

                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {stage.name}
                        </span>

                        {isWon && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '2px 8px', borderRadius: '4px', backgroundColor: 'var(--state-success-bg)', color: 'var(--state-success-text)', fontSize: '11px', fontWeight: 700 }}>
                            <Trophy size={12} weight="fill" />
                            <span>{isEn ? 'Won (Success)' : 'Thành công (Won)'}</span>
                          </span>
                        )}

                        {isLost && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '2px 8px', borderRadius: '4px', backgroundColor: 'var(--state-danger-bg)', color: 'var(--state-danger-text)', fontSize: '11px', fontWeight: 700 }}>
                            <XCircle size={12} weight="fill" />
                            <span>{isEn ? 'Lost (Closed)' : 'Thất bại (Lost)'}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Reorder & Delete */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                      type="button"
                      disabled={idx === 0 || reorderStagesMutation.isPending}
                      onClick={() => handleMoveStage(idx, 'UP')}
                      title={isEn ? 'Move up' : 'Di chuyển lên'}
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '6px',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-surface)',
                        color: idx === 0 ? 'var(--text-muted)' : 'var(--text-primary)',
                        cursor: idx === 0 ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <ArrowUp size={14} weight="bold" />
                    </button>

                    <button
                      type="button"
                      disabled={idx === activeStages.length - 1 || reorderStagesMutation.isPending}
                      onClick={() => handleMoveStage(idx, 'DOWN')}
                      title={isEn ? 'Move down' : 'Di chuyển xuống'}
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '6px',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-surface)',
                        color: idx === activeStages.length - 1 ? 'var(--text-muted)' : 'var(--text-primary)',
                        cursor: idx === activeStages.length - 1 ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <ArrowDown size={14} weight="bold" />
                    </button>

                    <button
                      type="button"
                      disabled={archiveStageMutation.isPending}
                      onClick={() => {
                        if (confirm(isEn ? `Are you sure you want to archive "${stage.name}"?` : `Xác nhận xóa giai đoạn "${stage.name}" khỏi phễu?`)) {
                          archiveStageMutation.mutate({
                            pipelineId: activePipeline.id,
                            stageId: stage.id,
                          })
                        }
                      }}
                      title={isEn ? 'Archive stage' : 'Lưu trữ giai đoạn'}
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '6px',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-muted)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--state-danger-text)')}
                      onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
                    >
                      <Trash size={14} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Add Stage Modal */}
      {showAddStage && activePipeline && (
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
            if (e.target === e.currentTarget) setShowAddStage(false)
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '460px',
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '16px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border-default)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'var(--bg-surface-muted)' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>{isEn ? 'Add New Stage' : 'Thêm giai đoạn mới'}</h3>
              <button type="button" aria-label={isEn ? 'Close' : 'Đóng'} onClick={() => setShowAddStage(false)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (newStageName.trim()) {
                  addStageMutation.mutate({
                    pipelineId: activePipeline.id,
                    name: newStageName.trim(),
                    terminalType: newStageTerminal,
                  })
                }
              }}
              style={{ padding: '24px' }}
            >
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  {isEn ? 'Stage Name' : 'Tên giai đoạn'} <span style={{ color: 'var(--state-danger-text)' }}>*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newStageName}
                  onChange={(e) => setNewStageName(e.target.value)}
                  placeholder={isEn ? 'e.g. Attended Trial Class' : 'Ví dụ: Đã tham gia buổi tập thử'}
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

              <div style={{ marginBottom: '24px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  {isEn ? 'Terminal Type' : 'Loại giai đoạn kết thúc'}
                </label>
                <select
                  value={newStageTerminal}
                  onChange={(e) => setNewStageTerminal(e.target.value as 'NONE' | 'WON' | 'LOST')}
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
                  <option value="NONE">{isEn ? 'Standard Stage (In Progress)' : 'Giai đoạn thông thường (Trong tiến trình)'}</option>
                  <option value="WON">{isEn ? 'Won Stage (Converted)' : 'Giai đoạn Thành công (Đã chuyển đổi)'}</option>
                  <option value="LOST">{isEn ? 'Lost Stage (Closed / Unresponsive)' : 'Giai đoạn Thất bại (Không có nhu cầu)'}</option>
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" onClick={() => setShowAddStage(false)} style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="submit"
                  disabled={addStageMutation.isPending || !newStageName.trim()}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'var(--brand-primary)',
                    color: '#FFFFFF',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: addStageMutation.isPending || !newStageName.trim() ? 'not-allowed' : 'pointer',
                  }}
                >
                  {addStageMutation.isPending ? (isEn ? 'Adding...' : 'Đang thêm...') : (isEn ? 'Add Stage' : 'Thêm giai đoạn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Pipeline Modal */}
      {showCreatePipeModal && (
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
            if (e.target === e.currentTarget) setShowCreatePipeModal(false)
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '460px',
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '16px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border-default)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'var(--bg-surface-muted)' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>{isEn ? 'Create New Pipeline' : 'Tạo Phễu Bán Hàng Mới'}</h3>
              <button type="button" aria-label={isEn ? 'Close' : 'Đóng'} onClick={() => setShowCreatePipeModal(false)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (newPipeName.trim()) {
                  createPipelineMutation.mutate({
                    name: newPipeName.trim(),
                    isDefault: isDefaultPipe,
                  })
                }
              }}
              style={{ padding: '24px' }}
            >
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  {isEn ? 'Pipeline Name' : 'Tên phễu tư vấn'} <span style={{ color: 'var(--state-danger-text)' }}>*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newPipeName}
                  onChange={(e) => setNewPipeName(e.target.value)}
                  placeholder={isEn ? 'e.g. Corporate Client Pipeline' : 'Ví dụ: Phễu Học Viên Doanh Nghiệp'}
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

              <div style={{ marginBottom: '24px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input
                  type="checkbox"
                  id="isDefault"
                  checked={isDefaultPipe}
                  onChange={(e) => setIsDefaultPipe(e.target.checked)}
                  style={{ width: '16px', height: '16px', accentColor: '#4F46E5' }}
                />
                <label htmlFor="isDefault" style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                  {isEn ? 'Set as default pipeline' : 'Đặt làm phễu tiếp nhận mặc định'}
                </label>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" onClick={() => setShowCreatePipeModal(false)} style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="submit"
                  disabled={createPipelineMutation.isPending || !newPipeName.trim()}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'var(--brand-primary)',
                    color: '#FFFFFF',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: createPipelineMutation.isPending || !newPipeName.trim() ? 'not-allowed' : 'pointer',
                  }}
                >
                  {createPipelineMutation.isPending ? (isEn ? 'Creating...' : 'Đang tạo...') : (isEn ? 'Create Pipeline' : 'Tạo Phễu')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
