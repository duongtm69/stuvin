'use client'

import React, { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  ShieldCheck,
  Plus,
  MagnifyingGlass,
  CheckCircle,
  WarningCircle,
  SpinnerGap,
  X,
  Trash,
  PencilSimple,
  Archive,
  UserPlus,
  Users,
  Tag,
  Gift,
  Check,
  ArrowClockwise,
  CaretDown,
  CaretUp,
} from '@phosphor-icons/react'
import { CommunitySubnav } from '../components/community-subnav'

export interface TierRule {
  id: string
  organizationId: string
  tierId: string
  ruleType: 'OFFERING_ENTITLEMENT' | 'MEMBERSHIP_STATUS' | 'CUSTOMER_TAG'
  referenceId: string
  status: 'ACTIVE' | 'ENDED'
  effectiveFrom: string
  effectiveTo: string | null
  createdAt: string
}

export interface TierGrant {
  id: string
  organizationId: string
  tierId: string
  customerProfileId: string
  source: string
  status: string
  effectiveFrom: string
  effectiveTo: string | null
  customerProfile?: {
    id: string
    fullName: string
    email?: string | null
    phone?: string | null
  }
}

export interface TierItem {
  id: string
  organizationId: string
  name: string
  description: string | null
  status: 'ACTIVE' | 'ARCHIVED'
  version: number
  createdAt: string
  updatedAt: string
  rules: TierRule[]
  grants?: TierGrant[]
  _count: {
    grants: number
    audiences: number
  }
}

interface OfferingItem {
  id: string
  name: string
  type: string
  status: string
  price?: number
}

interface TagItem {
  id: string
  name: string
  color?: string | null
  count?: number
}

interface CustomerItem {
  id: string
  fullName: string
  email?: string | null
  phone?: string | null
}

export function TiersClient() {
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isEn = locale === 'en'

  const [activeTab, setActiveTab] = useState<'ALL' | 'ACTIVE' | 'ARCHIVED'>('ACTIVE')
  const [searchTerm, setSearchTerm] = useState('')
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Modals state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [editingTier, setEditingTier] = useState<TierItem | null>(null)
  const [ruleModalTier, setRuleModalTier] = useState<TierItem | null>(null)
  const [grantModalTier, setGrantModalTier] = useState<TierItem | null>(null)
  const [expandedTierGrants, setExpandedTierGrants] = useState<Record<string, boolean>>({})

  // Auto clear toast
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 4000)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [toastMessage])

  // 1. Fetch Tiers
  const { data: tiersData, isLoading, refetch } = useQuery<{ data: TierItem[] }>({
    queryKey: ['admin-community-tiers'],
    queryFn: async () => {
      const res = await fetch('/api/community/tiers')
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to fetch tiers' : 'Không thể tải danh sách phân hạng'))
      return json
    },
    staleTime: 30_000,
  })

  // 2. Fetch Offerings (for rule reference matching & selection)
  const { data: offeringsData } = useQuery<{ data: OfferingItem[] }>({
    queryKey: ['admin-offerings-lookup'],
    queryFn: async () => {
      const res = await fetch('/api/offerings')
      const json = await res.json()
      return json
    },
    staleTime: 60_000,
  })

  // 3. Fetch Customer Tags (for tag rule reference matching & selection)
  const { data: tagsData } = useQuery<{ data: TagItem[] }>({
    queryKey: ['admin-tags-lookup'],
    queryFn: async () => {
      const res = await fetch('/api/crm/tags')
      const json = await res.json()
      return json
    },
    staleTime: 60_000,
  })

  const tiers = tiersData?.data || []
  const offerings = offeringsData?.data || []
  const tags = tagsData?.data || []

  // Create helper lookup maps
  const offeringMap = new Map(offerings.map((o) => [o.id, o]))
  const tagMap = new Map(tags.map((t) => [t.id, t]))

  // Filter tiers
  const filteredTiers = tiers.filter((tier) => {
    if (activeTab === 'ACTIVE' && tier.status !== 'ACTIVE') return false
    if (activeTab === 'ARCHIVED' && tier.status !== 'ARCHIVED') return false

    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase()
      const matchName = tier.name.toLowerCase().includes(term)
      const matchDesc = tier.description?.toLowerCase().includes(term)
      const matchRule = tier.rules.some((r) => {
        const off = offeringMap.get(r.referenceId)
        const tag = tagMap.get(r.referenceId)
        return (
          r.referenceId.toLowerCase().includes(term) ||
          off?.name.toLowerCase().includes(term) ||
          tag?.name.toLowerCase().includes(term)
        )
      })
      return matchName || matchDesc || matchRule
    }
    return true
  })

  // Calculate Metrics
  const totalTiers = tiers.length
  const activeTiersCount = tiers.filter((t) => t.status === 'ACTIVE').length
  const totalRulesCount = tiers.reduce((acc, t) => acc + (t.rules?.length || 0), 0)
  const totalGrantsCount = tiers.reduce((acc, t) => acc + (t._count?.grants || 0), 0)

  // Mutations
  // Archive/Restore Tier
  const toggleArchiveMutation = useMutation({
    mutationFn: async ({ tier, archive }: { tier: TierItem; archive: boolean }) => {
      const res = await fetch(`/api/community/tiers/${tier.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedVersion: tier.version,
          status: archive ? 'ARCHIVED' : 'ACTIVE',
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to update tier status' : 'Không thể cập nhật trạng thái phân hạng'))
      return json
    },
    onSuccess: (_, vars) => {
      setToastMessage({
        type: 'success',
        message: vars.archive
          ? (isEn ? 'Tier archived successfully' : 'Đã lưu trữ phân hạng thành công')
          : (isEn ? 'Tier restored to active' : 'Đã kích hoạt lại phân hạng thành công'),
      })
      queryClient.invalidateQueries({ queryKey: ['admin-community-tiers'] })
    },
    onError: (err: unknown) => {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : (isEn ? 'Error updating tier' : 'Có lỗi khi cập nhật phân hạng'),
      })
    },
  })

  // Delete/End Rule Mutation
  const deleteRuleMutation = useMutation({
    mutationFn: async ({ tierId, ruleId }: { tierId: string; ruleId: string }) => {
      const res = await fetch(`/api/community/tiers/${tierId}/rules/${ruleId}`, {
        method: 'DELETE',
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to remove rule' : 'Không thể gỡ bỏ quy tắc'))
      return json
    },
    onSuccess: () => {
      setToastMessage({ type: 'success', message: isEn ? 'Rule removed successfully' : 'Đã gỡ bỏ quy tắc thành công' })
      queryClient.invalidateQueries({ queryKey: ['admin-community-tiers'] })
    },
    onError: (err: unknown) => {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : (isEn ? 'Error removing rule' : 'Có lỗi khi gỡ bỏ quy tắc'),
      })
    },
  })

  // Revoke Grant Mutation
  const revokeGrantMutation = useMutation({
    mutationFn: async ({ tierId, grantId }: { tierId: string; grantId: string }) => {
      const res = await fetch(`/api/community/tiers/${tierId}/grants/${grantId}`, {
        method: 'DELETE',
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to revoke grant' : 'Không thể thu hồi quyền'))
      return json
    },
    onSuccess: () => {
      setToastMessage({ type: 'success', message: isEn ? 'Member access revoked' : 'Đã thu hồi quyền truy cập của hội viên' })
      queryClient.invalidateQueries({ queryKey: ['admin-community-tiers'] })
    },
    onError: (err: unknown) => {
      setToastMessage({
        type: 'error',
        message: err instanceof Error ? err.message : (isEn ? 'Error revoking grant' : 'Có lỗi khi thu hồi quyền'),
      })
    },
  })

  const toggleTierGrantsExpanded = (tierId: string) => {
    setExpandedTierGrants((prev) => ({
      ...prev,
      [tierId]: !prev[tierId],
    }))
  }

  return (
    <div style={{ padding: '28px 32px', maxWidth: '1140px', margin: '0 auto', fontFamily: 'var(--font-inter)' }}>
      {/* Toast Notification */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            top: '24px',
            right: '24px',
            zIndex: 10000,
            padding: '12px 18px',
            borderRadius: '10px',
            backgroundColor: toastMessage.type === 'success' ? '#166534' : '#991B1B',
            color: '#FFFFFF',
            fontSize: '13.5px',
            fontWeight: 600,
            boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            animation: 'fadeIn 0.2s ease-out',
          }}
        >
          {toastMessage.type === 'success' ? <CheckCircle size={18} weight="bold" /> : <WarningCircle size={18} weight="bold" />}
          <span>{toastMessage.message}</span>
        </div>
      )}

      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '20px',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div>
          <h1
            style={{
              fontFamily: 'var(--font-manrope)',
              fontSize: '24px',
              fontWeight: 800,
              color: 'var(--text-primary)',
              margin: '0 0 4px 0',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <ShieldCheck size={28} weight="duotone" style={{ color: 'var(--brand-text)' }} />
            <span>{isEn ? 'Community Access Tiers' : 'Phân Hạng & Quyền Truy Cập Cộng Đồng'}</span>
          </h1>
          <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-muted)' }}>
            {isEn
              ? 'Configure membership packages and customer tags for community content access in STUVIN Studio'
              : 'Thiết lập quy tắc phân quyền truy cập bảng tin cộng đồng theo gói tập hoặc nhãn khách hàng'}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            onClick={() => refetch()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-secondary)',
              border: '1px solid var(--border-strong)',
              borderRadius: '8px',
              padding: '9px 14px',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <ArrowClockwise size={15} />
            <span>{isEn ? 'Refresh' : 'Làm mới'}</span>
          </button>
          <button
            id="btn-open-create-tier"
            onClick={() => setIsCreateModalOpen(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: 'var(--brand-primary)',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '8px',
              padding: '10px 18px',
              fontSize: '13.5px',
              fontWeight: 600,
              cursor: 'pointer',
              boxShadow: '0 1px 2px rgba(79, 70, 229, 0.2)',
            }}
          >
            <Plus size={16} weight="bold" />
            <span>{isEn ? 'Create Access Tier' : 'Tạo phân hạng mới'}</span>
          </button>
        </div>
      </div>

      {/* Sub Navigation */}
      <CommunitySubnav />

      {/* KPI Metrics Summary Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '16px',
          marginBottom: '24px',
        }}
      >
        <div
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-default)',
            borderRadius: '12px',
            padding: '18px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
          }}
        >
          <div
            style={{
              width: '42px',
              height: '42px',
              borderRadius: '10px',
              backgroundColor: 'var(--brand-surface)',
              color: 'var(--brand-text)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ShieldCheck size={22} weight="bold" />
          </div>
          <div>
            <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              {isEn ? 'Total Tiers' : 'Tổng phân hạng'}
            </div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-primary)', fontFamily: 'var(--font-manrope)' }}>
              {totalTiers} <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--state-success-text)' }}>({activeTiersCount} {isEn ? 'active' : 'hoạt động'})</span>
            </div>
          </div>
        </div>

        <div
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-default)',
            borderRadius: '12px',
            padding: '18px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
          }}
        >
          <div
            style={{
              width: '42px',
              height: '42px',
              borderRadius: '10px',
              backgroundColor: 'var(--state-success-bg)',
              color: 'var(--state-success-text)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Gift size={22} weight="bold" />
          </div>
          <div>
            <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              {isEn ? 'Active Rules' : 'Quy tắc tự động'}
            </div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-primary)', fontFamily: 'var(--font-manrope)' }}>
              {totalRulesCount}
            </div>
          </div>
        </div>

        <div
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-default)',
            borderRadius: '12px',
            padding: '18px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
          }}
        >
          <div
            style={{
              width: '42px',
              height: '42px',
              borderRadius: '10px',
              backgroundColor: 'var(--state-warning-bg)',
              color: 'var(--state-warning-text)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Users size={22} weight="bold" />
          </div>
          <div>
            <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              {isEn ? 'Granted Members' : 'Hội viên cấp quyền'}
            </div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-primary)', fontFamily: 'var(--font-manrope)' }}>
              {totalGrantsCount}
            </div>
          </div>
        </div>
      </div>

      {/* Filter Tabs & Search Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '20px',
          flexWrap: 'wrap',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', gap: '8px' }}>
          {[
            { key: 'ACTIVE', label: isEn ? 'Active Tiers' : 'Đang hoạt động' },
            { key: 'ALL', label: isEn ? 'All Tiers' : 'Tất cả' },
            { key: 'ARCHIVED', label: isEn ? 'Archived' : 'Đã lưu trữ' },
          ].map((tab) => {
            const isActive = activeTab === tab.key
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key as 'ALL' | 'ACTIVE' | 'ARCHIVED')}
                style={{
                  padding: '7px 14px',
                  borderRadius: '8px',
                  fontSize: '13px',
                  fontWeight: 600,
                  border: isActive ? '1px solid var(--brand-primary)' : '1px solid var(--border-default)',
                  backgroundColor: isActive ? 'var(--brand-surface)' : 'var(--bg-surface)',
                  color: isActive ? 'var(--brand-text)' : 'var(--text-muted)',
                  cursor: 'pointer',
                }}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        <div style={{ position: 'relative', width: '320px', maxWidth: '100%' }}>
          <MagnifyingGlass size={16} style={{ position: 'absolute', left: '12px', top: '11px', color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={isEn ? 'Search tier, rule, or tag...' : 'Tìm phân hạng, gói hoặc nhãn...'}
            style={{
              width: '100%',
              padding: '8px 12px 8px 36px',
              borderRadius: '8px',
              border: '1px solid var(--border-strong)',
              fontSize: '13px',
              outline: 'none',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
            }}
          />
        </div>
      </div>

      {/* Tier Cards List */}
      {isLoading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderRadius: '12px',
                border: '1px solid var(--border-default)',
                padding: '24px',
                height: '140px',
              }}
            >
              <div style={{ width: '220px', height: '18px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px', marginBottom: '12px' }} />
              <div style={{ width: '380px', height: '14px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px', marginBottom: '8px' }} />
              <div style={{ width: '180px', height: '14px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px' }} />
            </div>
          ))}
        </div>
      ) : filteredTiers.length === 0 ? (
        <div
          style={{
            padding: '70px 20px',
            textAlign: 'center',
            backgroundColor: 'var(--bg-surface)',
            borderRadius: '12px',
            border: '1px solid var(--border-default)',
          }}
        >
          <ShieldCheck size={44} weight="duotone" style={{ color: 'var(--text-muted)', margin: '0 auto 14px auto' }} />
          <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 6px 0' }}>
            {isEn ? 'No access tiers found' : 'Chưa có phân hạng quyền truy cập nào'}
          </h3>
          <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', margin: '0 0 20px 0' }}>
            {isEn
              ? 'Create your first community access tier to restrict posts or boards to specific memberships or customer tags'
              : 'Tạo phân hạng đầu tiên để giới hạn bài viết hoặc nội dung thảo luận cho các gói hội viên hoặc nhãn khách hàng'}
          </p>
          <button
            onClick={() => setIsCreateModalOpen(true)}
            style={{
              padding: '9px 18px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'var(--brand-primary)',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {isEn ? '+ Create Access Tier' : '+ Tạo phân hạng mới'}
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {filteredTiers.map((tier) => {
            const isActive = tier.status === 'ACTIVE'
            const isGrantsExpanded = Boolean(expandedTierGrants[tier.id])

            return (
              <div
                key={tier.id}
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderRadius: '14px',
                  border: '1px solid var(--border-default)',
                  padding: '24px',
                  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
                }}
              >
                {/* Tier Top Header */}
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span
                      style={{
                        padding: '3px 10px',
                        borderRadius: '999px',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        backgroundColor: isActive ? 'var(--state-success-bg)' : 'var(--bg-surface-muted)',
                        color: isActive ? 'var(--state-success-text)' : 'var(--text-muted)',
                      }}
                    >
                      {isActive ? (isEn ? 'ACTIVE' : 'HOẠT ĐỘNG') : (isEn ? 'ARCHIVED' : 'ĐÃ LƯU TRỮ')}
                    </span>
                    <h2
                      style={{
                        fontFamily: 'var(--font-manrope)',
                        fontSize: '18px',
                        fontWeight: 700,
                        color: 'var(--text-primary)',
                        margin: 0,
                      }}
                    >
                      {tier.name}
                    </h2>
                  </div>

                  {/* Actions */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                      type="button"
                      data-testid={`btn-add-rule-${tier.id}`}
                      onClick={() => setRuleModalTier(tier)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '6px 12px',
                        borderRadius: '6px',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-secondary)',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      <Plus size={14} weight="bold" />
                      <span>{isEn ? 'Add Rule' : 'Thêm quy tắc'}</span>
                    </button>

                    <button
                      type="button"
                      data-testid={`btn-grant-member-${tier.id}`}
                      onClick={() => setGrantModalTier(tier)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '6px 12px',
                        borderRadius: '6px',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-secondary)',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      <UserPlus size={14} weight="bold" />
                      <span>{isEn ? 'Grant Member' : 'Cấp quyền hội viên'}</span>
                    </button>

                    <button
                      type="button"
                      data-testid={`btn-edit-tier-${tier.id}`}
                      onClick={() => setEditingTier(tier)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '6px 10px',
                        borderRadius: '6px',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-muted)',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                      title={isEn ? 'Edit tier' : 'Sửa phân hạng'}
                    >
                      <PencilSimple size={15} />
                    </button>

                    <button
                      type="button"
                      data-testid={`btn-archive-tier-${tier.id}`}
                      disabled={toggleArchiveMutation.isPending}
                      onClick={() => toggleArchiveMutation.mutate({ tier, archive: isActive })}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '6px 10px',
                        borderRadius: '6px',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-surface)',
                        color: isActive ? 'var(--state-danger-text)' : 'var(--state-success-text)',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                      title={isActive ? (isEn ? 'Archive tier' : 'Lưu trữ phân hạng') : (isEn ? 'Restore tier' : 'Kích hoạt lại')}
                    >
                      <Archive size={15} />
                    </button>
                  </div>
                </div>

                {/* Description */}
                {tier.description ? (
                  <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', margin: '0 0 16px 0', lineHeight: 1.5 }}>
                    {tier.description}
                  </p>
                ) : (
                  <p style={{ fontSize: '13px', color: 'var(--text-muted)', fontStyle: 'italic', margin: '0 0 16px 0' }}>
                    {isEn ? 'No description provided' : 'Chưa có mô tả'}
                  </p>
                )}

                {/* Rules Section */}
                <div style={{ backgroundColor: 'var(--bg-surface-muted)', borderRadius: '10px', padding: '14px 16px', marginBottom: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                    <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                      {isEn ? `Automated Access Rules (${tier.rules.length})` : `Quy tắc truy cập tự động (${tier.rules.length})`}
                    </div>
                  </div>

                  {tier.rules.length === 0 ? (
                    <div style={{ fontSize: '13px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      {isEn
                        ? 'No automated rules configured. Members only gain access via manual grants.'
                        : 'Chưa có quy tắc tự động nào. Hội viên chỉ được truy cập khi được cấp quyền thủ công.'}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                      {tier.rules.map((rule) => {
                        const offering = rule.ruleType === 'OFFERING_ENTITLEMENT' ? offeringMap.get(rule.referenceId) : null
                        const tag = rule.ruleType === 'CUSTOMER_TAG' ? tagMap.get(rule.referenceId) : null

                        return (
                          <div
                            key={rule.id}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '8px',
                              backgroundColor: 'var(--bg-surface)',
                              border: '1px solid var(--border-strong)',
                              borderRadius: '8px',
                              padding: '6px 10px',
                              fontSize: '12.5px',
                            }}
                          >
                            {rule.ruleType === 'OFFERING_ENTITLEMENT' ? (
                              <>
                                <Gift size={15} style={{ color: 'var(--brand-text)' }} />
                                <div>
                                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                    {offering ? offering.name : rule.referenceId}
                                  </span>
                                  {offering && (
                                    <span style={{ marginLeft: '6px', fontSize: '11px', color: 'var(--text-muted)' }}>
                                      ({offering.type})
                                    </span>
                                  )}
                                </div>
                              </>
                            ) : rule.ruleType === 'CUSTOMER_TAG' ? (
                              <>
                                <Tag size={15} style={{ color: 'var(--state-success-text)' }} />
                                <div>
                                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                    {tag ? tag.name : rule.referenceId}
                                  </span>
                                  <span style={{ marginLeft: '6px', fontSize: '11px', color: 'var(--state-success-text)' }}>
                                    {isEn ? '[Tag]' : '[Nhãn]'}
                                  </span>
                                </div>
                              </>
                            ) : (
                              <>
                                <Check size={15} style={{ color: 'var(--state-warning-text)' }} />
                                <div>
                                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                    {isEn ? 'Status' : 'Trạng thái'}: {rule.referenceId}
                                  </span>
                                </div>
                              </>
                            )}

                            <button
                              type="button"
                              data-testid={`btn-remove-rule-${rule.id}`}
                              disabled={deleteRuleMutation.isPending}
                              onClick={() => deleteRuleMutation.mutate({ tierId: tier.id, ruleId: rule.id })}
                              style={{
                                border: 'none',
                                background: 'none',
                                cursor: 'pointer',
                                color: 'var(--text-muted)',
                                display: 'flex',
                                alignItems: 'center',
                                padding: '2px',
                                marginLeft: '4px',
                              }}
                              title={isEn ? 'Remove rule' : 'Xóa quy tắc'}
                            >
                              <X size={13} weight="bold" />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* Footer Meta & Grants Toggle */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingTop: '12px',
                    borderTop: '1px solid var(--border-subtle)',
                    fontSize: '12.5px',
                    color: 'var(--text-muted)',
                    flexWrap: 'wrap',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                    <span>
                      {isEn ? 'Created' : 'Tạo ngày'}: {new Date(tier.createdAt).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}
                    </span>
                    <span>•</span>
                    <button
                      type="button"
                      onClick={() => toggleTierGrantsExpanded(tier.id)}
                      style={{
                        border: 'none',
                        background: 'none',
                        cursor: 'pointer',
                        padding: 0,
                        color: 'var(--brand-text)',
                        fontWeight: 600,
                        fontSize: '12.5px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <Users size={14} />
                      <span>{tier._count?.grants || 0} {isEn ? 'granted members' : 'hội viên được cấp'}</span>
                      {isGrantsExpanded ? <CaretUp size={12} /> : <CaretDown size={12} />}
                    </button>
                    <span>•</span>
                    <span>
                      {tier._count?.audiences || 0} {isEn ? 'post audiences' : 'bài viết áp dụng'}
                    </span>
                  </div>

                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    ID: {tier.id} (v{tier.version})
                  </span>
                </div>

                {/* Expandable Grants Drawer */}
                {isGrantsExpanded && (
                  <TierGrantsDrawer
                    tierId={tier.id}
                    isEn={isEn}
                    onRevoke={(grantId) => revokeGrantMutation.mutate({ tierId: tier.id, grantId })}
                    isRevoking={revokeGrantMutation.isPending}
                  />
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Create Tier Modal */}
      {isCreateModalOpen && (
        <CreateTierModal
          isEn={isEn}
          onClose={() => setIsCreateModalOpen(false)}
          onSuccess={() => {
            setToastMessage({ type: 'success', message: isEn ? 'Access tier created!' : 'Tạo phân hạng mới thành công!' })
            queryClient.invalidateQueries({ queryKey: ['admin-community-tiers'] })
          }}
        />
      )}

      {/* Edit Tier Modal */}
      {editingTier && (
        <EditTierModal
          tier={editingTier}
          isEn={isEn}
          onClose={() => setEditingTier(null)}
          onSuccess={() => {
            setToastMessage({ type: 'success', message: isEn ? 'Tier updated successfully!' : 'Cập nhật phân hạng thành công!' })
            queryClient.invalidateQueries({ queryKey: ['admin-community-tiers'] })
          }}
        />
      )}

      {/* Add Rule Modal */}
      {ruleModalTier && (
        <AddRuleModal
          tier={ruleModalTier}
          offerings={offerings}
          tags={tags}
          isEn={isEn}
          onClose={() => setRuleModalTier(null)}
          onSuccess={() => {
            setToastMessage({ type: 'success', message: isEn ? 'Access rule added!' : 'Đã thêm quy tắc truy cập thành công!' })
            queryClient.invalidateQueries({ queryKey: ['admin-community-tiers'] })
          }}
        />
      )}

      {/* Grant Member Modal */}
      {grantModalTier && (
        <GrantMemberModal
          tier={grantModalTier}
          isEn={isEn}
          onClose={() => setGrantModalTier(null)}
          onSuccess={() => {
            setToastMessage({ type: 'success', message: isEn ? 'Member access granted!' : 'Cấp quyền truy cập cho hội viên thành công!' })
            queryClient.invalidateQueries({ queryKey: ['admin-community-tiers'] })
          }}
        />
      )}
    </div>
  )
}

// ─── Sub-Component: Expandable Grants Drawer ─────────────────────────────────

function TierGrantsDrawer({
  tierId,
  isEn,
  onRevoke,
  isRevoking,
}: {
  tierId: string
  isEn: boolean
  onRevoke: (grantId: string) => void
  isRevoking: boolean
}) {
  const { data, isLoading } = useQuery<{ data: { grants?: TierGrant[] } }>({
    queryKey: ['admin-tier-detail', tierId],
    queryFn: async () => {
      const res = await fetch(`/api/community/tiers/${tierId}`)
      const json = await res.json()
      return json
    },
    staleTime: 10_000,
  })

  const grants = data?.data?.grants || []

  return (
    <div
      style={{
        marginTop: '16px',
        padding: '16px',
        borderRadius: '10px',
        backgroundColor: 'var(--bg-surface-muted)',
        border: '1px solid var(--border-default)',
      }}
    >
      <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '12px' }}>
        {isEn ? 'Direct Member Grants' : 'Danh sách hội viên được cấp quyền trực tiếp'}
      </div>

      {isLoading ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)', fontSize: '13px' }}>
          <SpinnerGap size={16} className="animate-spin" />
          <span>{isEn ? 'Loading members...' : 'Đang tải danh sách hội viên...'}</span>
        </div>
      ) : grants.length === 0 ? (
        <div style={{ fontSize: '13px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
          {isEn ? 'No manual member grants for this tier yet.' : 'Chưa có hội viên nào được cấp quyền thủ công.'}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {grants.map((grant) => (
            <div
              key={grant.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                backgroundColor: 'var(--bg-surface)',
                borderRadius: '8px',
                border: '1px solid var(--border-default)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '50%',
                    backgroundColor: 'var(--brand-surface)',
                    color: 'var(--brand-text)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: '13px',
                  }}
                >
                  {grant.customerProfile?.fullName ? grant.customerProfile.fullName.charAt(0).toUpperCase() : 'C'}
                </div>
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {grant.customerProfile?.fullName || grant.customerProfileId}
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                    {grant.customerProfile?.email || grant.customerProfile?.phone || (isEn ? 'No contact' : 'Chưa có liên hệ')} • {isEn ? 'Granted' : 'Cấp ngày'}: {new Date(grant.effectiveFrom).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={isRevoking}
                onClick={() => onRevoke(grant.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '5px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--state-danger-border)',
                  backgroundColor: 'var(--state-danger-bg)',
                  color: 'var(--state-danger-text)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Trash size={13} />
                <span>{isEn ? 'Revoke' : 'Thu hồi'}</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Sub-Component: CreateTierModal ──────────────────────────────────────────

function CreateTierModal({
  isEn,
  onClose,
  onSuccess,
}: {
  isEn: boolean
  onClose: () => void
  onSuccess: () => void
}) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      setError(isEn ? 'Tier name is required' : 'Vui lòng nhập tên phân hạng')
      return
    }

    setLoading(true)
    setError(null)

    try {
      const res = await fetch('/api/community/tiers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
        }),
      })

      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || json.message || (isEn ? 'Failed to create tier' : 'Tạo phân hạng thất bại'))
      }

      onSuccess()
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isEn ? 'Error creating tier' : 'Có lỗi khi tạo phân hạng'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '16px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '520px',
          backgroundColor: 'var(--bg-surface)',
          borderRadius: '16px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border-default)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'var(--bg-surface-muted)' }}>
          <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-manrope)' }}>
            {isEn ? 'Create Community Access Tier' : 'Tạo Phân Hạng Quyền Truy Cập Mới'}
          </h2>
          <button onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '24px' }}>
          {error && (
            <div
              style={{
                backgroundColor: 'var(--state-danger-bg)',
                border: '1px solid var(--state-danger-border)',
                color: 'var(--state-danger-text)',
                padding: '10px 14px',
                borderRadius: '8px',
                fontSize: '13px',
                marginBottom: '16px',
              }}
            >
              {error}
            </div>
          )}

          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
              {isEn ? 'Tier Name' : 'Tên phân hạng'} <span style={{ color: 'var(--state-danger-text)' }}>*</span>
            </label>
            <input
              id="input-tier-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isEn ? 'e.g. VIP Reformer Club, All Access Pass...' : 'Ví dụ: Hội Viên VIP Pilates, Câu Lạc Bộ Thân Thiết...'}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '13.5px',
                outline: 'none',
              }}
            />
          </div>

          <div style={{ marginBottom: '24px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
              {isEn ? 'Description' : 'Mô tả'}
            </label>
            <textarea
              id="input-tier-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={isEn ? 'Optional description for staff reference' : 'Mô tả ngắn gọn về phân hạng này...'}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '13.5px',
                outline: 'none',
                resize: 'vertical',
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              style={{
                padding: '9px 16px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isEn ? 'Cancel' : 'Hủy'}
            </button>
            <button
              id="btn-submit-create-tier"
              type="submit"
              disabled={loading}
              style={{
                padding: '9px 20px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: 'var(--brand-primary)',
                color: '#FFFFFF',
                fontSize: '13px',
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              {loading && <SpinnerGap size={15} className="animate-spin" />}
              <span>{loading ? (isEn ? 'Creating...' : 'Đang tạo...') : (isEn ? 'Create Tier' : 'Tạo phân hạng')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ─── Sub-Component: EditTierModal ────────────────────────────────────────────

function EditTierModal({
  tier,
  isEn,
  onClose,
  onSuccess,
}: {
  tier: TierItem
  isEn: boolean
  onClose: () => void
  onSuccess: () => void
}) {
  const [name, setName] = useState(tier.name)
  const [description, setDescription] = useState(tier.description || '')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      setError(isEn ? 'Tier name is required' : 'Vui lòng nhập tên phân hạng')
      return
    }

    setLoading(true)
    setError(null)

    try {
      const res = await fetch(`/api/community/tiers/${tier.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedVersion: tier.version,
          name: name.trim(),
          description: description.trim() || null,
        }),
      })

      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || json.message || (isEn ? 'Failed to update tier' : 'Cập nhật phân hạng thất bại'))
      }

      onSuccess()
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isEn ? 'Error updating tier' : 'Có lỗi khi cập nhật phân hạng'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '16px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '520px',
          backgroundColor: 'var(--bg-surface)',
          borderRadius: '16px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border-default)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'var(--bg-surface-muted)' }}>
          <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-manrope)' }}>
            {isEn ? 'Edit Access Tier' : 'Chỉnh Sửa Phân Hạng'}
          </h2>
          <button onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '24px' }}>
          {error && (
            <div
              style={{
                backgroundColor: 'var(--state-danger-bg)',
                border: '1px solid var(--state-danger-border)',
                color: 'var(--state-danger-text)',
                padding: '10px 14px',
                borderRadius: '8px',
                fontSize: '13px',
                marginBottom: '16px',
              }}
            >
              {error}
            </div>
          )}

          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
              {isEn ? 'Tier Name' : 'Tên phân hạng'} <span style={{ color: 'var(--state-danger-text)' }}>*</span>
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '13.5px',
                outline: 'none',
              }}
            />
          </div>

          <div style={{ marginBottom: '24px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
              {isEn ? 'Description' : 'Mô tả'}
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '13.5px',
                outline: 'none',
                resize: 'vertical',
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              style={{
                padding: '9px 16px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isEn ? 'Cancel' : 'Hủy'}
            </button>
            <button
              type="submit"
              disabled={loading}
              style={{
                padding: '9px 20px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: 'var(--brand-primary)',
                color: '#FFFFFF',
                fontSize: '13px',
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              {loading && <SpinnerGap size={15} className="animate-spin" />}
              <span>{loading ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save Changes' : 'Lưu thay đổi')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ─── Sub-Component: AddRuleModal ─────────────────────────────────────────────

function AddRuleModal({
  tier,
  offerings,
  tags,
  isEn,
  onClose,
  onSuccess,
}: {
  tier: TierItem
  offerings: OfferingItem[]
  tags: TagItem[]
  isEn: boolean
  onClose: () => void
  onSuccess: () => void
}) {
  const [ruleType, setRuleType] = useState<'OFFERING_ENTITLEMENT' | 'CUSTOMER_TAG' | 'MEMBERSHIP_STATUS'>('OFFERING_ENTITLEMENT')
  const [selectedOfferingId, setSelectedOfferingId] = useState(offerings[0]?.id || '')
  const [selectedTagId, setSelectedTagId] = useState(tags[0]?.id || '')
  const [membershipStatus, setMembershipStatus] = useState('ACTIVE')
  const [customReferenceId, setCustomReferenceId] = useState('')
  const [useCustomInput, setUseCustomInput] = useState(false)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    let referenceId = ''
    if (useCustomInput) {
      referenceId = customReferenceId.trim()
    } else if (ruleType === 'OFFERING_ENTITLEMENT') {
      referenceId = selectedOfferingId
    } else if (ruleType === 'CUSTOMER_TAG') {
      referenceId = selectedTagId
    } else {
      referenceId = membershipStatus
    }

    if (!referenceId) {
      setError(isEn ? 'Please select or enter a valid reference' : 'Vui lòng chọn hoặc nhập mã tham chiếu hợp lệ')
      return
    }

    setLoading(true)
    setError(null)

    try {
      const res = await fetch(`/api/community/tiers/${tier.id}/rules`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ruleType,
          referenceId,
        }),
      })

      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || json.message || (isEn ? 'Failed to add rule' : 'Thêm quy tắc thất bại'))
      }

      onSuccess()
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isEn ? 'Error adding rule' : 'Có lỗi khi thêm quy tắc'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '16px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '540px',
          backgroundColor: 'var(--bg-surface)',
          borderRadius: '16px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border-default)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'var(--bg-surface-muted)' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-manrope)' }}>
              {isEn ? 'Add Automated Access Rule' : 'Thêm Quy Tắc Phân Quyền Tự Động'}
            </h2>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
              {isEn ? `For Tier: ${tier.name}` : `Áp dụng cho phân hạng: ${tier.name}`}
            </div>
          </div>
          <button onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '24px' }}>
          {error && (
            <div
              style={{
                backgroundColor: 'var(--state-danger-bg)',
                border: '1px solid var(--state-danger-border)',
                color: 'var(--state-danger-text)',
                padding: '10px 14px',
                borderRadius: '8px',
                fontSize: '13px',
                marginBottom: '16px',
              }}
            >
              {error}
            </div>
          )}

          {/* Rule Type Selector */}
          <div style={{ marginBottom: '18px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>
              {isEn ? 'Rule Trigger Type' : 'Loại điều kiện kích hoạt'}
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
              {[
                { type: 'OFFERING_ENTITLEMENT', label: isEn ? 'Offering / Pass' : 'Gói tập / Thẻ', icon: Gift },
                { type: 'CUSTOMER_TAG', label: isEn ? 'Customer Tag' : 'Nhãn khách hàng', icon: Tag },
                { type: 'MEMBERSHIP_STATUS', label: isEn ? 'Member Status' : 'Trạng thái gói', icon: Check },
              ].map((opt) => {
                const isSelected = ruleType === opt.type
                const Icon = opt.icon
                return (
                  <button
                    key={opt.type}
                    type="button"
                    onClick={() => {
                      setRuleType(opt.type as any)
                      setUseCustomInput(false)
                    }}
                    style={{
                      padding: '10px 8px',
                      borderRadius: '8px',
                      border: isSelected ? '2px solid var(--brand-primary)' : '1px solid var(--border-default)',
                      backgroundColor: isSelected ? 'var(--brand-surface)' : 'var(--bg-surface)',
                      color: isSelected ? 'var(--brand-text)' : 'var(--text-secondary)',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    <Icon size={18} weight={isSelected ? 'bold' : 'regular'} />
                    <span>{opt.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Reference Selection Based on Rule Type */}
          {!useCustomInput ? (
            <div style={{ marginBottom: '18px' }}>
              {ruleType === 'OFFERING_ENTITLEMENT' && (
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {isEn ? 'Select Eligible Offering / Membership' : 'Chọn gói dịch vụ / thẻ tập hợp lệ'}
                  </label>
                  <select
                    id="select-rule-offering"
                    value={selectedOfferingId}
                    onChange={(e) => setSelectedOfferingId(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-strong)',
                      fontSize: '13.5px',
                      outline: 'none',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {offerings.map((off) => (
                      <option key={off.id} value={off.id}>
                        {off.name} ({off.type})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {ruleType === 'CUSTOMER_TAG' && (
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {isEn ? 'Select Customer Tag' : 'Chọn nhãn khách hàng'}
                  </label>
                  {tags.length > 0 ? (
                    <select
                      id="select-rule-tag"
                      value={selectedTagId}
                      onChange={(e) => setSelectedTagId(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '9px 12px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-strong)',
                        fontSize: '13.5px',
                        outline: 'none',
                        backgroundColor: 'var(--bg-surface)',
                      }}
                    >
                      {tags.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} {t.count ? `(${t.count} ${isEn ? 'members' : 'khách'})` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px' }}>
                      {isEn ? 'No tags found. You can enter a tag name manually.' : 'Chưa có nhãn nào. Bạn có thể nhập tên nhãn trực tiếp.'}
                    </div>
                  )}
                </div>
              )}

              {ruleType === 'MEMBERSHIP_STATUS' && (
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {isEn ? 'Required Status' : 'Trạng thái bắt buộc'}
                  </label>
                  <select
                    id="select-rule-status"
                    value={membershipStatus}
                    onChange={(e) => setMembershipStatus(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-strong)',
                      fontSize: '13.5px',
                      outline: 'none',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="ACTIVE">{isEn ? 'ACTIVE (Active members)' : 'ACTIVE (Đang hoạt động)'}</option>
                    <option value="TRIAL">{isEn ? 'TRIAL (Trial accounts)' : 'TRIAL (Đang dùng thử)'}</option>
                    <option value="PAUSED">{isEn ? 'PAUSED (Suspended / Paused)' : 'PAUSED (Tạm dừng)'}</option>
                  </select>
                </div>
              )}
            </div>
          ) : (
            <div style={{ marginBottom: '18px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                {isEn ? 'Custom Reference ID / Code' : 'Mã tham chiếu / ID tùy chỉnh'} <span style={{ color: 'var(--state-danger-text)' }}>*</span>
              </label>
              <input
                id="input-custom-reference"
                type="text"
                required
                value={customReferenceId}
                onChange={(e) => setCustomReferenceId(e.target.value)}
                placeholder={
                  isEn
                    ? 'e.g. off_yf_gold_unlimited or vip-tag or ACTIVE'
                    : 'Ví dụ: off_yf_gold_unlimited hoặc vip-tag hoặc ACTIVE'
                }
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '13.5px',
                  outline: 'none',
                }}
              />
            </div>
          )}

          {/* Toggle manual code entry */}
          <div style={{ marginBottom: '24px' }}>
            <button
              type="button"
              onClick={() => setUseCustomInput(!useCustomInput)}
              style={{
                border: 'none',
                background: 'none',
                padding: 0,
                color: 'var(--brand-text)',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
                textDecoration: 'underline',
              }}
            >
              {useCustomInput
                ? (isEn ? '← Choose from list instead' : '← Chọn từ danh sách có sẵn')
                : (isEn ? 'Or enter custom ID/code manually →' : 'Hoặc nhập mã ID trực tiếp →')}
            </button>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              style={{
                padding: '9px 16px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isEn ? 'Cancel' : 'Hủy'}
            </button>
            <button
              id="btn-submit-add-rule"
              type="submit"
              disabled={loading}
              style={{
                padding: '9px 20px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: 'var(--brand-primary)',
                color: '#FFFFFF',
                fontSize: '13px',
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              {loading && <SpinnerGap size={15} className="animate-spin" />}
              <span>{loading ? (isEn ? 'Adding...' : 'Đang thêm...') : (isEn ? 'Add Rule' : 'Thêm quy tắc')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ─── Sub-Component: GrantMemberModal ─────────────────────────────────────────

function GrantMemberModal({
  tier,
  isEn,
  onClose,
  onSuccess,
}: {
  tier: TierItem
  isEn: boolean
  onClose: () => void
  onSuccess: () => void
}) {
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedCustomerId, setSelectedCustomerId] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Fetch Customers for selection
  const { data: customersData, isLoading: isLoadingCustomers } = useQuery<{ items?: CustomerItem[] }>({
    queryKey: ['admin-customers-search', searchTerm],
    queryFn: async () => {
      const url = searchTerm.trim()
        ? `/api/customers?search=${encodeURIComponent(searchTerm.trim())}&pageSize=20`
        : '/api/customers?pageSize=20'
      const res = await fetch(url)
      const json = await res.json()
      return json
    },
    staleTime: 10_000,
  })

  const customers = customersData?.items || []

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedCustomerId) {
      setError(isEn ? 'Please select a member' : 'Vui lòng chọn hội viên')
      return
    }

    setLoading(true)
    setError(null)

    try {
      const res = await fetch(`/api/community/tiers/${tier.id}/grants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerProfileId: selectedCustomerId,
          source: 'MANUAL',
        }),
      })

      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || json.message || (isEn ? 'Failed to grant access' : 'Cấp quyền truy cập thất bại'))
      }

      onSuccess()
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (isEn ? 'Error granting access' : 'Có lỗi khi cấp quyền'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '16px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '520px',
          backgroundColor: 'var(--bg-surface)',
          borderRadius: '16px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border-default)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'var(--bg-surface-muted)' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-manrope)' }}>
              {isEn ? 'Grant Member Access' : 'Cấp Quyền Truy Cập Hội Viên'}
            </h2>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
              {isEn ? `To Tier: ${tier.name}` : `Cho phân hạng: ${tier.name}`}
            </div>
          </div>
          <button onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '24px' }}>
          {error && (
            <div
              style={{
                backgroundColor: 'var(--state-danger-bg)',
                border: '1px solid var(--state-danger-border)',
                color: 'var(--state-danger-text)',
                padding: '10px 14px',
                borderRadius: '8px',
                fontSize: '13px',
                marginBottom: '16px',
              }}
            >
              {error}
            </div>
          )}

          {/* Search Member */}
          <div style={{ marginBottom: '14px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
              {isEn ? 'Search Member by Name / Email / Phone' : 'Tìm học viên theo Tên / Email / Số điện thoại'}
            </label>
            <div style={{ position: 'relative' }}>
              <MagnifyingGlass size={16} style={{ position: 'absolute', left: '12px', top: '11px', color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={isEn ? 'Type name or phone...' : 'Nhập tên hoặc số điện thoại...'}
                style={{
                  width: '100%',
                  padding: '8px 12px 8px 36px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  fontSize: '13px',
                  outline: 'none',
                }}
              />
            </div>
          </div>

          {/* Customer Selection List */}
          <div style={{ marginBottom: '24px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
              {isEn ? 'Select Member' : 'Chọn hội viên'} <span style={{ color: 'var(--state-danger-text)' }}>*</span>
            </label>

            {isLoadingCustomers ? (
              <div style={{ padding: '16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                <SpinnerGap size={18} className="animate-spin" style={{ margin: '0 auto 6px auto' }} />
                <span>{isEn ? 'Loading members...' : 'Đang tải danh sách...'}</span>
              </div>
            ) : customers.length === 0 ? (
              <div style={{ padding: '16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px', border: '1px dashed var(--border-strong)', borderRadius: '8px' }}>
                {isEn ? 'No matching members found' : 'Không tìm thấy học viên phù hợp'}
              </div>
            ) : (
              <div
                style={{
                  maxHeight: '200px',
                  overflowY: 'auto',
                  border: '1px solid var(--border-default)',
                  borderRadius: '8px',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                {customers.map((c) => {
                  const isSelected = selectedCustomerId === c.id
                  return (
                    <div
                      key={c.id}
                      onClick={() => setSelectedCustomerId(c.id)}
                      style={{
                        padding: '10px 14px',
                        borderBottom: '1px solid var(--border-subtle)',
                        backgroundColor: isSelected ? 'var(--brand-surface)' : 'var(--bg-surface)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div
                          style={{
                            width: '28px',
                            height: '28px',
                            borderRadius: '50%',
                            backgroundColor: isSelected ? 'var(--brand-primary)' : 'var(--bg-surface-muted)',
                            color: isSelected ? '#FFFFFF' : 'var(--text-secondary)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 700,
                            fontSize: '12px',
                          }}
                        >
                          {c.fullName ? c.fullName.charAt(0).toUpperCase() : 'C'}
                        </div>
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: isSelected ? 'var(--brand-text)' : 'var(--text-primary)' }}>
                            {c.fullName}
                          </div>
                          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                            {c.email || c.phone || c.id}
                          </div>
                        </div>
                      </div>

                      {isSelected && <Check size={16} weight="bold" style={{ color: 'var(--brand-text)' }} />}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              style={{
                padding: '9px 16px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isEn ? 'Cancel' : 'Hủy'}
            </button>
            <button
              id="btn-submit-grant-member"
              type="submit"
              disabled={loading || !selectedCustomerId}
              style={{
                padding: '9px 20px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: 'var(--brand-primary)',
                color: '#FFFFFF',
                fontSize: '13px',
                fontWeight: 600,
                cursor: loading || !selectedCustomerId ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              {loading && <SpinnerGap size={15} className="animate-spin" />}
              <span>{loading ? (isEn ? 'Granting...' : 'Đang cấp...') : (isEn ? 'Grant Access' : 'Cấp quyền truy cập')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
