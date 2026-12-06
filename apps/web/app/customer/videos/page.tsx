'use client'

import { useEffect, useMemo, useState } from 'react'
import { useLocale } from 'next-intl'
import { MagnifyingGlass, Play, X, VideoCamera } from '@phosphor-icons/react'

interface MediaAsset {
  id: string
  title: string
  description: string | null
  mediaType: string
  durationSeconds: number | null
}

interface MediaCollection {
  id: string
  title: string
  items: Array<{ id: string; asset: MediaAsset }>
}

interface VideoEntry extends MediaAsset {
  collectionId: string
  collectionTitle: string
}

export default function CustomerVideosPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [collections, setCollections] = useState<MediaCollection[]>([])
  const [search, setSearch] = useState('')
  const [selectedCollection, setSelectedCollection] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [activeVideo, setActiveVideo] = useState<VideoEntry | null>(null)
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null)
  const [playbackLoading, setPlaybackLoading] = useState(false)
  const [playbackError, setPlaybackError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    async function loadCollections() {
      try {
        const response = await fetch('/api/portal/media/collections', { signal: controller.signal })
        if (!response.ok) throw new Error(isVi ? 'Không thể tải thư viện video.' : 'Failed to load video library.')
        const result: { data?: MediaCollection[] } = await response.json()
        if (!Array.isArray(result.data)) throw new Error(isVi ? 'Dữ liệu thư viện không hợp lệ.' : 'Invalid library data.')
        setCollections(result.data)
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : (isVi ? 'Không thể tải thư viện video.' : 'Failed to load video library.'))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void loadCollections()
    return () => controller.abort()
  }, [isVi])

  const videos = useMemo(() => {
    const entries = collections.flatMap((collection) => collection.items
      .filter((item) => item.asset.mediaType === 'VIDEO')
      .map((item): VideoEntry => ({ ...item.asset, collectionId: collection.id, collectionTitle: collection.title })))
    return entries.filter((video) =>
      (selectedCollection === 'all' || video.collectionId === selectedCollection) &&
      (!search.trim() || `${video.title} ${video.description || ''} ${video.collectionTitle}`
        .toLowerCase().includes(search.trim().toLowerCase())))
  }, [collections, search, selectedCollection])

  async function openVideo(video: VideoEntry) {
    setActiveVideo(video)
    setPlaybackUrl(null)
    setPlaybackError(null)
    setPlaybackLoading(true)
    try {
      const response = await fetch(`/api/portal/media/assets/${encodeURIComponent(video.id)}/playback`)
      if (!response.ok) throw new Error(isVi ? 'Bạn không có quyền phát video này hoặc video chưa sẵn sàng.' : 'You do not have access to this video or it is not ready yet.')
      const result: { data?: { playbackUrl?: string } } = await response.json()
      if (!result.data?.playbackUrl) throw new Error(isVi ? 'Video chưa có đường dẫn phát hợp lệ.' : 'No valid playback URL is available for this video.')
      setPlaybackUrl(result.data.playbackUrl)
    } catch (err) {
      setPlaybackError(err instanceof Error ? err.message : (isVi ? 'Không thể phát video.' : 'Unable to play video.'))
    } finally {
      setPlaybackLoading(false)
    }
  }

  function closeVideo() {
    setActiveVideo(null)
    setPlaybackUrl(null)
    setPlaybackError(null)
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 pb-16 font-inter">
      <header>
        <h1 className="font-manrope text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">{isVi ? 'Video của tôi' : 'My videos'}</h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">{isVi ? 'Các video được xuất bản bởi studio của bạn' : 'Videos published by your studio'}</p>
      </header>

      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1">
          <MagnifyingGlass size={16} className="absolute left-3 top-3 text-[var(--text-muted)]" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={isVi ? 'Tìm video' : 'Search videos'}
            className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] py-2.5 pl-10 pr-4 text-sm text-[var(--text-primary)]"
          />
        </label>
        <select
          value={selectedCollection}
          onChange={(event) => setSelectedCollection(event.target.value)}
          aria-label={isVi ? 'Bộ sưu tập video' : 'Video collection'}
          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2 text-sm text-[var(--text-primary)]"
        >
          <option value="all">{isVi ? 'Tất cả bộ sưu tập' : 'All collections'}</option>
          {collections.map((collection) => <option key={collection.id} value={collection.id}>{collection.title}</option>)}
        </select>
      </div>

      {loading ? <p className="py-8 text-center text-sm text-[var(--text-muted)]">{isVi ? 'Đang tải video…' : 'Loading videos…'}</p> : error ? (
        <p role="alert" className="rounded-xl border border-red-200 p-5 text-sm text-red-700">{error}</p>
      ) : videos.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-10 text-center">
          <VideoCamera size={32} className="mx-auto text-[var(--brand-primary)]" />
          <h2 className="mt-3 font-semibold text-[var(--text-primary)]">{isVi ? 'Chưa có video nào' : 'No videos available'}</h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{isVi ? 'Studio của bạn chưa xuất bản video phù hợp.' : 'Your studio has not published a matching video.'}</p>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {videos.map((video) => (
            <button
              key={`${video.collectionId}:${video.id}`}
              type="button"
              onClick={() => void openVideo(video)}
              className="overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-left hover:border-[var(--brand-primary)]"
            >
              <div className="flex aspect-video items-center justify-center bg-[var(--bg-surface-muted)] text-[var(--brand-primary)]">
                <Play size={36} weight="fill" />
              </div>
              <div className="space-y-2 p-4">
                <span className="text-xs font-semibold text-[var(--brand-primary)]">{video.collectionTitle}</span>
                <h3 className="font-manrope text-sm font-bold text-[var(--text-primary)]">{video.title}</h3>
                {video.description && <p className="line-clamp-2 text-xs text-[var(--text-muted)]">{video.description}</p>}
                {video.durationSeconds != null && <p className="text-xs text-[var(--text-muted)]">{Math.ceil(video.durationSeconds / 60)} {isVi ? 'phút' : 'min'}</p>}
              </div>
            </button>
          ))}
        </div>
      )}

      {activeVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-3xl overflow-hidden rounded-2xl bg-[var(--bg-surface)]">
            <div className="flex items-center justify-between gap-4 border-b border-[var(--border-default)] p-4">
              <h2 className="font-semibold text-[var(--text-primary)]">{activeVideo.title}</h2>
              <button type="button" onClick={closeVideo} aria-label={isVi ? 'Đóng video' : 'Close video'} className="text-[var(--text-muted)]"><X size={20} /></button>
            </div>
            {playbackLoading ? <p className="p-8 text-center text-sm text-[var(--text-muted)]">{isVi ? 'Đang tải trình phát…' : 'Loading playback…'}</p> :
              playbackError ? <p role="alert" className="p-8 text-sm text-red-700">{playbackError}</p> :
              playbackUrl ? <video key={playbackUrl} src={playbackUrl} controls autoPlay playsInline className="aspect-video w-full bg-black" /> : null}
            {activeVideo.description && <p className="p-4 text-sm text-[var(--text-secondary)]">{activeVideo.description}</p>}
          </div>
        </div>
      )}
    </main>
  )
}
