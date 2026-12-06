'use client'

import React, { useState, useEffect } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useMutation } from '@tanstack/react-query'
import {
  Star,
  SpinnerGap,
  ArrowSquareOut,
} from '@phosphor-icons/react'
import { PageHeader } from '@/components/ui/shared'

export function ReviewsClient() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [googlePlaceUrl, setGooglePlaceUrl] = useState('')
  const [minClassesForReview, setMinClassesForReview] = useState(3)
  const [reviewSaved, setReviewSaved] = useState(false)

  const { data: reviewsRes } = useQuery<{
    data: { googlePlaceUrl: string; minClassesForReview: number }
  }>({
    queryKey: ['marketing-reviews-collector'],
    queryFn: async () => {
      const res = await fetch('/api/marketing/reviews-collector')
      if (!res.ok) return null
      return res.json()
    },
  })

  useEffect(() => {
    if (reviewsRes?.data) {
      if (reviewsRes.data.googlePlaceUrl) setGooglePlaceUrl(reviewsRes.data.googlePlaceUrl)
      if (reviewsRes.data.minClassesForReview) setMinClassesForReview(reviewsRes.data.minClassesForReview)
    }
  }, [reviewsRes])

  const saveReviewsMutation = useMutation({
    mutationFn: async (payload: { googlePlaceUrl: string; minClassesForReview: number }) => {
      const res = await fetch('/api/marketing/reviews-collector', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed to save review collector')
      return json
    },
    onSuccess: () => {
      setReviewSaved(true)
      setTimeout(() => setReviewSaved(false), 3000)
    },
    onError: (err: Error) => alert(err.message),
  })

  return (
    <div className="space-y-6 font-inter max-w-full">
      <PageHeader
        title={isEn ? 'Reviews Collector' : 'Thu thập Đánh giá (Reviews Collector)'}
        subtitle={
          isEn
            ? 'Automatically trigger review requests to happy students after they reach attendance milestones'
            : 'Tự động gửi lời mời đánh giá 5 sao Google Maps đến học viên hài lòng sau khi hoàn thành các buổi tập'
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Settings Card */}
        <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs space-y-5">
          <div>
            <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope flex items-center gap-2">
              <Star size={18} weight="fill" className="text-amber-500" />
              <span>{isEn ? 'Automated Google Reviews Collector' : 'Cấu hình Thu thập Đánh giá Google Maps'}</span>
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              {isEn
                ? 'Send automated Zalo/SMS thank you notes with a direct link to your Google Business review page.'
                : 'Tự động gửi tin nhắn Zalo/SMS cảm ơn kèm đường link trực tiếp đến trang đánh giá Google Maps của studio.'}
            </p>
          </div>

          <div className="space-y-4 text-xs">
            <div>
              <label className="font-semibold block mb-1">
                {isEn ? 'Studio Google Review URL *' : 'Đường dẫn Google Review của Studio *'}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="url"
                  value={googlePlaceUrl}
                  onChange={(e) => setGooglePlaceUrl(e.target.value)}
                  placeholder="https://g.page/r/your-business/review"
                  className="flex-1 px-3.5 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[#6366F1]"
                />
                {googlePlaceUrl && (
                  <a
                    href={googlePlaceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 border border-[var(--border-strong)] rounded-xl hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition"
                  >
                    <ArrowSquareOut size={16} />
                  </a>
                )}
              </div>
            </div>

            <div>
              <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                {isEn
                  ? 'Trigger review prompt after student completes at least:'
                  : 'Kích hoạt gửi tin sau khi học viên tham gia ít nhất:'}
              </label>
              <div className="flex items-center gap-2.5">
                <input
                  type="number"
                  min="1"
                  max="50"
                  value={minClassesForReview}
                  onChange={(e) => setMinClassesForReview(Number(e.target.value))}
                  className="w-24 px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                />
                <span className="text-[var(--text-secondary)] font-medium">
                  {isEn ? 'completed classes at studio' : 'buổi học hoàn thành tại studio'}
                </span>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                disabled={saveReviewsMutation.isPending}
                onClick={() => saveReviewsMutation.mutate({ googlePlaceUrl, minClassesForReview })}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                {saveReviewsMutation.isPending && <SpinnerGap size={15} className="animate-spin" />}
                <span>
                  {saveReviewsMutation.isPending
                    ? (isEn ? 'Saving...' : 'Đang lưu...')
                    : reviewSaved
                    ? (isEn ? '✓ Review Collection Active' : '✓ Đã kích hoạt thu thập đánh giá')
                    : (isEn ? 'Save & Activate Review Rule' : 'Lưu & Bật quy tắc đánh giá')}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Message Preview Card */}
        <div className="p-6 rounded-2xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider">
              {isEn ? 'Automated Message Preview' : 'Xem trước nội dung tin gửi học viên'}
            </h4>
            <span className="text-[11px] text-[var(--state-warning-text)] bg-[var(--state-warning-bg)] px-2 py-0.5 rounded-md border border-[var(--state-warning-border)] font-semibold">
              Zalo ZNS / SMS
            </span>
          </div>

          <div className="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-sm space-y-3 text-xs">
            <div className="flex items-center gap-2 text-[var(--text-muted)] pb-2 border-b border-[var(--border-subtle)]">
              <div className="w-6 h-6 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] font-bold flex items-center justify-center text-[10px]">
                ST
              </div>
              <span className="font-semibold text-[var(--text-primary)]">
                {isEn ? 'Studio Notification' : 'Thông báo Studio'}
              </span>
              <span className="ml-auto text-[11px] text-[var(--text-muted)]">Vừa xong</span>
            </div>

            <p className="text-[var(--text-secondary)] leading-relaxed">
              {isEn ? (
                <>
                  Hi [Student Name]! 🎉 Congratulations on completing your <strong>{minClassesForReview}th class</strong> with us! How has your experience been so far? If you enjoyed your sessions, we would love it if you could share a quick 5-star review on Google!
                </>
              ) : (
                <>
                  Chào [Tên học viên]! 🎉 Chúc mừng bạn đã hoàn thành <strong>buổi tập thứ {minClassesForReview}</strong> tại studio! Nếu bạn thấy hài lòng với lớp học và huấn luyện viên, hãy dành 1 phút để lại đánh giá 5 sao ủng hộ studio nhé!
                </>
              )}
            </p>

            <div className="p-2.5 rounded-lg bg-[var(--brand-surface)] border border-[var(--brand-primary)]/30 text-[var(--brand-text)] flex items-center justify-between">
              <span className="font-semibold text-[11.5px] truncate">
                {googlePlaceUrl || 'https://g.page/r/your-studio/review'}
              </span>
              <span className="text-[11px] underline font-bold shrink-0 ml-2">
                {isEn ? 'Review Now →' : 'Đánh giá ngay →'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
