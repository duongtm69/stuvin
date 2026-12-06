'use client'

import React, { useState, useEffect, useRef } from 'react'
import { useParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import {
  FileText,
  CheckCircle,
  ShieldCheck,
  SpinnerGap,
  Signature,
  ArrowClockwise,
} from '@phosphor-icons/react'

interface FormFieldItem {
  id: string
  label: string
  type: 'TEXT' | 'TEXTAREA' | 'SELECT' | 'CHECKBOX' | 'DATE' | 'NUMBER' | 'WAIVER'
  required: boolean
  placeholder?: string
  options?: string[]
  waiverText?: string
}

interface FormData {
  id: string
  title: string
  description: string | null
  fields: FormFieldItem[]
  isRequired: boolean
}

interface StudioData {
  id: string
  name: string
  slug: string
  logo: string | null
}

export default function PublicIntakeFormPage() {
  const params = useParams()
  const formId = params?.formId as string
  const locale = useLocale()
  const isVi = locale !== 'en'

  const [form, setForm] = useState<FormData | null>(null)
  const [studio, setStudio] = useState<StudioData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Student Fields
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [answers, setAnswers] = useState<Record<string, string | boolean>>({})
  const [submitting, setSubmitting] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)

  // Canvas Signature
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [isDrawing, setIsDrawing] = useState(false)
  const [hasSignature, setHasSignature] = useState(false)

  useEffect(() => {
    if (!formId) return
    fetch(`/api/public/forms/${formId}`)
      .then((res) => {
        if (!res.ok) {
          throw new Error(
            isVi
              ? 'Biểu mẫu không tồn tại hoặc đã ngừng tiếp nhận thông tin.'
              : 'This form does not exist or is no longer accepting submissions.'
          )
        }
        return res.json()
      })
      .then((data) => {
        setForm(data.data)
        setStudio(data.studio)
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }, [formId, isVi])

  // Canvas Drawing Handlers
  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    setIsDrawing(true)
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const rect = canvas.getBoundingClientRect()
    const point = 'touches' in e ? e.touches.item(0) : e
    if (!point) return
    const clientX = point.clientX
    const clientY = point.clientY
    ctx.beginPath()
    ctx.moveTo(clientX - rect.left, clientY - rect.top)
  }

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const rect = canvas.getBoundingClientRect()
    const point = 'touches' in e ? e.touches.item(0) : e
    if (!point) return
    const clientX = point.clientX
    const clientY = point.clientY
    ctx.lineWidth = 2
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#0F172A'
    ctx.lineTo(clientX - rect.left, clientY - rect.top)
    ctx.stroke()
    setHasSignature(true)
  }

  const stopDrawing = () => {
    setIsDrawing(false)
  }

  const handleClearSignature = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    setHasSignature(false)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!fullName.trim()) {
      alert(isVi ? 'Vui lòng nhập họ và tên của bạn.' : 'Please enter your full name.')
      return
    }

    let signatureUrl: string | undefined
    if (canvasRef.current && hasSignature) {
      signatureUrl = canvasRef.current.toDataURL('image/png')
    }

    setSubmitting(true)
    try {
      const res = await fetch(`/api/public/forms/${formId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: fullName.trim(),
          customerPhone: phone.trim() || undefined,
          customerEmail: email.trim() || undefined,
          responses: answers,
          signatureUrl,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || (isVi ? 'Gửi biểu mẫu thất bại' : 'Failed to submit form'))
      setIsSuccess(true)
    } catch (err: unknown) {
      alert((err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 font-inter">
        <div className="flex items-center gap-3 text-sm text-slate-500 font-medium">
          <SpinnerGap size={20} className="animate-spin text-[#5B52D6]" />
          <span>{isVi ? 'Đang tải biểu mẫu...' : 'Loading form...'}</span>
        </div>
      </div>
    )
  }

  if (error || !form) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 font-inter">
        <div className="p-8 max-w-md w-full bg-white rounded-2xl border border-slate-200 text-center shadow-xs space-y-3">
          <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <FileText size={24} />
          </div>
          <h2 className="text-base font-bold text-slate-900 font-manrope">
            {isVi ? 'Không thể tải biểu mẫu' : 'Unable to load form'}
          </h2>
          <p className="text-xs text-slate-500">
            {error ||
              (isVi
                ? 'Biểu mẫu không tồn tại hoặc đã ngừng nhận thông tin.'
                : 'This form does not exist or is no longer accepting responses.')}
          </p>
        </div>
      </div>
    )
  }

  if (isSuccess) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 font-inter">
        <div className="p-8 sm:p-10 max-w-md w-full bg-white rounded-2xl border border-slate-200 text-center shadow-lg space-y-4">
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
            <CheckCircle size={36} weight="fill" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900 font-manrope">
              {isVi ? 'Hoàn thành biểu mẫu tiếp nhận!' : 'Intake form submitted!'}
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              {isVi ? (
                <>
                  Cảm ơn <strong>{fullName}</strong>. Thông tin sức khỏe và cam kết an toàn của bạn đã được chuyển tới chuyên viên của {studio?.name || 'Studio'}.
                </>
              ) : (
                <>
                  Thank you, <strong>{fullName}</strong>. Your health details and safety waiver have been sent to {studio?.name || 'Studio'}.
                </>
              )}
            </p>
          </div>
          <div className="pt-4 border-t border-slate-100 text-[11px] text-slate-400">
            {isVi ? (
              <>Vận hành bởi <strong>STUVIN</strong></>
            ) : (
              <>Powered by <strong>STUVIN</strong> Management Suite</>
            )}
          </div>
        </div>
      </div>
    )
  }

  const hasWaiver = form.fields.some((f) => f.type === 'WAIVER')

  return (
    <div className="min-h-screen bg-slate-50 font-inter py-8 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto space-y-6">
        {/* Studio Branded Header */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 sm:p-8 shadow-xs text-center space-y-3">
          {studio?.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={studio.logo}
              alt={studio.name}
              className="w-16 h-16 rounded-2xl object-cover mx-auto shadow-xs border border-slate-100"
            />
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-indigo-50 text-[#5B52D6] font-extrabold flex items-center justify-center mx-auto text-xl font-manrope">
              {studio?.name?.charAt(0) || 'S'}
            </div>
          )}

          <div>
            <h3 className="text-xs font-bold text-[#5B52D6] uppercase tracking-wider">{studio?.name}</h3>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-manrope mt-1 tracking-tight">
              {form.title}
            </h1>
          </div>

          {form.description && (
            <p className="text-xs text-slate-500 max-w-lg mx-auto leading-relaxed">{form.description}</p>
          )}
        </div>

        {/* Form Container */}
        <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-6">
          {/* Section 1: Customer Info */}
          <div className="space-y-4">
            <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider pb-2 border-b border-slate-100">
              {isVi ? '1. Thông tin học viên' : '1. Student information'}
            </h2>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1 text-slate-700">
                  {isVi ? 'Họ và tên của bạn' : 'Your full name'} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder={isVi ? 'VD: Nguyễn Thị Thanh Vân' : 'e.g. Jane Nguyen'}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:border-[#5B52D6]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1 text-slate-700">
                    {isVi ? 'Số điện thoại' : 'Phone number'}
                  </label>
                  <input
                    type="tel"
                    placeholder="0901234567"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:border-[#5B52D6]"
                  />
                </div>

                <div>
                  <label className="font-semibold block mb-1 text-slate-700">Email</label>
                  <input
                    type="email"
                    placeholder="email@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:border-[#5B52D6]"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Dynamic Questions */}
          {form.fields.length > 0 && (
            <div className="space-y-4 pt-4">
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider pb-2 border-b border-slate-100">
                {isVi ? '2. Khảo sát thể trạng & Nhu cầu luyện tập' : '2. Health & training questionnaire'}
              </h2>

              <div className="space-y-4 text-xs">
                {form.fields.map((field) => {
                  if (field.type === 'WAIVER') return null // rendered in next section

                  return (
                    <div key={field.id} className="space-y-1.5">
                      <label className="font-semibold block text-slate-700">
                        {field.label} {field.required && <span className="text-rose-500">*</span>}
                      </label>

                      {field.type === 'TEXTAREA' ? (
                        <textarea
                          required={field.required}
                          rows={3}
                          placeholder={field.placeholder || (isVi ? 'Nhập câu trả lời của bạn...' : 'Enter your answer...')}
                          value={String(answers[field.id] ?? '')}
                          onChange={(e) => setAnswers({ ...answers, [field.id]: e.target.value })}
                          className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:border-[#5B52D6] resize-none"
                        />
                      ) : field.type === 'SELECT' ? (
                        <select
                          required={field.required}
                          value={String(answers[field.id] ?? '')}
                          onChange={(e) => setAnswers({ ...answers, [field.id]: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:border-[#5B52D6]"
                        >
                          <option value="">{isVi ? '-- Vui lòng chọn --' : '-- Please select --'}</option>
                          {field.options?.map((opt, i) => (
                            <option key={i} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : field.type === 'CHECKBOX' ? (
                        <label className="flex items-center gap-2 cursor-pointer pt-1">
                          <input
                            type="checkbox"
                            checked={Boolean(answers[field.id])}
                            onChange={(e) => setAnswers({ ...answers, [field.id]: e.target.checked })}
                            className="rounded text-[#5B52D6] w-4 h-4"
                          />
                          <span className="text-slate-800 font-medium">
                            {isVi ? 'Đồng ý xác nhận' : 'I confirm'}
                          </span>
                        </label>
                      ) : (
                        <input
                          type={field.type === 'NUMBER' ? 'number' : field.type === 'DATE' ? 'date' : 'text'}
                          required={field.required}
                          placeholder={field.placeholder || ''}
                          value={String(answers[field.id] ?? '')}
                          onChange={(e) => setAnswers({ ...answers, [field.id]: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:border-[#5B52D6]"
                        />
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Section 3: Waiver & Digital Signature */}
          {hasWaiver && (
            <div className="space-y-4 pt-4">
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider pb-2 border-b border-slate-100 flex items-center gap-1.5">
                <ShieldCheck size={16} className="text-emerald-600" />
                <span>{isVi ? '3. Cam kết miễn trừ trách nhiệm & Chữ ký số' : '3. Liability waiver & digital signature'}</span>
              </h2>

              {form.fields
                .filter((f) => f.type === 'WAIVER')
                .map((w) => (
                  <div key={w.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                    <p className="text-slate-700 leading-relaxed font-medium">
                      {w.waiverText ||
                        (isVi
                          ? 'Tôi xác nhận tình trạng sức khỏe cá nhân phù hợp và miễn trừ trách nhiệm cho studio.'
                          : 'I confirm that my personal health condition is suitable for training and release the studio from liability.')}
                    </p>
                    <label className="flex items-center gap-2.5 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        required={w.required}
                        checked={Boolean(answers[w.id])}
                        onChange={(e) => setAnswers({ ...answers, [w.id]: e.target.checked })}
                        className="rounded text-emerald-600 w-4 h-4"
                      />
                      <span className="font-bold text-slate-900">
                        {isVi
                          ? 'Tôi đã đọc kỹ, hiểu rõ và đồng ý với cam kết trên'
                          : 'I have read, understood, and agree to the waiver above'}
                      </span>
                    </label>
                  </div>
                ))}

              {/* Digital Signature Pad */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between">
                  <label className="font-semibold block text-slate-700 text-xs flex items-center gap-1.5">
                    <Signature size={15} className="text-[#5B52D6]" />
                    <span>{isVi ? 'Ký tên điện tử trực tiếp trên màn hình:' : 'Sign electronically on screen:'}</span>
                  </label>
                  {hasSignature && (
                    <button
                      type="button"
                      onClick={handleClearSignature}
                      className="text-[11px] text-rose-600 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowClockwise size={12} />
                      <span>{isVi ? 'Ký lại' : 'Clear'}</span>
                    </button>
                  )}
                </div>

                <div className="border border-slate-300 rounded-xl overflow-hidden bg-white shadow-2xs">
                  <canvas
                    ref={canvasRef}
                    width={560}
                    height={140}
                    className="w-full touch-none cursor-crosshair"
                    onMouseDown={startDrawing}
                    onMouseMove={draw}
                    onMouseUp={stopDrawing}
                    onMouseLeave={stopDrawing}
                    onTouchStart={startDrawing}
                    onTouchMove={draw}
                    onTouchEnd={stopDrawing}
                  />
                </div>
                <p className="text-[11px] text-slate-400">
                  {isVi
                    ? 'Dùng ngón tay (trên điện thoại) hoặc chuột để ký tên vào khung trên.'
                    : 'Use your finger (on mobile) or mouse to sign in the box above.'}
                </p>
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
            <span className="text-[11px] text-slate-400">
              {isVi ? 'Vận hành bởi' : 'Powered by'} <strong>STUVIN</strong>
            </span>
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-3 rounded-xl bg-[#5B52D6] hover:bg-[#4d44c7] text-white font-bold text-xs transition-colors cursor-pointer shadow-sm disabled:opacity-50 flex items-center gap-2"
            >
              {submitting && <SpinnerGap size={15} className="animate-spin" />}
              <span>
                {submitting
                  ? isVi ? 'Đang gửi...' : 'Submitting...'
                  : isVi ? 'Gửi biểu mẫu tiếp nhận' : 'Submit intake form'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
