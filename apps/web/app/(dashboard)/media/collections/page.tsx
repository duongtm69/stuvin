'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  GraduationCap,
  Plus,
  VideoCamera,
  CheckCircle,
  Archive,
  ArrowSquareOut,
  X,
  ListPlus,
} from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'

interface MediaCollectionItem {
  id: string
  title: string
  description?: string
  slug: string
  status: string
  version: number
  _count?: { items: number }
  createdAt: string
}

interface MediaAssetOption {
  id: string
  title: string
  mediaType: string
  durationSeconds?: number
}

export default function MediaCollectionsPage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [collections, setCollections] = useState<MediaCollectionItem[]>([])
  const [loading, setLoading] = useState(true)

  // Create Modal
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [slug, setSlug] = useState('')
  const [creating, setCreating] = useState(false)

  // Manage Lessons Modal
  const [managingCollection, setManagingCollection] = useState<MediaCollectionItem | null>(null)
  const [availableAssets, setAvailableAssets] = useState<MediaAssetOption[]>([])
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([])
  const [savingLessons, setSavingLessons] = useState(false)

  const loadCollections = () => {
    fetch('/api/media/collections')
      .then((res) => res.json())
      .then((json) => {
        if (json.data) setCollections(json.data)
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadCollections()
  }, [])

  // Load studio video assets when managing lessons
  useEffect(() => {
    if (!managingCollection) return
    fetch('/api/media/assets')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.data) setAvailableAssets(json.data)
      })
      .catch(() => {})

    // Load current items in this collection
    fetch(`/api/media/collections/${managingCollection.id}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.data?.items) {
          const assetIds = (json.data.items as Array<{ assetId?: string; asset?: { id: string } }>)
            .map((item) => item.assetId ?? item.asset?.id)
            .filter((id): id is string => Boolean(id))
          setSelectedAssetIds(assetIds)
        }
      })
      .catch(() => {})
  }, [managingCollection])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return

    setCreating(true)
    const generatedSlug =
      slug.trim() ||
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '')

    try {
      const res = await fetch('/api/media/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || undefined,
          slug: generatedSlug,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed to create course')
      setShowCreateModal(false)
      setTitle('')
      setDescription('')
      setSlug('')
      loadCollections()
    } catch (err: unknown) {
      alert((err as Error).message)
    } finally {
      setCreating(false)
    }
  }

  const handlePublish = async (col: MediaCollectionItem) => {
    try {
      const res = await fetch(`/api/media/collections/${col.id}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: col.version }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed to publish collection')
      loadCollections()
    } catch (err: unknown) {
      alert((err as Error).message)
    }
  }

  const handleArchive = async (col: MediaCollectionItem) => {
    if (!confirm(isEn ? 'Archive this course collection?' : 'Lưu trữ khóa học này?')) return
    try {
      const res = await fetch(`/api/media/collections/${col.id}/archive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: col.version }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed to archive collection')
      loadCollections()
    } catch (err: unknown) {
      alert((err as Error).message)
    }
  }

  const handleSaveLessons = async () => {
    if (!managingCollection) return
    setSavingLessons(true)
    try {
      const itemsPayload = selectedAssetIds.map((assetId, index) => ({
        assetId,
        sortOrder: index + 1,
      }))

      const res = await fetch(`/api/media/collections/${managingCollection.id}/items`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedVersion: managingCollection.version,
          items: itemsPayload,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed to save course lessons')
      setManagingCollection(null)
      loadCollections()
    } catch (err: unknown) {
      alert((err as Error).message)
    } finally {
      setSavingLessons(false)
    }
  }

  return (
    <div className="space-y-6 font-inter max-w-6xl mx-auto pb-16" data-testid="media-collections-page">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold text-[var(--text-primary)] font-manrope tracking-tight">
            {isEn ? 'On-Demand Video Courses & LMS' : 'Khóa học Video On-Demand & LMS'}
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            {isEn
              ? 'Organize studio video library into structured curriculum modules, masterclasses, and member playlists.'
              : 'Thiết kế giáo trình bài giảng video, khóa học trực tuyến và phân quyền truy cập theo gói hội viên.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/media/library"
            className="px-3.5 py-2 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <VideoCamera size={15} />
            <span>{isEn ? 'Video Library' : 'Thư viện video gốc'}</span>
          </Link>

          <Button
            variant="primary"
            size="md"
            icon={<Plus size={16} weight="bold" />}
            onClick={() => setShowCreateModal(true)}
            className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white rounded-xl font-semibold shadow-xs"
          >
            {isEn ? 'New Course' : 'Tạo khóa học mới'}
          </Button>
        </div>
      </div>

      {/* Grid of Courses */}
      {loading ? (
        <div className="p-8 text-center text-xs text-[var(--text-muted)]">
          {isEn ? 'Loading courses...' : 'Đang tải danh sách khóa học...'}
        </div>
      ) : collections.length === 0 ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-10 text-center space-y-3 shadow-xs">
          <div className="w-12 h-12 rounded-2xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center mx-auto">
            <GraduationCap size={24} weight="bold" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {isEn ? 'No on-demand courses created yet' : 'Chưa có khóa học On-Demand nào'}
            </p>
            <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
              {isEn
                ? 'Create learning series from your video assets to allow students to learn remotely.'
                : 'Tập hợp các video hướng dẫn thành khóa học trực tuyến để học viên luyện tập mọi lúc mọi nơi.'}
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            icon={<Plus size={15} weight="bold" />}
            onClick={() => setShowCreateModal(true)}
            className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white rounded-xl font-semibold"
          >
            {isEn ? 'Create First Course' : 'Tạo khóa học đầu tiên'}
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5" data-testid="collections-grid">
          {collections.map((col) => (
            <div
              key={col.id}
              className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-5 shadow-xs flex flex-col justify-between space-y-4 hover:shadow-sm transition-all"
              data-testid={`collection-card-${col.id}`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      col.status === 'PUBLISHED'
                        ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)]'
                        : 'bg-[var(--state-warning-bg)] text-[var(--state-warning-text)]'
                    }`}
                  >
                    {col.status === 'PUBLISHED' ? 'Đã xuất bản' : 'Bản nháp'}
                  </span>
                  <Link
                    href={`/portal/on-demand/${col.id}`}
                    target="_blank"
                    className="text-[var(--text-muted)] hover:text-[var(--brand-text)] transition-colors"
                    title={isEn ? 'Preview on Portal' : 'Xem trên Portal học viên'}
                  >
                    <ArrowSquareOut size={16} />
                  </Link>
                </div>

                <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope line-clamp-1">{col.title}</h3>
                {col.description && (
                  <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">{col.description}</p>
                )}

                <div className="text-[11px] text-[var(--text-muted)] space-y-1 pt-1 border-t border-[var(--border-subtle)]">
                  <p className="font-mono text-[var(--text-muted)]">/{col.slug}</p>
                  <p className="font-semibold text-[var(--text-secondary)]">
                    {col._count?.items ?? 0} {isEn ? 'lessons' : 'bài học video'}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setManagingCollection(col)}
                  className="px-3 py-1.5 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] font-bold text-xs transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <ListPlus size={14} />
                  <span>{isEn ? 'Lessons' : 'Quản lý bài'}</span>
                </button>

                <div className="flex items-center gap-1.5">
                  {col.status !== 'PUBLISHED' ? (
                    <button
                      type="button"
                      onClick={() => handlePublish(col)}
                      className="px-3 py-1.5 rounded-xl bg-[var(--state-success-bg)] hover:opacity-90 text-[var(--state-success-text)] font-bold text-xs transition-opacity cursor-pointer flex items-center gap-1"
                    >
                      <CheckCircle size={14} weight="bold" />
                      <span>{isEn ? 'Publish' : 'Xuất bản'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleArchive(col)}
                      className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg cursor-pointer"
                      title={isEn ? 'Archive' : 'Lưu trữ'}
                    >
                      <Archive size={16} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Create Course Modal ── */}
      {showCreateModal && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 max-w-lg w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope flex items-center gap-2">
                <GraduationCap size={20} className="text-[var(--brand-text)]" />
                <span>{isEn ? 'New Course Collection' : 'Tạo khóa học / Bộ sưu tập mới'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg cursor-pointer"
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4 text-xs">
              <div>
                <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                  {isEn ? 'Course Title *' : 'Tên khóa học *'}
                </label>
                <input
                  type="text"
                  required
                  placeholder="VD: 21 Ngày Khởi Đầu Yoga Cho Người Mới"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-ring)]"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                  {isEn ? 'URL Slug (auto-generated if empty)' : 'Đường dẫn tĩnh (Slug)'}
                </label>
                <input
                  type="text"
                  placeholder="21-ngay-khoi-dau-yoga"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-ring)]"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                  {isEn ? 'Description' : 'Mô tả tóm tắt nội dung'}
                </label>
                <textarea
                  rows={3}
                  placeholder="Giáo trình hướng dẫn từng bước thở, căn chỉnh và làm quen với các tư thế..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-ring)] resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-default)]">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl border border-[var(--border-strong)] text-[var(--text-secondary)] font-semibold cursor-pointer hover:bg-[var(--bg-surface-hover)]"
                >
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {creating ? (isEn ? 'Creating...' : 'Đang tạo...') : isEn ? 'Create Course' : 'Tạo khóa học'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Manage Lessons Modal ── */}
      {managingCollection && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 max-w-2xl w-full shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                  {isEn ? 'Curate Lessons for:' : 'Cấu hình bài giảng cho:'} {managingCollection.title}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {isEn
                    ? 'Select video assets from your studio media library to include in this course.'
                    : 'Chọn các video từ Thư viện video gốc để đưa vào giáo trình khóa học.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManagingCollection(null)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg cursor-pointer"
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 space-y-2 pr-1">
              {availableAssets.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--text-muted)] space-y-2">
                  <p>{isEn ? 'No video assets uploaded yet.' : 'Chưa có video nào trong Thư viện video.'}</p>
                  <Link href="/media/library" className="text-[var(--brand-text)] font-bold hover:underline">
                    &rarr; {isEn ? 'Upload videos in Media Library' : 'Tải video lên trong Thư viện video'}
                  </Link>
                </div>
              ) : (
                availableAssets.map((asset) => {
                  const isChecked = selectedAssetIds.includes(asset.id)
                  const index = selectedAssetIds.indexOf(asset.id)

                  return (
                    <label
                      key={asset.id}
                      className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition-all ${
                        isChecked ? 'border-[var(--brand-primary)] bg-[var(--brand-surface)]' : 'border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)]'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedAssetIds([...selectedAssetIds, asset.id])
                            } else {
                              setSelectedAssetIds(selectedAssetIds.filter((id) => id !== asset.id))
                            }
                          }}
                          className="rounded text-[var(--brand-primary)] w-4 h-4"
                        />
                        <div>
                          <p className="text-xs font-semibold text-[var(--text-primary)]">{asset.title}</p>
                          <p className="text-[11px] text-[var(--text-muted)] uppercase">
                            {asset.mediaType} &bull; {asset.durationSeconds ? `${Math.floor(asset.durationSeconds / 60)} phút` : 'Video'}
                          </p>
                        </div>
                      </div>

                      {isChecked && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)]">
                          Bài số {index + 1}
                        </span>
                      )}
                    </label>
                  )
                })
              )}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-[var(--border-default)]">
              <span className="text-xs text-[var(--text-muted)]">
                {selectedAssetIds.length} {isEn ? 'lessons selected' : 'bài học đã chọn'}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setManagingCollection(null)}
                  className="px-4 py-2 rounded-xl border border-[var(--border-strong)] text-[var(--text-secondary)] font-semibold cursor-pointer hover:bg-[var(--bg-surface-hover)] text-xs"
                >
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="button"
                  disabled={savingLessons}
                  onClick={handleSaveLessons}
                  className="px-5 py-2 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white font-bold cursor-pointer disabled:opacity-50 text-xs"
                >
                  {savingLessons ? (isEn ? 'Saving...' : 'Đang lưu...') : isEn ? 'Save Lessons' : 'Lưu giáo trình'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
