'use client'

import React, { useState, useEffect } from 'react'
import { useLocale } from 'next-intl'

interface MediaAssetItem {
  id: string
  title: string
  description?: string
  mediaType: string
  mimeType: string
  fileSizeBytes: string
  status: string
  durationSeconds?: number
  createdAt: string
  version: number
}

export default function MediaLibraryPage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [assets, setAssets] = useState<MediaAssetItem[]>([])
  const [loading, setLoading] = useState(true)
  const [filterType, setFilterType] = useState<string>('ALL')

  useEffect(() => {
    fetch('/api/media/assets')
      .then((res) => res.json())
      .then((json) => {
        if (json.data) setAssets(json.data)
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [])

  const filtered = filterType === 'ALL'
    ? assets
    : assets.filter((a) => a.mediaType === filterType)

  return (
    <div className="space-y-6 font-inter" data-testid="media-library-page">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {isEn ? 'Media Library' : 'Thư viện Media & Video'}
          </h1>
          <p className="text-sm text-muted-foreground">
            {isEn
              ? 'Manage studio video, audio, and image assets with on-demand streaming.'
              : 'Quản lý kho video, âm thanh và hình ảnh của studio phục vụ học trực tuyến.'}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setFilterType('ALL')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border ${
              filterType === 'ALL' ? 'bg-primary text-primary-foreground' : 'bg-background'
            }`}
          >
            {isEn ? 'All' : 'Tất cả'}
          </button>
          <button
            onClick={() => setFilterType('VIDEO')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border ${
              filterType === 'VIDEO' ? 'bg-primary text-primary-foreground' : 'bg-background'
            }`}
          >
            {isEn ? 'Videos' : 'Video'}
          </button>
          <button
            onClick={() => setFilterType('AUDIO')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border ${
              filterType === 'AUDIO' ? 'bg-primary text-primary-foreground' : 'bg-background'
            }`}
          >
            {isEn ? 'Audio' : 'Âm thanh'}
          </button>
          <button
            onClick={() => setFilterType('IMAGE')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border ${
              filterType === 'IMAGE' ? 'bg-primary text-primary-foreground' : 'bg-background'
            }`}
          >
            {isEn ? 'Images' : 'Hình ảnh'}
          </button>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">{isEn ? 'Loading media assets...' : 'Đang tải danh sách tệp tin...'}</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border bg-card p-8 text-center text-muted-foreground">
          {isEn
            ? 'No media assets found. Upload new video/audio files to get started.'
            : 'Chưa có tệp tin media nào. Tải lên video hoặc âm thanh để bắt đầu.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" data-testid="media-grid">
          {filtered.map((asset) => (
            <div key={asset.id} className="rounded-lg border bg-card p-4 overflow-hidden" data-testid={`media-card-${asset.id}`}>
              <div className="flex items-start justify-between gap-2 pb-2">
                <h3 className="text-base font-semibold truncate">{asset.title}</h3>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                    asset.status === 'READY'
                      ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)]'
                      : asset.status === 'PROCESSING'
                      ? 'bg-[var(--state-info-bg)] text-[var(--state-info-text)]'
                      : asset.status === 'UPLOADING'
                      ? 'bg-[var(--state-warning-bg)] text-[var(--state-warning-text)]'
                      : 'bg-[var(--state-danger-bg)] text-[var(--state-danger-text)]'
                  }`}
                >
                  {asset.status}
                </span>
              </div>
              <div className="text-xs text-muted-foreground space-y-1">
                <p>{isEn ? 'Type: ' : 'Loại: '}{asset.mediaType} ({asset.mimeType})</p>
                <p>{isEn ? 'Size: ' : 'Dung lượng: '}{(Number(asset.fileSizeBytes) / (1024 * 1024)).toFixed(2)} MB</p>
                {asset.durationSeconds && <p>{isEn ? 'Duration: ' : 'Thời lượng: '}{asset.durationSeconds}s</p>}
                <p>{isEn ? 'Created: ' : 'Ngày tải: '}{new Date(asset.createdAt).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
