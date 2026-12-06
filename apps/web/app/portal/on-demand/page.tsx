'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'

interface PortalCollectionItem {
  id: string
  title: string
  description?: string
  slug: string
  items: Array<{
    id: string
    asset: {
      id: string
      title: string
      mediaType: string
      durationSeconds?: number
    }
  }>
}

export default function PortalOnDemandPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [collections, setCollections] = useState<PortalCollectionItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch('/api/portal/media/collections')
      .then((res) => res.json())
      .then((json) => {
        if (json.data) setCollections(json.data)
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [])

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 space-y-6" data-testid="portal-on-demand-page">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">
          {isVi ? 'Thư viện On-Demand' : 'On-Demand Library'}
        </h1>
        <p className="text-muted-foreground mt-1">
          {isVi
            ? 'Các lớp chuyên sâu, video hướng dẫn và bản ghi âm độc quyền đi kèm gói hội viên của bạn.'
            : 'Exclusive masterclasses, video tutorials, and audio recordings included with your membership.'}
        </p>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">
          {isVi ? 'Đang tải thư viện video...' : 'Loading video library...'}
        </p>
      ) : collections.length === 0 ? (
        <div className="rounded-lg border bg-card p-12 text-center text-muted-foreground">
          {isVi
            ? 'Hiện chưa có video On-Demand nào cho hạng hội viên hiện tại của bạn.'
            : 'No on-demand videos available for your current tier.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6" data-testid="portal-collections-grid">
          {collections.map((col) => (
            <Link key={col.id} href={`/portal/on-demand/${col.id}`}>
              <div className="rounded-lg border bg-card p-6 hover:border-primary transition-colors cursor-pointer h-full space-y-2" data-testid={`portal-collection-${col.id}`}>
                <h2 className="text-lg font-semibold">{col.title}</h2>
                {col.description && (
                  <p className="text-sm text-muted-foreground line-clamp-2">{col.description}</p>
                )}
                <p className="text-xs text-muted-foreground pt-2">
                  {isVi
                    ? `${col.items?.length ?? 0} nội dung đi kèm`
                    : `${col.items?.length ?? 0} media items included`}
                </p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
