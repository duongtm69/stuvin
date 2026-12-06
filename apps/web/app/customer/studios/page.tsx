'use client'

import React, { useState } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import {
  Buildings,
  MapPin,
  ArrowRight,
  SpinnerGap,
  CheckCircle,
  MagnifyingGlass,
  PlusCircle,
  Sparkle,
} from '@phosphor-icons/react'

interface CustomerStudioItem {
  id: string
  name: string
  slug: string
  timezone: string
  currency: string
  logo?: string | null
}

interface DiscoverStudioItem {
  id: string
  name: string
  slug: string
  logo: string | null
  currency: string
  timezone: string
  country: string
  isJoined: boolean
  distanceKm: number | null
  locations: Array<{
    id: string
    name: string
    address: string | null
    city: string | null
    distanceKm: number | null
  }>
}

export default function CustomerStudiosPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState<'my-studios' | 'discover'>('my-studios')
  const [searchQuery, setSearchQuery] = useState('')
  const [joiningId, setJoiningId] = useState<string | null>(null)

  // 1. My Studios Query
  const { data: myData, isLoading: isLoadingMy } = useQuery<{ studios: CustomerStudioItem[] }>({
    queryKey: ['customer-studios'],
    queryFn: async () => {
      const res = await fetch('/api/customer/studios')
      return res.json()
    },
  })

  // 2. Discover Studios Query
  const { data: discoverData, isLoading: isLoadingDiscover } = useQuery<{
    studios: DiscoverStudioItem[]
  }>({
    queryKey: ['customer-discover-studios', searchQuery],
    queryFn: async () => {
      const params = new URLSearchParams()
      if (searchQuery.trim()) params.set('q', searchQuery.trim())
      const res = await fetch(`/api/customer/discover?${params.toString()}`)
      return res.json()
    },
    enabled: activeTab === 'discover',
  })

  // 3. Join Studio Mutation
  const joinMutation = useMutation({
    mutationFn: async (organizationId: string) => {
      setJoiningId(organizationId)
      const res = await fetch('/api/customer/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ organizationId }),
      })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.error || (isVi ? 'Không thể kết nối studio' : 'Failed to join studio'))
      }
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customer-studios'] })
      queryClient.invalidateQueries({ queryKey: ['customer-discover-studios'] })
      setJoiningId(null)
    },
    onError: (err: any) => {
      alert(err.message || (isVi ? 'Lỗi khi liên kết studio' : 'Error connecting to studio'))
      setJoiningId(null)
    },
  })

  const myStudios = myData?.studios || []
  const discoverStudios = discoverData?.studios || []

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">
            {isVi ? 'Studios & Hosts Của Bạn' : 'Your Studios & Hosts'}
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            {isVi
              ? 'Một tài khoản duy nhất — Kết nối xuyên suốt tất cả các phòng tập Yoga, Pilates & Fitness.'
              : 'One unified account — seamlessly connected across all your Yoga, Pilates & Fitness studios.'}
          </p>
        </div>

        {/* Tab Switcher (STUVIN style) */}
        <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-xl shrink-0 self-start sm:self-auto">
          <button
            onClick={() => setActiveTab('my-studios')}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-all ${
              activeTab === 'my-studios'
                ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {isVi ? `Studios Đã Tham Gia (${myStudios.length})` : `Joined Studios (${myStudios.length})`}
          </button>
          <button
            onClick={() => setActiveTab('discover')}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
              activeTab === 'discover'
                ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sparkle size={14} className="text-teal-400" />
            <span>{isVi ? 'Khám Phá & Thêm Host' : 'Discover & Add Host'}</span>
          </button>
        </div>
      </div>

      {activeTab === 'my-studios' ? (
        <>
          {isLoadingMy ? (
            <div className="p-12 flex justify-center text-slate-400 gap-2">
              <SpinnerGap size={24} className="animate-spin text-teal-400" />
              <span>{isVi ? 'Đang tải danh sách Studios...' : 'Loading Studios...'}</span>
            </div>
          ) : myStudios.length === 0 ? (
            <div className="p-12 rounded-xl border border-slate-800 bg-slate-900/40 text-center">
              <Buildings size={44} className="mx-auto text-slate-500 mb-3" />
              <p className="text-base text-slate-200 font-semibold">{isVi ? 'Chưa có Studio nào' : 'No studios yet'}</p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                {isVi
                  ? 'Bạn chưa kết nối với studio nào. Nhấn vào Khám Phá & Thêm Host để tìm kiếm và liên kết ngay.'
                  : 'You are not connected to any studio yet. Click Discover & Add Host to find and join one.'}
              </p>
              <button
                onClick={() => setActiveTab('discover')}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold transition-colors"
              >
                <PlusCircle size={16} />
                <span>{isVi ? 'Khám phá Studios' : 'Discover Studios'}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {myStudios.map((s) => (
                <div
                  key={s.id}
                  className="p-5 rounded-xl border border-slate-800 bg-slate-900/50 flex flex-col justify-between space-y-4 hover:border-slate-700 transition-colors"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-12 h-12 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-teal-400 shrink-0 text-lg">
                      {s.logo ? (
                        <img src={s.logo} alt={s.name} className="w-full h-full object-cover rounded-xl" />
                      ) : (
                        s.name.charAt(0)
                      )}
                    </div>
                    <div>
                      <h3 className="font-bold text-white text-base">{s.name}</h3>
                      <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-1">
                        <MapPin size={13} className="text-slate-500" />
                        <span>
                          {s.timezone} &bull; {s.currency}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-slate-800/80">
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-400 font-medium">
                      <CheckCircle size={13} weight="fill" />
                      <span>{isVi ? 'Đã liên kết tài khoản' : 'Account linked'}</span>
                    </span>
                    <Link
                      href={`/u/${s.slug}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-300 hover:text-teal-200"
                    >
                      <span>{isVi ? 'Xem Lịch & Đặt Chỗ' : 'View Schedule & Book'}</span>
                      <ArrowRight size={12} weight="bold" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="space-y-4">
          {/* Search bar */}
          <div className="relative">
            <MagnifyingGlass size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isVi ? 'Tìm kiếm studio theo tên, vị trí, thành phố...' : 'Search studios by name, address, or city...'}
              className="w-full pl-10 pr-4 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:border-teal-500"
            />
          </div>

          {isLoadingDiscover ? (
            <div className="p-12 flex justify-center text-slate-400 gap-2">
              <SpinnerGap size={24} className="animate-spin text-teal-400" />
              <span>{isVi ? 'Đang tìm kiếm studios...' : 'Searching studios...'}</span>
            </div>
          ) : discoverStudios.length === 0 ? (
            <div className="p-8 rounded-xl border border-slate-800 bg-slate-900/40 text-center">
              <Buildings size={36} className="mx-auto text-slate-500 mb-2" />
              <p className="text-sm text-slate-300 font-medium">{isVi ? 'Không tìm thấy studio phù hợp' : 'No matching studios found'}</p>
              <p className="text-xs text-slate-500 mt-1">{isVi ? 'Thử tìm kiếm với từ khóa khác.' : 'Try searching with a different keyword.'}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {discoverStudios.map((s) => (
                <div
                  key={s.id}
                  className="p-5 rounded-xl border border-slate-800 bg-slate-900/50 flex flex-col justify-between space-y-4 hover:border-slate-700 transition-colors"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-12 h-12 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-teal-400 shrink-0 text-lg">
                      {s.logo ? (
                        <img src={s.logo} alt={s.name} className="w-full h-full object-cover rounded-xl" />
                      ) : (
                        s.name.charAt(0)
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-bold text-white text-base truncate">{s.name}</h3>
                        {s.distanceKm !== null && (
                          <span className="text-[11px] font-semibold text-teal-400 bg-teal-950/60 border border-teal-800/40 px-2 py-0.5 rounded-full shrink-0">
                            {s.distanceKm} km
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-1">
                        <MapPin size={13} className="text-slate-500 shrink-0" />
                        <span className="truncate">
                          {s.locations.length > 0
                            ? s.locations.map((l) => l.address || l.city || l.name).join(', ')
                            : `${s.country} • ${s.currency}`}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-slate-800/80">
                    {s.isJoined ? (
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-400 font-medium">
                        <CheckCircle size={13} weight="fill" />
                        <span>{isVi ? 'Đã liên kết' : 'Joined'}</span>
                      </span>
                    ) : (
                      <button
                        onClick={() => joinMutation.mutate(s.id)}
                        disabled={joiningId === s.id}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-xs font-bold transition-colors"
                      >
                        {joiningId === s.id ? (
                          <SpinnerGap size={13} className="animate-spin" />
                        ) : (
                          <PlusCircle size={13} />
                        )}
                        <span>{isVi ? 'Kết Nối Studio' : 'Connect Studio'}</span>
                      </button>
                    )}
                    <Link
                      href={`/u/${s.slug}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-300 hover:text-teal-200"
                    >
                      <span>{isVi ? 'Xem Trang Chủ' : 'View Home'}</span>
                      <ArrowRight size={12} weight="bold" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

