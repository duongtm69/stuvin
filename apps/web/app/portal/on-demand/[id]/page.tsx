'use client'

import React, { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  ArrowLeft,
  Play,
  CheckCircle,
  Circle,
  Clock,
  Sparkle,
  GraduationCap,
  VideoCamera,
} from '@phosphor-icons/react'

interface CollectionDetail {
  id: string
  title: string
  description?: string
  items: Array<{
    id: string
    sortOrder: number
    asset: {
      id: string
      title: string
      mediaType: string
      durationSeconds?: number
    }
  }>
}

interface PlaybackData {
  playbackUrl: string
  token: string
  asset: {
    id: string
    title: string
    mediaType: string
  }
}

export default function PortalCollectionDetailPage() {
  const params = useParams()
  const collectionId = params?.id as string
  const locale = useLocale()
  const isVi = locale !== 'en'

  const [collection, setCollection] = useState<CollectionDetail | null>(null)
  const [activePlayback, setActivePlayback] = useState<PlaybackData | null>(null)
  const [activeAssetId, setActiveAssetId] = useState<string | null>(null)
  const [completedAssetIds, setCompletedAssetIds] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [playbackLoading, setPlaybackLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Fetch Collection Data
  useEffect(() => {
    if (!collectionId) return
    fetch(`/api/portal/media/collections/${collectionId}`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(
            isVi
              ? 'Khóa học không tồn tại hoặc không bao gồm trong gói hội viên của bạn.'
              : 'Course not found or not included in your membership plan.'
          )
        }
        return res.json()
      })
      .then((json) => {
        if (json.data) setCollection(json.data)
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }, [collectionId, isVi])

  // Fetch Progress Data
  useEffect(() => {
    if (!collectionId) return
    fetch(`/api/portal/media/progress?collectionId=${collectionId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.data?.completedAssetIds) {
          setCompletedAssetIds(json.data.completedAssetIds)
        }
      })
      .catch(() => {})
  }, [collectionId])

  const handlePlayAsset = async (assetId: string) => {
    setActiveAssetId(assetId)
    setPlaybackLoading(true)
    try {
      const res = await fetch(`/api/portal/media/assets/${assetId}/playback`)
      if (!res.ok) {
        throw new Error(
          isVi
            ? 'Bạn chưa có quyền phát video bài học này.'
            : 'You do not have permission to play this lesson video.'
        )
      }
      const json = await res.json()
      setActivePlayback(json.data)
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : (isVi ? 'Lỗi phát bài giảng video' : 'Error playing video lesson'))
    } finally {
      setPlaybackLoading(false)
    }
  }

  const handleToggleComplete = async (assetId: string) => {
    const isNowCompleted = !completedAssetIds.includes(assetId)
    const nextList = isNowCompleted
      ? [...completedAssetIds, assetId]
      : completedAssetIds.filter((id) => id !== assetId)
    setCompletedAssetIds(nextList)

    try {
      const response = await fetch('/api/portal/media/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collectionId,
          assetId,
          isCompleted: isNowCompleted,
        }),
      })
      if (!response.ok) throw new Error(isVi ? 'Không thể lưu tiến độ bài học' : 'Failed to save lesson progress')
    } catch {
      // Rollback on network failure
      setCompletedAssetIds(completedAssetIds)
    }
  }

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto py-12 px-4 text-center text-sm text-slate-500 font-inter">
        {isVi ? 'Đang tải bài giảng khóa học...' : 'Loading course lessons...'}
      </div>
    )
  }

  if (error || !collection) {
    return (
      <div className="max-w-4xl mx-auto py-12 px-4 font-inter" data-testid="portal-collection-error">
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-slate-500 space-y-2">
          <p className="font-semibold text-slate-800">
            {error || (isVi ? 'Không tìm thấy khóa học này.' : 'Course not found.')}
          </p>
          <Link href="/portal/on-demand" className="text-xs text-[#5B52D6] hover:underline inline-block font-bold">
            &larr; {isVi ? 'Quay lại danh sách khóa học' : 'Back to course library'}
          </Link>
        </div>
      </div>
    )
  }

  const totalItems = collection.items.length
  const completedCount = completedAssetIds.length
  const progressPercent = totalItems > 0 ? Math.round((completedCount / totalItems) * 100) : 0

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 space-y-6 font-inter" data-testid="portal-collection-detail-page">
      {/* Header */}
      <div>
        <Link
          href="/portal/on-demand"
          className="text-xs font-semibold text-[#5B52D6] hover:underline mb-2.5 inline-flex items-center gap-1.5"
        >
          <ArrowLeft size={14} weight="bold" />
          <span>{isVi ? 'Thư viện khóa học On-Demand' : 'On-Demand Course Library'}</span>
        </Link>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-1">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 font-manrope">
              {collection.title}
            </h1>
            {collection.description && (
              <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">{collection.description}</p>
            )}
          </div>

          <div className="shrink-0 flex items-center gap-2">
            <span className="text-xs font-bold px-3 py-1.5 rounded-full bg-indigo-50 text-[#5B52D6] border border-indigo-100 flex items-center gap-1.5">
              <GraduationCap size={15} weight="bold" />
              <span>{isVi ? `${totalItems} bài học` : `${totalItems} lessons`}</span>
            </span>
          </div>
        </div>
      </div>

      {/* Progress Bar Card */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-slate-800 flex items-center gap-1.5">
            <Sparkle size={15} weight="fill" className="text-amber-500" />
            <span>{isVi ? 'Tiến độ hoàn thành khóa học' : 'Course completion progress'}</span>
          </span>
          <span className="font-bold text-slate-900">
            {isVi
              ? `${completedCount}/${totalItems} bài (${progressPercent}%)`
              : `${completedCount}/${totalItems} lessons (${progressPercent}%)`}
          </span>
        </div>
        <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
          <div
            className="bg-emerald-500 h-full rounded-full transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* Video Player */}
      {activePlayback && (
        <div className="rounded-2xl bg-slate-950 text-white p-5 sm:p-6 space-y-4 shadow-xl overflow-hidden" data-testid="active-player">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-white font-manrope flex items-center gap-2 truncate">
              <VideoCamera size={18} className="text-[#6366F1]" />
              <span>
                {isVi ? 'Đang phát:' : 'Now playing:'} {activePlayback.asset.title}
              </span>
            </h2>

            {activeAssetId && (
              <button
                type="button"
                onClick={() => handleToggleComplete(activeAssetId)}
                className={`px-3 py-1.5 rounded-xl font-bold text-xs transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 ${
                  completedAssetIds.includes(activeAssetId)
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <CheckCircle size={15} weight="bold" />
                <span>
                  {completedAssetIds.includes(activeAssetId)
                    ? isVi ? 'Đã hoàn thành' : 'Completed'
                    : isVi ? 'Đánh dấu hoàn thành' : 'Mark as complete'}
                </span>
              </button>
            )}
          </div>

          <div className="aspect-video bg-black rounded-xl flex items-center justify-center border border-slate-800 overflow-hidden relative">
            {activePlayback.playbackUrl.startsWith('http') &&
            (activePlayback.playbackUrl.endsWith('.mp4') || activePlayback.playbackUrl.includes('video')) ? (
              <video
                controls
                autoPlay
                className="w-full h-full object-contain"
                src={activePlayback.playbackUrl}
              />
            ) : (
              <div className="p-6 text-center space-y-2">
                <p className="text-xs text-slate-400 font-mono break-all">
                  {isVi ? '[Luồng truyền phát video bảo mật STUVIN]' : '[STUVIN Secure Video Stream]'}
                </p>
                <p className="text-[11px] text-slate-500">{activePlayback.playbackUrl}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Lessons Syllabus List */}
      <div className="space-y-4">
        <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
          {isVi ? `Giáo trình & Danh sách bài học (${totalItems})` : `Syllabus & Lessons (${totalItems})`}
        </h2>

        <div className="space-y-2.5" data-testid="collection-items-list">
          {collection.items.map((item, index) => {
            const isCompleted = completedAssetIds.includes(item.asset.id)
            const isPlaying = activeAssetId === item.asset.id

            return (
              <div
                key={item.id}
                className={`p-4 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isPlaying
                    ? 'border-[#5B52D6] bg-indigo-50/40 shadow-xs'
                    : isCompleted
                    ? 'border-emerald-200 bg-emerald-50/20'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
                data-testid={`item-card-${item.asset.id}`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => handleToggleComplete(item.asset.id)}
                    className="cursor-pointer text-slate-400 hover:text-emerald-600 transition-colors shrink-0"
                    title={
                      isCompleted
                        ? isVi ? 'Hủy đánh dấu hoàn thành' : 'Mark as incomplete'
                        : isVi ? 'Đánh dấu đã hoàn thành' : 'Mark as complete'
                    }
                  >
                    {isCompleted ? (
                      <CheckCircle size={22} weight="fill" className="text-emerald-600" />
                    ) : (
                      <Circle size={22} />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs sm:text-sm font-semibold truncate ${
                        isCompleted ? 'text-slate-600 line-through' : 'text-slate-900'
                      }`}
                    >
                      {index + 1}. {item.asset.title}
                    </p>
                    <div className="flex items-center gap-3 text-[11px] text-slate-400 mt-0.5">
                      <span className="uppercase">{item.asset.mediaType}</span>
                      <span>•</span>
                      <span className="flex items-center gap-1">
                        <Clock size={12} />
                        <span>
                          {item.asset.durationSeconds
                            ? isVi
                              ? `${Math.floor(item.asset.durationSeconds / 60)} phút`
                              : `${Math.floor(item.asset.durationSeconds / 60)} min`
                            : isVi
                              ? 'Thời lượng đầy đủ'
                              : 'Full duration'}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 justify-end">
                  <button
                    type="button"
                    onClick={() => handlePlayAsset(item.asset.id)}
                    disabled={playbackLoading && isPlaying}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                      isPlaying
                        ? 'bg-[#5B52D6] text-white shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                    }`}
                    data-testid={`play-btn-${item.asset.id}`}
                  >
                    <Play size={13} weight="fill" />
                    <span>
                      {isPlaying
                        ? isVi ? 'Đang phát' : 'Playing'
                        : isVi ? 'Học bài' : 'Watch'}
                    </span>
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
