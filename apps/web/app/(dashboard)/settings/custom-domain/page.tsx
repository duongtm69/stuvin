'use client'

import React, { useState } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Globe,
  Plus,
  Trash,
  CheckCircle,
  Clock,
  ShieldCheck,
  WarningCircle,
  Copy,
  Check,
  ArrowsClockwise,
} from '@phosphor-icons/react'
import { PageHeader } from '@/components/ui/shared'
import { Button } from '@/components/ui/button'

interface CustomDomain {
  id: string
  domain: string
  status: 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED'
  verificationToken: string
  sslStatus: string
  createdAt: string
  verifiedAt: string | null
}

export default function CustomDomainSettingsPage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const queryClient = useQueryClient()
  const [newDomain, setNewDomain] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [copiedToken, setCopiedToken] = useState<string | null>(null)

  const { data: domains = [], isLoading } = useQuery<CustomDomain[]>({
    queryKey: ['custom-domains'],
    queryFn: async () => {
      const res = await fetch('/api/organization/custom-domains')
      if (!res.ok) throw new Error(isEn ? 'Unable to load domain list' : 'Không thể tải danh sách tên miền')
      const json = await res.json()
      return json.data || []
    },
  })

  const addMutation = useMutation({
    mutationFn: async (domain: string) => {
      setErrorMsg(null)
      const res = await fetch('/api/organization/custom-domains', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Error adding domain' : 'Lỗi thêm tên miền'))
      return json.data
    },
    onSuccess: () => {
      setNewDomain('')
      queryClient.invalidateQueries({ queryKey: ['custom-domains'] })
    },
    onError: (err: Error) => {
      setErrorMsg(err.message)
    },
  })

  const verifyMutation = useMutation({
    mutationFn: async (id: string) => {
      setErrorMsg(null)
      const res = await fetch(`/api/organization/custom-domains/${id}/verify`, {
        method: 'POST',
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Error verifying domain' : 'Lỗi xác thực tên miền'))
      return json.data
    },
    onSuccess: (data) => {
      if (!data.success) {
        setErrorMsg(data.message)
      }
      queryClient.invalidateQueries({ queryKey: ['custom-domains'] })
    },
    onError: (err: Error) => {
      setErrorMsg(err.message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/organization/custom-domains/${id}`, {
        method: 'DELETE',
      })
      if (!res.ok) throw new Error(isEn ? 'Error deleting domain' : 'Lỗi xóa tên miền')
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['custom-domains'] })
    },
  })

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text)
    setCopiedToken(text)
    setTimeout(() => setCopiedToken(null), 2000)
  }

    return (
    <div className="p-6 space-y-6 max-w-5xl mx-auto">
      <PageHeader
        title={isEn ? 'Custom Domain' : 'Tên miền riêng (Custom Domain)'}
        subtitle={isEn ? 'Use your own studio domain (e.g., portal.yogalife.com) instead of the default subdomain' : 'Sử dụng tên miền của studio bạn (ví dụ: portal.yogalife.vn) thay vì subdomain stuvin.com'}
      />

      {errorMsg && (
        <div className="p-4 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl flex items-start gap-3 text-rose-600 dark:text-rose-400 text-sm">
          <WarningCircle size={20} className="shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Add Domain Form */}
      <div className="p-6 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xs space-y-4">
        <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
          <Globe size={20} className="text-indigo-600" />
          {isEn ? 'Add New Domain' : 'Thêm tên miền mới'}
        </h3>
        <p className="text-xs text-zinc-500">
          {isEn ? 'Enter the subdomain or root domain you want to connect to your studio.' : 'Nhập tên miền phụ (subdomain) hoặc tên miền chính mà bạn muốn kết nối với Studio.'}
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (newDomain.trim()) {
              addMutation.mutate(newDomain.trim())
            }
          }}
          className="flex flex-col sm:flex-row gap-3"
        >
          <input
            type="text"
            placeholder={isEn ? 'e.g. portal.yogalife.com or app.pilatesclub.com' : 'vd: portal.yogalife.vn hoặc app.pilatesclub.com'}
            value={newDomain}
            onChange={(e) => setNewDomain(e.target.value)}
            className="flex-1 px-4 py-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-sm focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
          />
          <Button
            type="submit"
            variant="primary"
            disabled={addMutation.isPending || !newDomain.trim()}
          >
            <Plus size={16} className="mr-1.5" />
            {addMutation.isPending ? (isEn ? 'Adding...' : 'Đang thêm...') : (isEn ? 'Connect Domain' : 'Kết nối tên miền')}
          </Button>
        </form>
      </div>

      {/* Connected Domains List */}
      <div className="space-y-4">
        <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
          {isEn ? 'Connected Domains' : 'Danh sách tên miền đã kết nối'}
        </h3>

        {isLoading ? (
          <div className="p-12 text-center text-sm text-zinc-400">{isEn ? 'Loading domains...' : 'Đang tải danh sách tên miền...'}</div>
        ) : domains.length === 0 ? (
          <div className="p-12 text-center bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 rounded-2xl text-sm text-zinc-500">
            {isEn ? 'No custom domains configured yet. Add one above to get started.' : 'Chưa có tên miền riêng nào được thiết lập. Thêm tên miền ở trên để bắt đầu.'}
          </div>
        ) : (
          <div className="space-y-4">
            {domains.map((dom) => (
              <div
                key={dom.id}
                className="p-6 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xs space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 rounded-xl">
                      <Globe size={24} weight="duotone" />
                    </div>
                    <div>
                      <h4 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                        {dom.domain}
                      </h4>
                      <div className="flex items-center gap-2 mt-1">
                        {dom.status === 'ACTIVE' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400">
                            <CheckCircle size={14} weight="bold" /> {isEn ? 'Active' : 'Đang hoạt động'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400">
                            <Clock size={14} weight="bold" /> {isEn ? 'Pending DNS Verification' : 'Chờ xác thực DNS'}
                          </span>
                        )}

                        <span className="inline-flex items-center gap-1 text-xs text-zinc-400">
                          <ShieldCheck size={14} /> SSL:{' '}
                          {dom.sslStatus === 'ACTIVE'
                            ? (isEn ? 'Active' : 'Đang hoạt động')
                            : dom.sslStatus === 'PENDING'
                            ? (isEn ? 'Pending' : 'Đang chờ')
                            : dom.sslStatus === 'PROVISIONING'
                            ? (isEn ? 'Provisioning' : 'Đang cấp phát')
                            : dom.sslStatus === 'FAILED'
                            ? (isEn ? 'Failed' : 'Thất bại')
                            : dom.sslStatus}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {dom.status !== 'ACTIVE' && (
                      <Button
                        variant="outlined"
                        size="sm"
                        onClick={() => verifyMutation.mutate(dom.id)}
                        disabled={verifyMutation.isPending}
                      >
                        <ArrowsClockwise
                          size={14}
                          className={`mr-1.5 ${verifyMutation.isPending ? 'animate-spin' : ''}`}
                        />
                        {verifyMutation.isPending ? (isEn ? 'Verifying...' : 'Đang xác thực...') : (isEn ? 'Check DNS Now' : 'Kiểm tra DNS ngay')}
                      </Button>
                    )}

                    <Button
                      variant="ghost"
                      size="sm"
                      title={isEn ? 'Delete domain' : 'Xóa tên miền'}
                      aria-label={isEn ? 'Delete domain' : 'Xóa tên miền'}
                      onClick={() => {
                        if (confirm(isEn ? `Are you sure you want to delete ${dom.domain}?` : `Bạn có chắc muốn xóa tên miền ${dom.domain}?`)) {
                          deleteMutation.mutate(dom.id)
                        }
                      }}
                      className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <Trash size={16} />
                    </Button>
                  </div>
                </div>

                {/* DNS Instructions if Pending */}
                {dom.status !== 'ACTIVE' && (
                  <div className="p-4 bg-zinc-50 dark:bg-zinc-800/50 rounded-xl border border-zinc-200 dark:border-zinc-700 space-y-3">
                    <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      {isEn ? 'DNS configuration instructions at your domain registrar:' : 'Hướng dẫn cấu hình bản ghi DNS tại nhà cung cấp tên miền của bạn:'}
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      {/* Option 1: TXT */}
                      <div className="p-3 bg-white dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-700 space-y-1">
                        <span className="font-bold text-zinc-900 dark:text-zinc-100">
                          {isEn ? 'Option 1: TXT Record (Recommended)' : 'Cách 1: Bản ghi TXT (Khuyên dùng)'}
                        </span>
                        <div className="text-zinc-500">
                          {isEn ? 'Name' : 'Tên'}: <code className="text-indigo-600 dark:text-indigo-400">_stuvin-challenge.{dom.domain}</code>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-zinc-500 truncate">{isEn ? 'Value' : 'Giá trị'}: <code>{dom.verificationToken}</code></span>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(dom.verificationToken)}
                            className="text-indigo-600 hover:text-indigo-700 p-1 shrink-0 flex items-center gap-1"
                            title={isEn ? 'Copy' : 'Sao chép'}
                          >
                            {copiedToken === dom.verificationToken ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                          </button>
                        </div>
                      </div>

                      {/* Option 2: CNAME */}
                      <div className="p-3 bg-white dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-700 space-y-1">
                        <span className="font-bold text-zinc-900 dark:text-zinc-100">
                          {isEn ? 'Option 2: CNAME Record' : 'Cách 2: Bản ghi CNAME'}
                        </span>
                        <div className="text-zinc-500">
                          {isEn ? 'Name' : 'Tên'}: <code className="text-indigo-600 dark:text-indigo-400">{dom.domain}</code>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-zinc-500">{isEn ? 'Value' : 'Giá trị'}: <code>{`cname.${process.env.NEXT_PUBLIC_APP_DOMAIN && process.env.NEXT_PUBLIC_APP_DOMAIN !== 'localhost' ? process.env.NEXT_PUBLIC_APP_DOMAIN : 'stuvin.com'}`}</code></span>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(`cname.${process.env.NEXT_PUBLIC_APP_DOMAIN && process.env.NEXT_PUBLIC_APP_DOMAIN !== 'localhost' ? process.env.NEXT_PUBLIC_APP_DOMAIN : 'stuvin.com'}`)}
                            className="text-indigo-600 hover:text-indigo-700 p-1 shrink-0 flex items-center gap-1"
                            title={isEn ? 'Copy' : 'Sao chép'}
                          >
                            {copiedToken === `cname.${process.env.NEXT_PUBLIC_APP_DOMAIN && process.env.NEXT_PUBLIC_APP_DOMAIN !== 'localhost' ? process.env.NEXT_PUBLIC_APP_DOMAIN : 'stuvin.com'}` ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
