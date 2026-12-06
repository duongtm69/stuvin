'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'

interface StepAction {
  actionType: 'WAIT_DURATION' | 'WAIT_UNTIL_LOCAL_TIME' | 'SEND_EMAIL' | 'ADD_CUSTOMER_TAG' | 'REMOVE_CUSTOMER_TAG' | 'CREATE_STAFF_TASK'
  durationMinutes?: number
  timeOfDay?: string
  timezone?: string
  templateId?: string
  subject?: string
  content?: string
  format?: 'HTML' | 'TEXT'
  tag?: string
  title?: string
  description?: string
}

interface JourneyVersion {
  id: string
  versionNumber: number
  triggerDefinition: { type: string; conditions?: Record<string, unknown> }
  entryFilterDefinition?: Record<string, unknown> | null
  stepDefinition: StepAction[]
  status: 'DRAFT' | 'PUBLISHED' | 'RETIRED'
  publishedAt?: string | null
  publishedBy?: string | null
  checksum?: string | null
}

interface JourneyDetail {
  id: string
  name: string
  subjectType: 'LEAD' | 'CUSTOMER'
  status: 'DRAFT' | 'PUBLISHED' | 'PAUSED' | 'ARCHIVED'
  activeVersionId: string | null
  version: number
  createdBy: string
  createdAt: string
  versions: JourneyVersion[]
}

interface EnrollmentItem {
  id: string
  subjectType: string
  subjectId: string
  sourceEventId: string
  sourceEventType: string
  status: 'ACTIVE' | 'WAITING' | 'COMPLETED' | 'CANCELLED' | 'FAILED'
  currentStepIndex: number
  startedAt: string
  completedAt?: string | null
  failureReason?: string | null
  stepExecutions?: Array<{
    id: string
    stepIndex: number
    actionType: string
    status: string
    scheduledFor?: string | null
    attempts?: Array<{
      id: string
      attemptNumber: number
      status: string
      occurredAt: string
    }>
  }>
}

export function AutomationDetailClient({ journeyId }: { journeyId: string }) {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [journey, setJourney] = useState<JourneyDetail | null>(null)
  const [enrollments, setEnrollments] = useState<EnrollmentItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'STEPS' | 'ENROLLMENTS' | 'VERSIONS'>('STEPS')

  // Step editing state
  const [steps, setSteps] = useState<StepAction[]>([])
  const [savingSteps, setSavingSteps] = useState(false)
  const [stepMsg, setStepMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Add Step modal
  const [showAddStepModal, setShowAddStepModal] = useState(false)
  const [newActionType, setNewActionType] = useState<StepAction['actionType']>('SEND_EMAIL')
  const [emailSubject, setEmailSubject] = useState('')
  const [emailContent, setEmailContent] = useState('')
  const [waitMinutes, setWaitMinutes] = useState(60)
  const [tagValue, setTagValue] = useState('')
  const [taskTitle, setTaskTitle] = useState('')
  const [taskDesc, setTaskDesc] = useState('')

  async function loadJourney() {
    try {
      setLoading(true)
      const [jRes, eRes] = await Promise.all([
        fetch(`/api/marketing/automations/${journeyId}`),
        fetch(`/api/marketing/automations/${journeyId}/enrollments`),
      ])

      if (!jRes.ok) throw new Error(isEn ? 'Failed to load journey details' : 'Không thể tải chi tiết quy trình tự động')
      const jJson = await jRes.json()
      setJourney(jJson.data)

      const draftOrActive = jJson.data.versions.find((v: JourneyVersion) => v.status === 'DRAFT') || jJson.data.versions[0]
      if (draftOrActive) {
        setSteps(draftOrActive.stepDefinition || [])
      }

      if (eRes.ok) {
        const eJson = await eRes.json()
        setEnrollments(eJson.data || [])
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : (isEn ? 'Failed to load journey' : 'Không thể tải quy trình tự động'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadJourney()
  }, [journeyId])

  async function handlePublish() {
    try {
      setError(null)
      const res = await fetch(`/api/marketing/automations/${journeyId}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.error || (isEn ? 'Failed to publish journey' : 'Không thể kích hoạt quy trình'))
      }
      loadJourney()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : (isEn ? 'Publish error' : 'Lỗi khi kích hoạt'))
    }
  }

  async function handlePause() {
    try {
      setError(null)
      const res = await fetch(`/api/marketing/automations/${journeyId}/pause`, { method: 'POST' })
      if (!res.ok) throw new Error(isEn ? 'Failed to pause journey' : 'Không thể tạm dừng quy trình')
      loadJourney()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : (isEn ? 'Pause error' : 'Lỗi khi tạm dừng'))
    }
  }

  async function handleResume() {
    try {
      setError(null)
      const res = await fetch(`/api/marketing/automations/${journeyId}/resume`, { method: 'POST' })
      if (!res.ok) throw new Error(isEn ? 'Failed to resume journey' : 'Không thể tiếp tục quy trình')
      loadJourney()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : (isEn ? 'Resume error' : 'Lỗi khi tiếp tục'))
    }
  }

  async function handleSaveSteps() {
    try {
      setSavingSteps(true)
      setStepMsg(null)

      const res = await fetch(`/api/marketing/automations/${journeyId}/steps`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ steps }),
      })

      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.error || (isEn ? 'Failed to save steps' : 'Không thể lưu các bước quy trình'))
      }

      setStepMsg({ type: 'success', text: isEn ? 'Steps saved successfully' : 'Đã lưu các bước quy trình thành công' })
      loadJourney()
    } catch (e: unknown) {
      setStepMsg({ type: 'error', text: e instanceof Error ? e.message : (isEn ? 'Error saving steps' : 'Lỗi khi lưu các bước quy trình') })
    } finally {
      setSavingSteps(false)
    }
  }

  async function handleCreateDraftVersion() {
    try {
      setError(null)
      const res = await fetch(`/api/marketing/automations/${journeyId}/steps?action=draft`, {
        method: 'POST',
      })
      if (!res.ok) throw new Error(isEn ? 'Failed to create draft version' : 'Không thể tạo phiên bản nháp')
      loadJourney()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : (isEn ? 'Draft creation error' : 'Lỗi khi tạo phiên bản nháp'))
    }
  }

  function handleAddStep(e: React.FormEvent) {
    e.preventDefault()
    let stepToAdd: StepAction

    if (newActionType === 'SEND_EMAIL') {
      stepToAdd = {
        actionType: 'SEND_EMAIL',
        subject: emailSubject || (isEn ? 'Important Update' : 'Thông báo quan trọng'),
        content: emailContent || (isEn ? 'Hello {{name}}, here is your update.' : 'Xin chào {{name}}, đây là thông tin cập nhật.'),
        format: 'HTML',
      }
    } else if (newActionType === 'WAIT_DURATION') {
      stepToAdd = {
        actionType: 'WAIT_DURATION',
        durationMinutes: Number(waitMinutes),
      }
    } else if (newActionType === 'ADD_CUSTOMER_TAG' || newActionType === 'REMOVE_CUSTOMER_TAG') {
      stepToAdd = {
        actionType: newActionType,
        tag: tagValue.trim() || 'VIP',
      }
    } else {
      stepToAdd = {
        actionType: 'CREATE_STAFF_TASK',
        title: taskTitle.trim() || (isEn ? 'Staff Task' : 'Nhiệm vụ nhân viên'),
        ...(taskDesc.trim() ? { description: taskDesc.trim() } : {}),
      }
    }

    setSteps([...steps, stepToAdd])
    setShowAddStepModal(false)
  }

  function handleRemoveStep(index: number) {
    setSteps(steps.filter((_, i) => i !== index))
  }

  const getStatusBadge = (status: JourneyDetail['status']) => {
    switch (status) {
      case 'PUBLISHED':
        return <span className="text-xs font-semibold px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">{isEn ? 'PUBLISHED' : 'ĐÃ KÍCH HOẠT'}</span>
      case 'PAUSED':
        return <span className="text-xs font-semibold px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300">{isEn ? 'PAUSED' : 'TẠM DỪNG'}</span>
      case 'ARCHIVED':
        return <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">{isEn ? 'ARCHIVED' : 'ĐÃ LƯU TRỮ'}</span>
      default:
        return <span className="text-xs font-semibold px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300">{isEn ? 'DRAFT' : 'BẢN NHÁP'}</span>
    }
  }

  if (loading) {
    return <div className="py-12 text-center text-sm text-zinc-500">{isEn ? 'Loading journey details...' : 'Đang tải chi tiết quy trình...'}</div>
  }

  if (!journey) {
    return <div className="py-12 text-center text-sm text-red-500">{isEn ? 'Journey not found' : 'Không tìm thấy quy trình'}</div>
  }

  const hasDraft = journey.versions.some((v) => v.status === 'DRAFT')
  const activeVersion = journey.versions.find((v) => v.status === 'PUBLISHED') || journey.versions[0]

  return (
    <div className="space-y-6" data-testid="automation-detail-view">
      {/* Breadcrumbs & Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link href="/marketing/automations" className="text-xs font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">
            {isEn ? '← Back to Automations' : '← Quay lại danh sách chuỗi tự động'}
          </Link>
          <div className="flex items-center space-x-3 mt-1">
            <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">{journey.name}</h1>
            <span className="text-xs font-semibold px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
              {journey.subjectType}
            </span>
            {getStatusBadge(journey.status)}
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            {isEn ? 'Trigger: ' : 'Kích hoạt bởi: '}<code className="bg-zinc-100 dark:bg-zinc-800 px-1 py-0.5 rounded">{activeVersion?.triggerDefinition.type}</code>
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex items-center space-x-2">
          {hasDraft && (
            <button
              onClick={handlePublish}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
              data-testid="publish-journey-button"
            >
              {isEn ? 'Publish Journey' : 'Kích hoạt chuỗi'}
            </button>
          )}

          {!hasDraft && journey.status === 'PUBLISHED' && (
            <button
              onClick={handleCreateDraftVersion}
              className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
            >
              {isEn ? 'New Draft Version' : 'Tạo phiên bản nháp mới'}
            </button>
          )}

          {journey.status === 'PUBLISHED' && (
            <button
              onClick={handlePause}
              className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-amber-700"
              data-testid="pause-journey-button"
            >
              {isEn ? 'Pause' : 'Tạm dừng'}
            </button>
          )}

          {journey.status === 'PAUSED' && (
            <button
              onClick={handleResume}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
              data-testid="resume-journey-button"
            >
              {isEn ? 'Resume' : 'Tiếp tục'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-md bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b border-zinc-200 dark:border-zinc-800 space-x-4">
        <button
          onClick={() => setActiveTab('STEPS')}
          className={`pb-3 text-sm font-medium border-b-2 ${
            activeTab === 'STEPS'
              ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
              : 'border-transparent text-zinc-500 hover:text-zinc-700 dark:text-zinc-400'
          }`}
        >
          {isEn ? 'Steps' : 'Các bước thực thi'} ({steps.length})
        </button>
        <button
          onClick={() => setActiveTab('ENROLLMENTS')}
          className={`pb-3 text-sm font-medium border-b-2 ${
            activeTab === 'ENROLLMENTS'
              ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
              : 'border-transparent text-zinc-500 hover:text-zinc-700 dark:text-zinc-400'
          }`}
        >
          {isEn ? 'Enrollments' : 'Lượt tham gia'} ({enrollments.length})
        </button>
        <button
          onClick={() => setActiveTab('VERSIONS')}
          className={`pb-3 text-sm font-medium border-b-2 ${
            activeTab === 'VERSIONS'
              ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
              : 'border-transparent text-zinc-500 hover:text-zinc-700 dark:text-zinc-400'
          }`}
        >
          {isEn ? 'Version History' : 'Lịch sử phiên bản'} ({journey.versions.length})
        </button>
      </div>

      {/* Tab 1: Step Configuration */}
      {activeTab === 'STEPS' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {isEn ? 'Linear Step Sequence' : 'Trình tự thực thi các bước'}
            </h2>
            <div className="flex space-x-2">
              {hasDraft && (
                <>
                  <button
                    onClick={() => setShowAddStepModal(true)}
                    className="rounded-md border border-zinc-300 px-3 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
                    data-testid="add-step-button"
                  >
                    {isEn ? '+ Add Step' : '+ Thêm bước mới'}
                  </button>
                  <button
                    onClick={handleSaveSteps}
                    disabled={savingSteps}
                    className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {savingSteps ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save Steps' : 'Lưu các bước')}
                  </button>
                </>
              )}
            </div>
          </div>

          {stepMsg && (
            <div
              className={`rounded-md p-2.5 text-xs ${
                stepMsg.type === 'success'
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
              }`}
            >
              {stepMsg.text}
            </div>
          )}

          {steps.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-300 p-8 text-center text-xs text-zinc-500 dark:border-zinc-800">
              {isEn ? 'No steps defined. Add a step to begin configuring this journey.' : 'Chưa có bước nào. Nhấn Thêm bước để bắt đầu cấu hình quy trình.'}
            </div>
          ) : (
            <div className="space-y-3">
              {steps.map((step, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 shadow-sm"
                  data-testid={`step-row-${idx}`}
                >
                  <div className="flex items-center space-x-3">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-100 text-xs font-bold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                      {idx + 1}
                    </span>
                    <div>
                      <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">{step.actionType}</span>
                      <p className="text-xs text-zinc-500">
                        {step.actionType === 'SEND_EMAIL' && `${isEn ? 'Subject: ' : 'Tiêu đề: '} "${step.subject}"`}
                        {step.actionType === 'WAIT_DURATION' && `${isEn ? 'Wait: ' : 'Chờ: '} ${step.durationMinutes} ${isEn ? 'minutes' : 'phút'}`}
                        {step.actionType === 'WAIT_UNTIL_LOCAL_TIME' && `${isEn ? 'Wait until: ' : 'Chờ đến: '} ${step.timeOfDay}`}
                        {step.actionType === 'ADD_CUSTOMER_TAG' && `${isEn ? 'Add Tag: ' : 'Gắn nhãn: '} +${step.tag}`}
                        {step.actionType === 'REMOVE_CUSTOMER_TAG' && `${isEn ? 'Remove Tag: ' : 'Xóa nhãn: '} -${step.tag}`}
                        {step.actionType === 'CREATE_STAFF_TASK' && `${isEn ? 'Task: ' : 'Nhiệm vụ: '} "${step.title}"`}
                      </p>
                    </div>
                  </div>

                  {hasDraft && (
                    <button
                      onClick={() => handleRemoveStep(idx)}
                      className="text-xs text-red-500 hover:text-red-700"
                    >
                      {isEn ? 'Delete' : 'Xóa'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Enrollments */}
      {activeTab === 'ENROLLMENTS' && (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
            <table className="min-w-full divide-y divide-zinc-200 dark:divide-zinc-800">
              <thead className="bg-zinc-50 dark:bg-zinc-900/50">
                <tr>
                  <th className="px-4 py-2.5 text-left text-xs font-semibold text-zinc-500">{isEn ? 'Subject ID' : 'Mã đối tượng'}</th>
                  <th className="px-4 py-2.5 text-left text-xs font-semibold text-zinc-500">{isEn ? 'Source Event' : 'Sự kiện nguồn'}</th>
                  <th className="px-4 py-2.5 text-left text-xs font-semibold text-zinc-500">{isEn ? 'Step Index' : 'Bước hiện tại'}</th>
                  <th className="px-4 py-2.5 text-left text-xs font-semibold text-zinc-500">{isEn ? 'Status' : 'Trạng thái'}</th>
                  <th className="px-4 py-2.5 text-left text-xs font-semibold text-zinc-500">{isEn ? 'Started' : 'Bắt đầu lúc'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-xs">
                {enrollments.map((e) => (
                  <tr key={e.id} className="hover:bg-zinc-50/50 dark:hover:bg-zinc-900/20">
                    <td className="px-4 py-3 font-mono">{e.subjectId.slice(0, 12)}...</td>
                    <td className="px-4 py-3">{e.sourceEventType}</td>
                    <td className="px-4 py-3">{isEn ? 'Step' : 'Bước'} {e.currentStepIndex + 1}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200">
                        {e.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-zinc-400">{new Date(e.startedAt).toLocaleString(isEn ? 'en-US' : 'vi-VN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Version History */}
      {activeTab === 'VERSIONS' && (
        <div className="space-y-3">
          {journey.versions.map((v) => (
            <div key={v.id} className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold">{isEn ? 'Version' : 'Phiên bản'} {v.versionNumber}</span>
                <span className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 font-semibold">{v.status}</span>
              </div>
              <p className="text-zinc-500">Checksum: <code className="font-mono text-[10px]">{v.checksum || (isEn ? 'Pending Publish' : 'Chờ kích hoạt')}</code></p>
              {v.publishedAt && <p className="text-zinc-400">{isEn ? 'Published: ' : 'Đã phát hành: '}{new Date(v.publishedAt).toLocaleString(isEn ? 'en-US' : 'vi-VN')}</p>}
            </div>
          ))}
        </div>
      )}

      {/* Add Step Modal */}
      {showAddStepModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">{isEn ? 'Add Action Step' : 'Thêm Bước Hành Động'}</h2>
            <form onSubmit={handleAddStep} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">{isEn ? 'Action Type' : 'Loại hành động'}</label>
                <select
                  value={newActionType}
                  onChange={(e) => setNewActionType(e.target.value as StepAction['actionType'])}
                  className="mt-1 block w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                >
                  <option value="SEND_EMAIL">{isEn ? 'SEND_EMAIL (Send Email)' : 'SEND_EMAIL (Gửi Email)'}</option>
                  <option value="WAIT_DURATION">{isEn ? 'WAIT_DURATION (Wait Delay)' : 'WAIT_DURATION (Chờ một khoảng thời gian)'}</option>
                  <option value="ADD_CUSTOMER_TAG">{isEn ? 'ADD_CUSTOMER_TAG (Add Tag)' : 'ADD_CUSTOMER_TAG (Gắn nhãn học viên)'}</option>
                  <option value="REMOVE_CUSTOMER_TAG">{isEn ? 'REMOVE_CUSTOMER_TAG (Remove Tag)' : 'REMOVE_CUSTOMER_TAG (Xóa nhãn học viên)'}</option>
                  <option value="CREATE_STAFF_TASK">{isEn ? 'CREATE_STAFF_TASK (Create Staff Task)' : 'CREATE_STAFF_TASK (Tạo việc cho nhân viên)'}</option>
                </select>
              </div>

              {newActionType === 'SEND_EMAIL' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">{isEn ? 'Subject' : 'Tiêu đề'}</label>
                    <input
                      type="text"
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                      placeholder={isEn ? 'e.g. Welcome to STUVIN' : 'VD: Chào mừng bạn đến với trung tâm'}
                      className="mt-1 block w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">{isEn ? 'Email Content (HTML)' : 'Nội dung Email (HTML)'}</label>
                    <textarea
                      value={emailContent}
                      onChange={(e) => setEmailContent(e.target.value)}
                      placeholder="<p>Hello {{name}}, welcome!</p>"
                      className="mt-1 block w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                      rows={3}
                    />
                  </div>
                </>
              )}

              {newActionType === 'WAIT_DURATION' && (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">{isEn ? 'Duration (Minutes)' : 'Thời gian chờ (Phút)'}</label>
                  <input
                    type="number"
                    value={waitMinutes}
                    onChange={(e) => setWaitMinutes(Number(e.target.value))}
                    min={1}
                    max={525600}
                    className="mt-1 block w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
              )}

              {(newActionType === 'ADD_CUSTOMER_TAG' || newActionType === 'REMOVE_CUSTOMER_TAG') && (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">{isEn ? 'Tag Name' : 'Tên nhãn (Tag)'}</label>
                  <input
                    type="text"
                    value={tagValue}
                    onChange={(e) => setTagValue(e.target.value)}
                    placeholder="e.g. VIP_TRIAL"
                    className="mt-1 block w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
              )}

              {newActionType === 'CREATE_STAFF_TASK' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">{isEn ? 'Task Title' : 'Tiêu đề nhiệm vụ'}</label>
                    <input
                      type="text"
                      value={taskTitle}
                      onChange={(e) => setTaskTitle(e.target.value)}
                      placeholder={isEn ? 'e.g. Follow up on trial class' : 'VD: Gọi điện chăm sóc học viên sau buổi tập thử'}
                      className="mt-1 block w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">{isEn ? 'Description' : 'Mô tả chi tiết'}</label>
                    <textarea
                      value={taskDesc}
                      onChange={(e) => setTaskDesc(e.target.value)}
                      placeholder={isEn ? 'Check in with lead after first session...' : 'Kiểm tra mức độ hài lòng của khách sau buổi tập...'}
                      className="mt-1 block w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                      rows={2}
                    />
                  </div>
                </>
              )}

              <div className="flex justify-end space-x-3 pt-4 border-t border-zinc-100 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setShowAddStepModal(false)}
                  className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
                >
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
                  data-testid="submit-add-step"
                >
                  {isEn ? 'Add Step' : 'Thêm bước'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
