'use client'

/**
 * apps/web/app/(dashboard)/settings/components/ai-agent-settings-section.tsx
 *
 * Full Production AI Support Agent Management Section:
 * - 24/7 Autonomous Auto-Reply switch & operating hours
 * - Brand tone & custom prompt instructions
 * - Human escalation rules (refunds, complaints, low confidence)
 * - Knowledge Base (FAQs) CRUD with category filters
 * - Interactive Test Sandbox / Simulator with live AI reply preview
 */

import React, { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  Robot,
  Sparkle,
  FloppyDisk,
  CheckCircle,
  Plus,
  Trash,
  PencilSimple,
  ShieldCheck,
  Clock,
  PaperPlaneTilt,
  SpinnerGap,
  X,
  Question,
} from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import type { StudioAiAgentSettings, StudioAiAgentFaqItem } from '@/lib/ai-agent-engine'

interface AiAgentApiResponse extends StudioAiAgentSettings {
  isAppActivated: boolean
  providerConfigured: boolean
  autoReplyReady: boolean
  stats: {
    totalAiReplies: number
    totalEscalations: number
  }
}

interface ApiResponse {
  success: boolean
  data: AiAgentApiResponse
}

export function AiAgentSettingsSection() {
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()

  // Form State
  const [enabled, setEnabled] = useState(false)
  const [operatingHours, setOperatingHours] = useState<'ALWAYS' | 'OUTSIDE_HOURS' | 'DISABLED'>('ALWAYS')
  const [businessStart, setBusinessStart] = useState('')
  const [businessEnd, setBusinessEnd] = useState('')
  const [businessDays, setBusinessDays] = useState<number[]>([])
  const [tone, setTone] = useState<'WARM_ENCOURAGING' | 'PROFESSIONAL' | 'YOUTHFUL'>('WARM_ENCOURAGING')
  const [escalateOnRefund, setEscalateOnRefund] = useState(true)
  const [escalateLowConfidence, setEscalateLowConfidence] = useState(true)
  const [confidenceThreshold, setConfidenceThreshold] = useState(0.75)
  const [handoffMessage, setHandoffMessage] = useState('')
  const [customPromptInstructions, setCustomPromptInstructions] = useState('')
  const [faqs, setFaqs] = useState<StudioAiAgentFaqItem[]>([])
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null)

  // FAQ Modal state
  const [showFaqModal, setShowFaqModal] = useState(false)
  const [editingFaq, setEditingFaq] = useState<StudioAiAgentFaqItem | null>(null)
  const [faqQuestion, setFaqQuestion] = useState('')
  const [faqAnswer, setFaqAnswer] = useState('')
  const [faqCategory, setFaqCategory] = useState<'GENERAL' | 'SCHEDULE' | 'PRICING' | 'POLICIES' | 'FACILITIES'>('GENERAL')

  // Sandbox simulation state
  const [testQuery, setTestQuery] = useState('')
  const [testResult, setTestResult] = useState<{
    suggestedReply: string
    intent: string
    confidence: number
    needsHuman: boolean
    matchedFaq?: string | null
  } | null>(null)
  const [testLoading, setTestLoading] = useState(false)

  // 1. Fetch AI Agent Settings
  const { data: agentData, isLoading } = useQuery<ApiResponse>({
    queryKey: ['ai-agent-settings'],
    queryFn: async (): Promise<ApiResponse> => {
      const res = await fetch('/api/ai/agent')
      if (!res.ok) throw new Error(isEn ? 'Unable to load AI Support Agent settings' : 'Không thể tải cấu hình AI Support Agent')
      return res.json() as Promise<ApiResponse>
    },
  })

  useEffect(() => {
    const d = agentData?.data
    if (d) {
      setEnabled(d.enabled)
      setOperatingHours(d.operatingHours)
      setBusinessStart(d.businessHours?.start ?? '')
      setBusinessEnd(d.businessHours?.end ?? '')
      setBusinessDays(d.businessHours?.days ?? [])
      setTone(d.tone)
      setEscalateOnRefund(d.escalateOnRefund)
      setEscalateLowConfidence(d.escalateLowConfidence)
      setConfidenceThreshold(d.confidenceThreshold)
      setHandoffMessage(d.handoffMessage)
      setCustomPromptInstructions(d.customPromptInstructions || '')
      setFaqs(d.faqs || [])
    }
  }, [agentData])

  // 2. Save Mutation
  const saveMutation = useMutation({
    mutationFn: async (payload: Partial<StudioAiAgentSettings>) => {
      const res = await fetch('/api/ai/agent', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to save configuration' : 'Lỗi khi lưu cấu hình'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ai-agent-settings'] })
      setSaveSuccessMsg(isEn ? 'Settings saved successfully!' : 'Đã lưu cấu hình AI Support Agent thành công!')
      setTimeout(() => setSaveSuccessMsg(null), 4000)
    },
    onError: (err: Error) => {
      alert(err.message)
    },
  })

  // 3. Test Simulation Runner
  const handleRunTest = async (queryText?: string) => {
    if (!agentData?.data.providerConfigured) return
    const q = (queryText || testQuery).trim()
    if (!q) return
    setTestLoading(true)
    setTestResult(null)
    try {
      const res = await fetch('/api/ai/agent/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: q,
          settings: {
            tone,
            escalateOnRefund,
            escalateLowConfidence,
            confidenceThreshold,
            handoffMessage,
            customPromptInstructions,
            faqs,
          },
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Simulation failed' : 'Chạy thử nghiệm thất bại'))
      setTestResult(json.data.result)
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : String(err))
    } finally {
      setTestLoading(false)
    }
  }

  // FAQ CRUD handlers
  const handleOpenAddFaq = () => {
    setEditingFaq(null)
    setFaqQuestion('')
    setFaqAnswer('')
    setFaqCategory('GENERAL')
    setShowFaqModal(true)
  }

  const handleOpenEditFaq = (faq: StudioAiAgentFaqItem) => {
    setEditingFaq(faq)
    setFaqQuestion(faq.question)
    setFaqAnswer(faq.answer)
    setFaqCategory(faq.category)
    setShowFaqModal(true)
  }

  const handleSaveFaqModal = (e: React.FormEvent) => {
    e.preventDefault()
    if (!faqQuestion.trim() || !faqAnswer.trim()) return

    if (editingFaq) {
      setFaqs((prev) =>
        prev.map((f) =>
          f.id === editingFaq.id
            ? { ...f, question: faqQuestion.trim(), answer: faqAnswer.trim(), category: faqCategory }
            : f,
        ),
      )
    } else {
      const newFaq: StudioAiAgentFaqItem = {
        id: `faq_${Date.now()}`,
        question: faqQuestion.trim(),
        answer: faqAnswer.trim(),
        category: faqCategory,
        enabled: true,
      }
      setFaqs((prev) => [newFaq, ...prev])
    }
    setShowFaqModal(false)
  }

  const handleDeleteFaq = (id: string) => {
    if (confirm(isEn ? 'Delete this FAQ entry?' : 'Xóa câu hỏi thường gặp này?')) {
      setFaqs((prev) => prev.filter((f) => f.id !== id))
    }
  }

  const handleToggleFaq = (id: string) => {
    setFaqs((prev) => prev.map((f) => (f.id === id ? { ...f, enabled: !f.enabled } : f)))
  }

  const handleSaveAll = () => {
    saveMutation.mutate({
      enabled,
      operatingHours,
      businessHours: businessStart && businessEnd && businessDays.length
        ? { start: businessStart, end: businessEnd, days: businessDays }
        : null,
      tone,
      escalateOnRefund,
      escalateLowConfidence,
      confidenceThreshold,
      handoffMessage,
      customPromptInstructions,
      faqs,
    })
  }

  const faqCategoryLabels: Record<StudioAiAgentFaqItem['category'], string> = isEn
    ? {
        GENERAL: 'General',
        SCHEDULE: 'Schedule',
        PRICING: 'Pricing',
        POLICIES: 'Policies',
        FACILITIES: 'Facilities',
      }
    : {
        GENERAL: 'Chung',
        SCHEDULE: 'Lịch học',
        PRICING: 'Học phí',
        POLICIES: 'Chính sách',
        FACILITIES: 'Cơ sở vật chất',
      }

  const quickPrompts = isEn
    ? [
        { label: 'Ask pricing', text: 'Hi, could you share the pricing for your class packages?' },
        { label: "Today's schedule", text: 'Do you have any evening Yoga classes today?' },
        { label: 'Parking info', text: 'Does the studio have motorbike or car parking?' },
        { label: 'Refund request', text: 'I would like to file a complaint and request a refund for an unused pass.' },
      ]
    : [
        { label: 'Hỏi giá tập', text: 'Shop ơi cho mình hỏi giá các gói thẻ tập bên mình' },
        { label: 'Hỏi lịch hôm nay', text: 'Hôm nay studio có ca tập Yoga nào lúc chiều tối không ạ?' },
        { label: 'Hỏi chỗ gửi xe', text: 'Studio có chỗ để xe máy ô tô không?' },
        { label: 'Yêu cầu hoàn tiền', text: 'Tôi muốn khiếu nại và hoàn tiền lại thẻ tập chưa kích hoạt' },
      ]

  if (isLoading) {
    return (
      <div className="p-8 text-center text-xs text-[var(--text-muted)] flex items-center justify-center gap-2">
        <SpinnerGap size={18} className="animate-spin text-[#6366F1]" />
        <span>{isEn ? 'Loading AI Support Agent settings...' : 'Đang tải cấu hình AI Support Agent...'}</span>
      </div>
    )
  }

  const stats = agentData?.data?.stats

  return (
    <div className="space-y-6">
      {/* Top Banner & Stats */}
      <div className="p-6 rounded-3xl bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white shadow-md relative overflow-hidden">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 backdrop-blur-md text-xs font-semibold text-blue-200 border border-white/10">
              <Robot size={15} weight="fill" className="text-cyan-400" />
              <span>{isEn ? 'STUVIN AI Engine 2.5 • Powered by Gemini' : 'STUVIN AI Engine 2.5 • Vận hành bởi Gemini'}</span>
            </div>
            <h2 className="text-2xl font-bold font-manrope tracking-tight">
              {isEn ? 'AI Support Agent' : 'Trợ lý AI CSKH (AI Support Agent)'}
            </h2>
            <p className="text-xs text-blue-100/80 max-w-xl leading-relaxed">
              {isEn
                ? 'Configure automatic replies using your studio schedule, published prices, cancellation settings, and verified FAQs.'
                : 'Cấu hình phản hồi tự động dựa trên lịch học, giá bán, chính sách hủy và câu trả lời FAQ đã xác thực của studio.'}
            </p>
          </div>

          {/* Quick Metrics */}
          <div className="flex items-center gap-3">
            <div className="px-4 py-3 rounded-2xl bg-white/10 backdrop-blur-md border border-white/10 text-center min-w-[100px]">
              <span className="text-[10px] text-blue-200 block uppercase font-bold tracking-wider">
                {isEn ? 'AI Replies' : 'Đã phản hồi'}
              </span>
              <span className="text-xl font-extrabold text-white">{stats?.totalAiReplies ?? 0}</span>
            </div>
            <div className="px-4 py-3 rounded-2xl bg-white/10 backdrop-blur-md border border-white/10 text-center min-w-[100px]">
              <span className="text-[10px] text-blue-200 block uppercase font-bold tracking-wider">
                {isEn ? 'Escalations' : 'Chuyển tiếp'}
              </span>
              <span className="text-xl font-extrabold text-amber-300">{stats?.totalEscalations ?? 0}</span>
            </div>
          </div>
        </div>
      </div>

      {saveSuccessMsg && (
        <div className="p-4 rounded-2xl bg-[var(--state-success-bg)] border border-[var(--state-success-border)] text-xs text-[var(--state-success-text)] flex items-center gap-2 animate-in fade-in">
          <CheckCircle size={18} weight="fill" className="text-[var(--state-success-text)] shrink-0" />
          <span>{saveSuccessMsg}</span>
        </div>
      )}

      {agentData?.data && (!agentData.data.providerConfigured || !agentData.data.isAppActivated) && (
        <div className="rounded-xl border border-[var(--state-warning-border)] bg-[var(--state-warning-bg)] p-4 text-xs text-[var(--state-warning-text)]" role="status">
          {!agentData.data.providerConfigured
            ? (isEn ? 'The AI provider is not configured. A STUVIN administrator must configure Gemini before automatic replies can be enabled.' : 'Dịch vụ AI chưa được cấu hình. Quản trị STUVIN cần cấu hình Gemini trước khi bật phản hồi tự động.')
            : (isEn ? 'Activate AI Support Agent in Apps before enabling automatic replies.' : 'Hãy kích hoạt AI Support Agent trong mục Ứng dụng trước khi bật phản hồi tự động.')}
        </div>
      )}
      {agentData?.data?.enabled && agentData.data.providerConfigured && agentData.data.isAppActivated
        && !agentData.data.autoReplyReady && (
          <div className="rounded-xl border border-[var(--state-warning-border)] bg-[var(--state-warning-bg)] p-4 text-xs text-[var(--state-warning-text)]" role="status">
            {isEn ? 'Automatic replies are not ready. Review the operating mode and business hours.' : 'Phản hồi tự động chưa sẵn sàng. Hãy kiểm tra chế độ và giờ làm việc.'}
          </div>
        )}

      {/* Grid Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left Column (2 Cols): Core Settings & Knowledge Base */}
        <div className="lg:col-span-2 space-y-6">
          {/* Card 1: Operating Mode & Voice */}
          <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs space-y-5">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope flex items-center gap-2">
                  <Sparkle size={18} className="text-[#6366F1]" weight="fill" />
                  <span>{isEn ? 'Operating Mode & Voice' : 'Chế độ Hoạt động & Giọng văn'}</span>
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {isEn
                    ? 'Define when the AI Agent automatically replies and its brand communication tone.'
                    : 'Cấu hình thời gian AI tự động phản hồi học viên và phong cách giao tiếp thương hiệu.'}
                </p>
              </div>

              {/* Master 24/7 Switch */}
              <label className="flex items-center gap-3 cursor-pointer">
                <span className="text-xs font-bold text-[var(--text-secondary)]">
                  {enabled ? (isEn ? 'Auto-reply selected' : 'Đã chọn phản hồi tự động') : (isEn ? 'Auto-reply off' : 'Tạm tắt phản hồi tự động')}
                </span>
                <input
                  type="checkbox"
                  checked={enabled}
                  disabled={!enabled && (!agentData?.data.providerConfigured || !agentData?.data.isAppActivated)}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="sr-only peer disabled:cursor-not-allowed"
                />
                <div className="w-11 h-6 bg-[var(--border-strong)] peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-[var(--border-strong)] after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#6366F1] relative"></div>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs pt-2">
              <div>
                <label className="font-semibold block mb-1 text-[var(--text-secondary)] flex items-center gap-1.5">
                  <Clock size={14} />
                  <span>{isEn ? 'Operating Schedule' : 'Khung giờ hoạt động'}</span>
                </label>
                <select
                  value={operatingHours}
                  onChange={(e) => setOperatingHours(e.target.value as StudioAiAgentSettings['operatingHours'])}
                  className="w-full px-3 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium focus:ring-2 focus:ring-[#6366F1]/20 outline-hidden"
                >
                  <option value="ALWAYS">{isEn ? '24/7 (Always respond automatically)' : '24/7 (Luôn tự động phản hồi học viên)'}</option>
                  <option value="OUTSIDE_HOURS">{isEn ? 'Outside configured business hours' : 'Ngoài giờ làm việc đã cấu hình'}</option>
                  <option value="DISABLED">{isEn ? 'Disabled (Copilot suggest only)' : 'Tắt tự động (Chỉ dùng nút Gợi ý trong Inbox)'}</option>
                </select>
              </div>

              <div>
                <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                  {isEn ? 'Tone of Voice' : 'Phong cách & Giọng văn phản hồi'}
                </label>
                <select
                  value={tone}
                  onChange={(e) => setTone(e.target.value as StudioAiAgentSettings['tone'])}
                  className="w-full px-3 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium focus:ring-2 focus:ring-[#6366F1]/20 outline-hidden"
                >
                  <option value="WARM_ENCOURAGING">{isEn ? 'Warm & Encouraging (Yoga/Pilates recommended)' : 'Ấm áp & Truyền cảm hứng (Khuyên dùng cho Yoga/Pilates)'}</option>
                  <option value="PROFESSIONAL">{isEn ? 'Professional & Concise' : 'Chuyên nghiệp & Chuẩn mực'}</option>
                  <option value="YOUTHFUL">{isEn ? 'Youthful & Dynamic (Dance/Fitness)' : 'Năng động & Trẻ trung (Dance/Fitness)'}</option>
                </select>
              </div>
            </div>

            {operatingHours === 'OUTSIDE_HOURS' && (
              <div className="space-y-3 rounded-xl border border-[var(--border-default)] p-4 text-xs">
                <p className="font-semibold text-[var(--text-secondary)]">
                  {isEn ? 'Studio business hours' : 'Giờ làm việc thực tế của studio'}
                </p>
                <div className="flex flex-wrap gap-3">
                  <label className="flex items-center gap-2">
                    <span>{isEn ? 'Opens' : 'Mở cửa'}</span>
                    <input type="time" value={businessStart} onChange={(event) => setBusinessStart(event.target.value)} className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-[var(--text-primary)]" />
                  </label>
                  <label className="flex items-center gap-2">
                    <span>{isEn ? 'Closes' : 'Đóng cửa'}</span>
                    <input type="time" value={businessEnd} onChange={(event) => setBusinessEnd(event.target.value)} className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-[var(--text-primary)]" />
                  </label>
                </div>
                <div className="flex flex-wrap gap-2" role="group" aria-label={isEn ? 'Business days' : 'Ngày làm việc'}>
                  {(isEn ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']).map((label, day) => (
                    <label key={day} className="flex items-center gap-1 rounded-lg border border-[var(--border-default)] px-2 py-1">
                      <input type="checkbox" checked={businessDays.includes(day)} onChange={(event) => setBusinessDays((days) => event.target.checked ? [...days, day].sort() : days.filter((value) => value !== day))} />
                      {label}
                    </label>
                  ))}
                </div>
                <p className="text-[var(--text-muted)]">
                  {isEn ? 'Automatic replies outside business hours require a saved schedule and a configured AI provider.' : 'Trả lời tự động ngoài giờ chỉ hoạt động khi đã lưu giờ làm việc và cấu hình dịch vụ AI.'}
                </p>
              </div>
            )}

            <div className="text-xs space-y-1.5 pt-1">
              <label className="font-semibold block text-[var(--text-secondary)]">
                {isEn ? 'Custom Studio Instructions (System Prompt Additions)' : 'Hướng dẫn riêng cho AI (Ghi chú nội bộ studio)'}
              </label>
              <textarea
                rows={2}
                value={customPromptInstructions}
                onChange={(e) => setCustomPromptInstructions(e.target.value)}
                placeholder={isEn ? 'e.g. Always remind students to bring water bottle. Studio is closed on Tet holidays.' : 'Ví dụ: Luôn nhắc học viên mang theo bình nước. Studio có giáo viên dạy bằng tiếng Anh...'}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:ring-2 focus:ring-[#6366F1]/20 outline-hidden resize-none leading-relaxed"
              />
            </div>
          </div>

          {/* Card 2: Knowledge Base (FAQs) */}
          <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope flex items-center gap-2">
                  <Question size={18} className="text-cyan-600" weight="bold" />
                  <span>{isEn ? 'Knowledge Base (Studio FAQs)' : 'Cơ sở Tri thức & Câu hỏi Thường gặp (FAQs)'}</span>
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {isEn
                    ? 'AI prioritizes these verified studio answers when responding to incoming inquiries.'
                    : 'AI sẽ ưu tiên dùng câu trả lời chuẩn xác dưới đây khi học viên đặt câu hỏi tương ứng.'}
                </p>
              </div>

              <Button
                type="button"
                onClick={handleOpenAddFaq}
                size="sm"
                className="bg-[#6366F1] hover:bg-[#4F46E5] text-white text-xs font-bold rounded-xl gap-1.5 cursor-pointer"
              >
                <Plus size={14} weight="bold" />
                <span>{isEn ? 'Add FAQ' : 'Thêm FAQ'}</span>
              </Button>
            </div>

            <div className="divide-y divide-[var(--border-default)] border border-[var(--border-default)] rounded-xl overflow-hidden bg-[var(--bg-surface-muted)]">
              {faqs.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                  {isEn ? 'No custom FAQs added yet. Click Add FAQ above.' : 'Chưa có câu hỏi thường gặp nào. Bấm Thêm FAQ để bổ sung.'}
                </div>
              ) : (
                faqs.map((faq) => (
                  <div key={faq.id} className="p-4 bg-[var(--bg-surface)] flex items-start justify-between gap-3 hover:bg-[var(--bg-surface-muted)] transition-colors">
                    <div className="space-y-1 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--state-info-bg)] text-[var(--state-info-text)] border border-[var(--state-info-border)]">
                          {faqCategoryLabels[faq.category] ?? faq.category}
                        </span>
                        {!faq.enabled && (
                          <span className="text-[10px] font-semibold text-[var(--state-danger-text)] bg-[var(--state-danger-bg)] px-2 py-0.5 rounded-full border border-[var(--state-danger-border)]">
                            {isEn ? 'Inactive' : 'Đang tạm tắt'}
                          </span>
                        )}
                        <h4 className="text-xs font-bold text-[var(--text-primary)]">
                          {faq.question}
                        </h4>
                      </div>
                      <p className="text-xs text-[var(--text-muted)] leading-relaxed pl-1">
                        {faq.answer}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 pt-0.5">
                      <button
                        type="button"
                        onClick={() => handleToggleFaq(faq.id)}
                        className={`text-xs px-2 py-1 rounded-lg border font-semibold transition-colors cursor-pointer ${
                          faq.enabled
                            ? 'border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                            : 'border-[var(--state-success-border)] text-[var(--state-success-text)] bg-[var(--state-success-bg)]'
                        }`}
                        title={
                          faq.enabled
                            ? (isEn ? 'Mute this FAQ' : 'Tạm tắt FAQ này')
                            : (isEn ? 'Enable this FAQ' : 'Kích hoạt lại FAQ')
                        }
                      >
                        {faq.enabled ? (isEn ? 'Mute' : 'Tắt') : (isEn ? 'Enable' : 'Bật')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEditFaq(faq)}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                        title={isEn ? 'Edit FAQ' : 'Sửa FAQ'}
                        aria-label={isEn ? 'Edit FAQ' : 'Sửa FAQ'}
                      >
                        <PencilSimple size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteFaq(faq.id)}
                        className="p-1.5 rounded-lg text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] cursor-pointer"
                        title={isEn ? 'Delete FAQ' : 'Xóa FAQ'}
                        aria-label={isEn ? 'Delete FAQ' : 'Xóa FAQ'}
                      >
                        <Trash size={15} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Card 3: Human Escalation & Safeguards */}
          <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs space-y-4">
            <div>
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope flex items-center gap-2">
                <ShieldCheck size={18} className="text-emerald-600" weight="bold" />
                <span>{isEn ? 'Human Escalation & Safety Rules' : 'Quy tắc Chuyển tiếp Nhân viên & An toàn'}</span>
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                {isEn
                  ? 'Automatically escalate conversations to human studio staff when issues require personal attention.'
                  : 'Tự động báo cờ chuyển tiếp cho nhân viên khi phát hiện khiếu nại hoặc vấn đề nhạy cảm.'}
              </p>
            </div>

            <div className="space-y-3 text-xs pt-1">
              <label className="flex items-center gap-3 p-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={escalateOnRefund}
                  onChange={(e) => setEscalateOnRefund(e.target.checked)}
                  className="rounded text-[#6366F1] focus:ring-[#6366F1]"
                />
                <div>
                  <span className="font-bold text-[var(--text-primary)] block">
                    {isEn ? 'Escalate on Refund & Cancellation Complaints' : 'Tự động chuyển tiếp khi khách khiếu nại / yêu cầu hoàn tiền'}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {isEn
                      ? 'AI will not attempt to refund and will immediately alert staff.'
                      : 'AI sẽ không tự ý hoàn tiền mà gửi tin nhắn tiếp nhận và chuyển tiếp quản lý studio xử lý.'}
                  </span>
                </div>
              </label>

              <label className="flex items-center gap-3 p-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={escalateLowConfidence}
                  onChange={(e) => setEscalateLowConfidence(e.target.checked)}
                  className="rounded text-[#6366F1] focus:ring-[#6366F1]"
                />
                <div>
                  <span className="font-bold text-[var(--text-primary)] block">
                    {isEn ? 'Escalate when AI confidence score is below threshold' : 'Chuyển tiếp khi độ tin cậy của câu trả lời dưới ngưỡng an toàn'}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {isEn
                      ? `Threshold: ${(confidenceThreshold * 100).toFixed(0)}%. Avoids hallucinating studio details.`
                      : `Ngưỡng tin cậy: ${(confidenceThreshold * 100).toFixed(0)}%. Tránh việc AI tự suy đoán thông tin khi không chắc chắn.`}
                  </span>
                </div>
              </label>

              <div className="space-y-1.5 pt-1">
                <label className="font-semibold block text-[var(--text-secondary)]">
                  {isEn ? 'Human Handoff Message' : 'Tin nhắn thông báo chuyển tiếp gửi cho khách hàng'}
                </label>
                <textarea
                  rows={2}
                  value={handoffMessage}
                  onChange={(e) => setHandoffMessage(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Your request has been forwarded to our studio team...'
                      : 'Dạ yêu cầu của mình đã được chuyển tiếp...'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:ring-2 focus:ring-[#6366F1]/20 outline-hidden resize-none leading-relaxed"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right Column (1 Col): Interactive Simulator & Save Actions */}
        <div className="space-y-6">
          {/* Save Action Card */}
          <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              {isEn ? 'Save Changes' : 'Lưu cài đặt'}
            </h4>
            <p className="text-xs text-[var(--text-muted)]">
              {isEn
                ? 'Apply these rules to Studio Inbox auto-responses immediately.'
                : 'Áp dụng các cấu hình trên ngay lập tức cho các tin nhắn học viên mới gửi đến.'}
            </p>
            <Button
              type="button"
              onClick={handleSaveAll}
              disabled={saveMutation.isPending}
              className="w-full bg-[#6366F1] hover:bg-[#4F46E5] text-white font-bold py-2.5 rounded-xl gap-2 cursor-pointer disabled:opacity-50 shadow-sm"
            >
              {saveMutation.isPending ? (
                <>
                  <SpinnerGap size={16} className="animate-spin" />
                  <span>{isEn ? 'Saving...' : 'Đang lưu...'}</span>
                </>
              ) : (
                <>
                  <FloppyDisk size={16} weight="bold" />
                  <span>{isEn ? 'Save AI Configuration' : 'Lưu Cấu hình AI'}</span>
                </>
              )}
            </Button>
          </div>

          {/* Interactive Test Sandbox */}
          <div className="p-5 rounded-2xl bg-slate-900 text-white shadow-lg space-y-4 border border-slate-800">
            <div>
              <div className="flex items-center gap-2">
                <Robot size={18} className="text-cyan-400" weight="fill" />
                <h3 className="font-bold text-sm font-manrope">
                  {isEn ? 'Test AI Sandbox' : 'Thử nghiệm Trực tiếp (Sandbox)'}
                </h3>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                {isEn
                  ? 'Simulate student inquiries to review how AI replies with your current FAQs and schedule.'
                  : 'Gõ câu hỏi giả lập để kiểm tra AI trả lời ra sao trước khi kích hoạt cho học viên thật.'}
              </p>
            </div>

            {/* Quick Chips */}
            <div className="flex flex-wrap gap-1.5">
              {quickPrompts.map((chip, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={!agentData?.data.providerConfigured}
                  onClick={() => {
                    setTestQuery(chip.text)
                    handleRunTest(chip.text)
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-medium border border-slate-700 transition-colors cursor-pointer"
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {/* Input Box */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={testQuery}
                onChange={(e) => setTestQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleRunTest()}
                placeholder={isEn ? 'Type a question...' : 'Nhập câu hỏi thử nghiệm...'}
                className="flex-1 px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs outline-hidden focus:border-cyan-400"
              />
              <button
                type="button"
                disabled={testLoading || !testQuery.trim() || !agentData?.data.providerConfigured}
                onClick={() => handleRunTest()}
                className="p-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-900 font-bold disabled:opacity-50 cursor-pointer transition-colors"
                title={isEn ? 'Run simulation' : 'Gửi thử nghiệm'}
                aria-label={isEn ? 'Run simulation' : 'Gửi thử nghiệm'}
              >
                {testLoading ? <SpinnerGap size={16} className="animate-spin" /> : <PaperPlaneTilt size={16} weight="fill" />}
              </button>
            </div>

            {/* Result Preview */}
            {testResult && (
              <div className="p-3.5 rounded-xl bg-slate-800/90 border border-slate-700 space-y-2 text-xs animate-in fade-in">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-cyan-400 flex items-center gap-1">
                    <span>{isEn ? 'Intent:' : 'Ý định:'}</span>
                    <span className="font-mono uppercase text-white px-1.5 py-0.5 rounded-sm bg-slate-700 text-[10px]">{testResult.intent}</span>
                  </span>
                  <span className={`font-bold px-1.5 py-0.5 rounded-sm text-[10px] ${
                    testResult.needsHuman ? 'bg-amber-900/60 text-amber-300 border border-amber-700' : 'bg-emerald-900/60 text-emerald-300 border border-emerald-700'
                  }`}>
                    {testResult.needsHuman
                      ? (isEn ? '⚠️ Escalate to staff' : '⚠️ Chuyển tiếp nhân viên')
                      : (isEn ? '✓ Auto-reply' : '✓ Tự động phản hồi')}
                  </span>
                </div>

                <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800 text-slate-200 text-xs leading-relaxed whitespace-pre-wrap">
                  {testResult.suggestedReply}
                </div>

                {testResult.matchedFaq && (
                  <div className="text-[10px] text-slate-400 italic">
                    {isEn ? 'Matched FAQ:' : 'Khớp FAQ:'} &ldquo;{testResult.matchedFaq}&rdquo;
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* FAQ Edit / Create Modal */}
      {showFaqModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => e.target === e.currentTarget && setShowFaqModal(false)}
        >
          <div className="bg-[var(--bg-surface)] rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-[var(--border-default)] space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-default)]">
              <h3 className="font-bold text-base text-[var(--text-primary)] font-manrope">
                {editingFaq ? (isEn ? 'Edit FAQ Entry' : 'Chỉnh sửa Câu hỏi FAQ') : (isEn ? 'Add New FAQ Entry' : 'Thêm Câu hỏi FAQ mới')}
              </h3>
              <button
                type="button"
                onClick={() => setShowFaqModal(false)}
                aria-label={isEn ? 'Close' : 'Đóng'}
                className="text-[var(--text-muted)] hover:text-[var(--text-secondary)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveFaqModal} className="space-y-4 text-xs">
              <div>
                <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                  {isEn ? 'Category' : 'Danh mục câu hỏi'}
                </label>
                <select
                  value={faqCategory}
                  onChange={(e) => setFaqCategory(e.target.value as StudioAiAgentFaqItem['category'])}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                >
                  <option value="GENERAL">{isEn ? 'General' : 'Chung / Hướng dẫn'}</option>
                  <option value="SCHEDULE">{isEn ? 'Schedule & Attendance' : 'Lịch học & Điểm danh'}</option>
                  <option value="PRICING">{isEn ? 'Pricing & Packages' : 'Học phí & Gói thẻ'}</option>
                  <option value="POLICIES">{isEn ? 'Policies & Freezing' : 'Chính sách & Bảo lưu'}</option>
                  <option value="FACILITIES">{isEn ? 'Facilities & Amenities' : 'Cơ sở vật chất & Tiện ích'}</option>
                </select>
              </div>

              <div>
                <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                  {isEn ? 'Question / Inquiry *' : 'Câu hỏi của học viên *'}
                </label>
                <input
                  type="text"
                  required
                  value={faqQuestion}
                  onChange={(e) => setFaqQuestion(e.target.value)}
                  placeholder={isEn ? 'e.g. Does the studio have car parking?' : 'Ví dụ: Studio có chỗ gửi xe ô tô không?'}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                  {isEn ? 'Verified Answer *' : 'Câu trả lời chuẩn xác của studio *'}
                </label>
                <textarea
                  rows={4}
                  required
                  value={faqAnswer}
                  onChange={(e) => setFaqAnswer(e.target.value)}
                  placeholder={isEn ? 'Enter the detailed answer for AI to use...' : 'Nhập câu trả lời chi tiết để AI sử dụng...'}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] resize-none leading-relaxed"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outlined"
                  onClick={() => setShowFaqModal(false)}
                  className="text-xs font-semibold cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'Hủy'}
                </Button>
                <Button
                  type="submit"
                  className="bg-[#6366F1] hover:bg-[#4F46E5] text-white text-xs font-bold cursor-pointer"
                >
                  {isEn ? 'Save FAQ' : 'Lưu FAQ'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
