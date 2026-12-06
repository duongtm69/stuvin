'use client'

import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { StatusBadge } from '@/components/ui/status-badge'
import { AvatarInitials } from '@/components/ui/shared'
import { Button } from '@/components/ui/button'
import { useLocale } from 'next-intl'
import {
  ArrowSquareOut,
  Plus,
  User,
  Users,
  Note,
  ClockCounterClockwise,
  Tag,
  Trash,
  X,
  UserPlus,
} from '@phosphor-icons/react'
import Link from 'next/link'

export interface CustomerProfileData {
  id: string
  organizationId: string
  code: string | null
  fullName: string
  preferredName: string | null
  email: string | null
  phone: string | null
  dateOfBirth: string | null
  gender: string | null
  avatarUrl: string | null
  status: string
  version: number
  createdAt: string
  updatedAt: string
  tagAssignments?: Array<{
    id: string
    tagId: string
    tag: {
      id: string
      name: string
      color: string
    }
  }>
  customFieldValues?: Array<{
    id: string
    fieldDefinition: {
      label: string
      key: string
    }
    valueText: string | null
  }>
  student?: {
    id: string
    fullName: string
    status: string
  } | null
  studentRelationships?: Array<{
    id: string
    relationshipType: string
    isPrimaryContact: boolean
    isFinancialContact: boolean
    isEmergencyContact: boolean
    status: string
    student: {
      id: string
      fullName: string
      phone: string | null
      status: string
    }
  }>
  notes?: Array<{
    id: string
    body: string
    isSensitive: boolean
    authorName: string
    createdAt: string
  }>
  timelineEvents?: Array<{
    id: string
    eventType: string
    occurredAt: string
    payload: unknown
  }>
}

interface CustomerDrawerProps {
  customer: CustomerProfileData | null
  onClose: () => void
  canWrite: boolean
}

const PRESET_TAG_COLORS = ['#6366F1', '#EC4899', '#10B981', '#F59E0B', '#3B82F6', '#8B5CF6', '#EF4444', '#64748B']

export function CustomerDrawer({ customer, onClose, canWrite }: CustomerDrawerProps) {
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isEn = locale === 'en'

  const relationshipOptions = [
    { label: isEn ? 'Parent (Father / Mother)' : 'Phụ huynh (Bố / Mẹ)', value: 'PARENT' },
    { label: isEn ? 'Guardian' : 'Người giám hộ', value: 'GUARDIAN' },
    { label: isEn ? 'Self' : 'Bản thân', value: 'SELF' },
    { label: isEn ? 'Sibling' : 'Anh / Chị / Em', value: 'SIBLING' },
    { label: isEn ? 'Spouse' : 'Vợ / Chồng', value: 'SPOUSE' },
    { label: isEn ? 'Other' : 'Khác', value: 'OTHER' },
  ]

  const [activeTab, setActiveTab] = useState<'info' | 'children' | 'notes' | 'timeline'>('info')
  const [isEditing, setIsEditing] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  // Fetch live detailed customer data (with notes, relationships, timeline)
  const { data: liveCustomer } = useQuery({
    queryKey: ['customer-detail', customer?.id],
    queryFn: async () => {
      if (!customer) return null
      const res = await fetch(`/api/customers/${customer.id}`)
      if (!res.ok) throw new Error(isEn ? 'Failed to fetch customer detail' : 'Không thể tải chi tiết khách hàng')
      return res.json() as Promise<CustomerProfileData>
    },
    enabled: Boolean(customer?.id),
    initialData: customer ?? undefined,
  })

  // Fetch studio tags list for tag assignment
  const { data: studioTagsData } = useQuery({
    queryKey: ['crm-tags'],
    queryFn: async () => {
      const res = await fetch('/api/crm/tags')
      if (!res.ok) return []
      const json = await res.json()
      return (json.data || []) as Array<{ id: string; name: string; color: string }>
    },
    enabled: Boolean(customer?.id),
  })

  // Relationship linking states — now "Add new child" flow
  const [isLinkingStudent, setIsLinkingStudent] = useState(false)
  const [childFullName, setChildFullName] = useState('')
  const [childPhone, setChildPhone] = useState('')
  const [childEmail, setChildEmail] = useState('')
  const [childDob, setChildDob] = useState('')
  const [childGender, setChildGender] = useState('')
  const [relationshipType, setRelationshipType] = useState('GUARDIAN')
  const [isPrimaryContact, setIsPrimaryContact] = useState(false)
  const [isFinancialContact, setIsFinancialContact] = useState(false)
  const [isEmergencyContact, setIsEmergencyContact] = useState(false)

  const currentCustomer = liveCustomer || customer

  // Form edit states
  const [fullName, setFullName] = useState(currentCustomer?.fullName ?? '')
  const [preferredName, setPreferredName] = useState(currentCustomer?.preferredName ?? '')
  const [phone, setPhone] = useState(currentCustomer?.phone ?? '')
  const [email, setEmail] = useState(currentCustomer?.email ?? '')
  const [gender, setGender] = useState(currentCustomer?.gender ?? '')

  // Tag management states
  const [isAddingTag, setIsAddingTag] = useState(false)
  const [newTagName, setNewTagName] = useState('')
  const [newTagColor, setNewTagColor] = useState('#6366F1')

  // Quick note state
  const [newNoteBody, setNewNoteBody] = useState('')
  const [newNoteSensitive, setNewNoteSensitive] = useState(false)
  const [isAddingNote, setIsAddingNote] = useState(false)

  React.useEffect(() => {
    if (currentCustomer) {
      setFullName(currentCustomer.fullName ?? '')
      setPreferredName(currentCustomer.preferredName ?? '')
      setPhone(currentCustomer.phone ?? '')
      setEmail(currentCustomer.email ?? '')
      setGender(currentCustomer.gender ?? '')
      setIsEditing(false)
      setActionError(null)
      setIsAddingNote(false)
      setIsAddingTag(false)
      setIsLinkingStudent(false)
      setNewNoteBody('')
      setChildFullName('')
      setChildPhone('')
      setChildEmail('')
      setChildDob('')
      setChildGender('')
      setRelationshipType('GUARDIAN')
      setIsPrimaryContact(false)
      setIsFinancialContact(false)
      setIsEmergencyContact(false)
    }
  }, [currentCustomer?.id])

  // Invalidate helper
  const refreshCustomer = () => {
    queryClient.invalidateQueries({ queryKey: ['customers'] })
    if (currentCustomer?.id) {
      queryClient.invalidateQueries({ queryKey: ['customer-detail', currentCustomer.id] })
    }
  }

  // Update profile mutation
  const updateMutation = useMutation({
    mutationFn: async (input: {
      fullName: string
      preferredName: string | null
      phone: string | null
      email: string | null
      gender: string | null
    }) => {
      if (!currentCustomer) throw new Error(isEn ? 'No customer selected' : 'Chưa chọn khách hàng')
      const res = await fetch(`/api/customers/${currentCustomer.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...input,
          version: currentCustomer.version,
        }),
      })
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}))
        throw new Error(errorData.error || (isEn ? 'Failed to update customer' : 'Không thể cập nhật thông tin khách hàng'))
      }
      return res.json()
    },
    onSuccess: (updatedData: CustomerProfileData) => {
      if (currentCustomer?.id && updatedData) {
        queryClient.setQueryData(['customer-detail', currentCustomer.id], (prev: CustomerProfileData | null | undefined) => {
          if (!prev) return updatedData
          return {
            ...prev,
            ...updatedData,
          }
        })
      }
      refreshCustomer()
      setIsEditing(false)
      setActionError(null)
    },
    onError: (err: Error) => {
      setActionError(err.message || (isEn ? 'Error updating customer' : 'Lỗi khi cập nhật khách hàng'))
    },
  })

  // Add Note mutation
  const addNoteMutation = useMutation({
    mutationFn: async (input: { body: string; isSensitive: boolean }) => {
      if (!currentCustomer) throw new Error(isEn ? 'No customer selected' : 'Chưa chọn khách hàng')
      const res = await fetch(`/api/customers/${currentCustomer.id}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: currentCustomer.id,
          body: input.body,
          isSensitive: input.isSensitive,
        }),
      })
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}))
        throw new Error(errorData.error || (isEn ? 'Failed to add note' : 'Không thể thêm ghi chú'))
      }
      return res.json()
    },
    onSuccess: () => {
      refreshCustomer()
      setNewNoteBody('')
      setIsAddingNote(false)
      setNewNoteSensitive(false)
      setActionError(null)
    },
    onError: (err: Error) => {
      setActionError(err.message || (isEn ? 'Error adding note' : 'Lỗi khi thêm ghi chú'))
    },
  })

  // Assign Tag mutation
  const assignTagMutation = useMutation({
    mutationFn: async (tagId: string) => {
      if (!currentCustomer) throw new Error(isEn ? 'No customer selected' : 'Chưa chọn khách hàng')
      const res = await fetch(`/api/customers/${currentCustomer.id}/tags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tagId }),
      })
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}))
        throw new Error(errorData.error || (isEn ? 'Failed to attach tag' : 'Không thể gắn thẻ'))
      }
      return res.json()
    },
    onSuccess: () => {
      refreshCustomer()
      setActionError(null)
    },
    onError: (err: Error) => {
      setActionError(err.message || (isEn ? 'Error attaching tag' : 'Lỗi khi gắn thẻ'))
    },
  })

  // Create & Assign Tag mutation
  const createAndAssignTagMutation = useMutation({
    mutationFn: async (input: { name: string; color: string }) => {
      if (!currentCustomer) throw new Error(isEn ? 'No customer selected' : 'Chưa chọn khách hàng')
      const tagRes = await fetch('/api/crm/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })
      if (!tagRes.ok) {
        const errorData = await tagRes.json().catch(() => ({}))
        throw new Error(errorData.error || (isEn ? 'Failed to create tag' : 'Không thể tạo thẻ mới'))
      }
      const newTag = await tagRes.json()
      queryClient.invalidateQueries({ queryKey: ['crm-tags'] })

      return assignTagMutation.mutateAsync(newTag.id)
    },
    onSuccess: () => {
      refreshCustomer()
      setNewTagName('')
      setIsAddingTag(false)
      setActionError(null)
    },
    onError: (err: Error) => {
      setActionError(err.message || (isEn ? 'Error creating tag' : 'Lỗi khi tạo thẻ mới'))
    },
  })

  // Remove Tag mutation
  const removeTagMutation = useMutation({
    mutationFn: async (tagId: string) => {
      if (!currentCustomer) throw new Error(isEn ? 'No customer selected' : 'Chưa chọn khách hàng')
      const res = await fetch(`/api/customers/${currentCustomer.id}/tags/${tagId}`, {
        method: 'DELETE',
      })
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}))
        throw new Error(errorData.error || (isEn ? 'Failed to remove tag' : 'Không thể gỡ thẻ'))
      }
      return res.json()
    },
    onSuccess: () => {
      refreshCustomer()
      setActionError(null)
    },
    onError: (err: Error) => {
      setActionError(err.message || (isEn ? 'Error removing tag' : 'Lỗi khi gỡ thẻ'))
    },
  })

  // Add Child mutation — creates new CustomerProfile + links via relationship
  const addChildMutation = useMutation({
    mutationFn: async (input: {
      fullName: string
      phone: string | null
      email: string | null
      dateOfBirth: string | null
      gender: string | null
      relationshipType: string
      isPrimaryContact: boolean
      isFinancialContact: boolean
      isEmergencyContact: boolean
    }) => {
      if (!currentCustomer) throw new Error(isEn ? 'No customer selected' : 'Chưa chọn khách hàng')
      // Step 1: Create child CustomerProfile
      const createRes = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: input.fullName,
          phone: input.phone || undefined,
          email: input.email || undefined,
          dateOfBirth: input.dateOfBirth || undefined,
          gender: input.gender || undefined,
        }),
      })
      if (!createRes.ok) {
        const errorData = await createRes.json().catch(() => ({}))
        throw new Error(errorData.error || (isEn ? 'Failed to create child profile' : 'Không thể tạo hồ sơ học viên'))
      }
      const newChild = await createRes.json() as { id: string; student?: { id: string } }
      const childStudentId = newChild.student?.id
      if (!childStudentId) {
        throw new Error(isEn ? 'Child profile created but booking account could not be linked' : 'Đã tạo hồ sơ nhưng không thể liên kết tài khoản đặt lịch')
      }
      // Step 2: Link as child relationship to parent customer
      const linkRes = await fetch(`/api/customers/${currentCustomer.id}/relationships`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: childStudentId,
          relationshipType: input.relationshipType,
          isPrimaryContact: input.isPrimaryContact,
          isFinancialContact: input.isFinancialContact,
          isEmergencyContact: input.isEmergencyContact,
        }),
      })
      if (!linkRes.ok) {
        const errorData = await linkRes.json().catch(() => ({}))
        throw new Error(errorData.error || (isEn ? 'Failed to link child' : 'Không thể liên kết học viên'))
      }
      return linkRes.json()
    },
    onSuccess: () => {
      refreshCustomer()
      setIsLinkingStudent(false)
      setChildFullName('')
      setChildPhone('')
      setChildEmail('')
      setChildDob('')
      setChildGender('')
      setRelationshipType('GUARDIAN')
      setIsPrimaryContact(false)
      setIsFinancialContact(false)
      setIsEmergencyContact(false)
      setActionError(null)
    },
    onError: (err: Error) => {
      setActionError(err.message || (isEn ? 'Error adding child' : 'Lỗi khi thêm học viên'))
    },
  })

  // Unlink Student mutation
  const unlinkStudentMutation = useMutation({
    mutationFn: async (relId: string) => {
      if (!currentCustomer) throw new Error(isEn ? 'No customer selected' : 'Chưa chọn khách hàng')
      const res = await fetch(`/api/customers/${currentCustomer.id}/relationships/${relId}`, {
        method: 'DELETE',
      })
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}))
        throw new Error(errorData.error || (isEn ? 'Failed to remove relationship' : 'Không thể hủy liên kết học viên'))
      }
      return res.json()
    },
    onSuccess: () => {
      refreshCustomer()
      setActionError(null)
    },
    onError: (err: Error) => {
      setActionError(err.message || (isEn ? 'Error removing relationship' : 'Lỗi khi hủy liên kết học viên'))
    },
  })

  if (!currentCustomer) return null

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!fullName.trim()) {
      setActionError(isEn ? 'Full name cannot be empty' : 'Họ và tên không được để trống')
      return
    }
    updateMutation.mutate({
      fullName: fullName.trim(),
      preferredName: preferredName.trim() || null,
      phone: phone.trim() || null,
      email: email.trim() || null,
      gender: gender || null,
    })
  }

  const handleCreateNote = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newNoteBody.trim()) return
    addNoteMutation.mutate({
      body: newNoteBody.trim(),
      isSensitive: newNoteSensitive,
    })
  }

  const handleAddChildSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!childFullName.trim()) {
      setActionError(isEn ? 'Child name cannot be empty' : 'Vui lòng nhập tên học viên')
      return
    }
    addChildMutation.mutate({
      fullName: childFullName.trim(),
      phone: childPhone.trim() || null,
      email: childEmail.trim() || null,
      dateOfBirth: childDob || null,
      gender: childGender || null,
      relationshipType,
      isPrimaryContact,
      isFinancialContact,
      isEmergencyContact,
    })
  }

  const handleCreateTagSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTagName.trim()) return
    createAndAssignTagMutation.mutate({
      name: newTagName.trim(),
      color: newTagColor,
    })
  }

  const getGenderLabel = (g: string | null) => {
    switch (g) {
      case 'MALE':
        return isEn ? 'Male' : 'Nam'
      case 'FEMALE':
        return isEn ? 'Female' : 'Nữ'
      case 'OTHER':
        return isEn ? 'Other' : 'Khác'
      default:
        return '—'
    }
  }

  const relationships = currentCustomer.studentRelationships || []
  const notes = currentCustomer.notes || []
  const timelineEvents = currentCustomer.timelineEvents || []
  const assignedTags = currentCustomer.tagAssignments || []
  const assignedTagIds = new Set(assignedTags.map((ta) => ta.tagId || ta.tag?.id))
  const allStudioTags = studioTagsData || []
  const unassignedStudioTags = allStudioTags.filter((t) => !assignedTagIds.has(t.id))
  // Children = linked relationships that are NOT SELF type (parent's children/dependents)
  const children = relationships.filter((rel) => rel.relationshipType !== 'SELF')
  const selfRel = relationships.find((rel) => rel.relationshipType === 'SELF')

  return (
    <>
      {/* Backdrop for mobile */}
      <div
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0,0,0,0.25)',
          zIndex: 39,
        }}
        className="drawer-backdrop"
      />
      <style>{`@media (min-width: 768px) { .drawer-backdrop { display: none; } }`}</style>

      <aside
        id="customer-drawer"
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width: '510px',
          maxWidth: '100vw',
          backgroundColor: 'var(--color-surface)',
          borderLeft: '1px solid var(--color-border)',
          boxShadow: 'var(--shadow-drawer, 0 10px 30px rgba(0,0,0,0.15))',
          zIndex: 40,
          display: 'flex',
          flexDirection: 'column',
          animation: 'slideInRight 200ms ease-out',
        }}
      >
        <style>{`
          @keyframes slideInRight {
            from { transform: translateX(100%); opacity: 0; }
            to   { transform: translateX(0);    opacity: 1; }
          }
        `}</style>

        {/* Drawer Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px',
            borderBottom: '1px solid var(--color-border)',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: '17px',
                fontWeight: 700,
                color: 'var(--color-text-primary)',
              }}
            >
              {currentCustomer.fullName}
            </span>
            {currentCustomer.code && (
              <span
                style={{
                  fontFamily: 'monospace',
                  fontSize: '11px',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  backgroundColor: 'var(--bg-surface-muted)',
                  color: 'var(--color-text-secondary)',
                }}
              >
                {currentCustomer.code}
              </span>
            )}
            <StatusBadge
              status={currentCustomer.status}
              label={currentCustomer.status === 'ACTIVE' ? (isEn ? 'Active' : 'Hoạt động') : (isEn ? 'Archived' : 'Lưu trữ')}
            />
          </div>
          <button
            onClick={onClose}
            aria-label={isEn ? 'Close' : 'Đóng'}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: 'transparent',
              cursor: 'pointer',
              color: 'var(--color-text-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '18px',
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>

        {/* Profile Card Banner */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            gap: '14px',
            alignItems: 'center',
            backgroundColor: 'var(--bg-surface-muted)',
          }}
        >
          <AvatarInitials name={currentCustomer.fullName} size={46} />
          <div style={{ flex: 1 }}>
            <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-primary)', fontWeight: 500 }}>
              {currentCustomer.phone || (isEn ? 'No phone' : 'Chưa có SĐT')}
            </div>
            <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
              {currentCustomer.email || (isEn ? 'No email' : 'Chưa có email')}
            </div>
          </div>
          <Link
            href={`/customers/${currentCustomer.id}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontFamily: 'var(--font-inter)',
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--color-primary)',
              textDecoration: 'none',
              padding: '6px 10px',
              borderRadius: '6px',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-surface)',
            }}
          >
            {isEn ? 'Full Profile' : 'Trang chi tiết'}
            <ArrowSquareOut size={14} weight="bold" />
          </Link>
        </div>

        {/* Tab Navigators */}
        <div
          style={{
            display: 'flex',
            borderBottom: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-surface)',
          }}
        >
          {[
            { id: 'info', label: isEn ? 'Info & Tags' : 'Thông tin & Thẻ', icon: <User size={15} /> },
            { id: 'children', label: isEn ? `Children (${children.length})` : `Học viên (${children.length})`, icon: <Users size={15} /> },
            { id: 'notes', label: isEn ? `Notes (${notes.length})` : `Ghi chú (${notes.length})`, icon: <Note size={15} /> },
            { id: 'timeline', label: isEn ? 'Timeline' : 'Lịch sử', icon: <ClockCounterClockwise size={15} /> },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              style={{
                flex: 1,
                padding: '12px 4px',
                borderTop: 'none',
                borderLeft: 'none',
                borderRight: 'none',
                borderBottom: activeTab === tab.id ? '2px solid var(--color-primary)' : '2px solid transparent',
                backgroundColor: 'transparent',
                color: activeTab === tab.id ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                fontFamily: 'var(--font-inter)',
                fontSize: '12px',
                fontWeight: activeTab === tab.id ? 600 : 500,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                transition: 'all 150ms ease',
              }}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>

        {/* Action Error Banner */}
        {actionError && (
          <div
            style={{
              margin: '12px 20px 0',
              padding: '10px 14px',
              backgroundColor: 'var(--state-danger-bg)',
              border: '1px solid var(--state-danger-border)',
              color: 'var(--state-danger-text)',
              borderRadius: '6px',
              fontSize: '12px',
              fontFamily: 'var(--font-inter)',
              lineHeight: 1.4,
            }}
          >
            {actionError}
          </div>
        )}

        {/* Scrollable Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '18px 20px' }}>
          {/* TAB 1: INFO & TAGS */}
          {activeTab === 'info' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
              {/* Info Section */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                    {isEn ? 'Basic Information' : 'Thông tin cơ bản'}
                  </div>
                  {canWrite && !isEditing && (
                    <button
                      onClick={() => {
                        setFullName(currentCustomer?.fullName ?? '')
                        setPreferredName(currentCustomer?.preferredName ?? '')
                        setPhone(currentCustomer?.phone ?? '')
                        setEmail(currentCustomer?.email ?? '')
                        setGender(currentCustomer?.gender ?? '')
                        setActionError(null)
                        setIsEditing(true)
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--color-primary)',
                        fontFamily: 'var(--font-inter)',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {isEn ? 'Edit' : 'Chỉnh sửa'}
                    </button>
                  )}
                </div>

                {isEditing ? (
                  <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                        {isEn ? 'Full Name *' : 'Họ và tên *'}
                      </label>
                      <input
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        style={{ height: '32px', padding: '0 10px', borderRadius: '6px', border: '1px solid var(--border-default)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '13px', fontFamily: 'var(--font-inter)' }}
                      />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                        {isEn ? 'Preferred Name / Title' : 'Tên thường dùng / Danh xưng'}
                      </label>
                      <input
                        type="text"
                        value={preferredName}
                        onChange={(e) => setPreferredName(e.target.value)}
                        placeholder={isEn ? 'e.g. Sarah, Alex...' : 'VD: Chị Lan, Anh Tuấn...'}
                        style={{ height: '32px', padding: '0 10px', borderRadius: '6px', border: '1px solid var(--border-default)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '13px', fontFamily: 'var(--font-inter)' }}
                      />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                        {isEn ? 'Phone Number' : 'Số điện thoại'}
                      </label>
                      <input
                        type="text"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        style={{ height: '32px', padding: '0 10px', borderRadius: '6px', border: '1px solid var(--border-default)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '13px', fontFamily: 'var(--font-inter)' }}
                      />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>Email</label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        style={{ height: '32px', padding: '0 10px', borderRadius: '6px', border: '1px solid var(--border-default)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '13px', fontFamily: 'var(--font-inter)' }}
                      />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                        {isEn ? 'Gender' : 'Giới tính'}
                      </label>
                      <select
                        value={gender}
                        onChange={(e) => setGender(e.target.value)}
                        style={{ height: '32px', padding: '0 10px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px', fontFamily: 'var(--font-inter)', backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)' }}
                      >
                        <option value="">{isEn ? '-- Select gender --' : '-- Chọn giới tính --'}</option>
                        <option value="MALE">{isEn ? 'Male' : 'Nam'}</option>
                        <option value="FEMALE">{isEn ? 'Female' : 'Nữ'}</option>
                        <option value="OTHER">{isEn ? 'Other' : 'Khác'}</option>
                      </select>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                      <Button type="button" variant="secondary" size="sm" onClick={() => setIsEditing(false)}>{isEn ? 'Cancel' : 'Hủy'}</Button>
                      <Button type="submit" variant="primary" size="sm" disabled={updateMutation.isPending}>
                        {updateMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save Changes' : 'Lưu thay đổi')}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {[
                      [isEn ? 'Customer Code' : 'Mã khách hàng', currentCustomer.code || '—'],
                      [isEn ? 'Preferred Name' : 'Tên thường gọi', currentCustomer.preferredName || '—'],
                      [isEn ? 'Phone Number' : 'Số điện thoại', currentCustomer.phone || '—'],
                      ['Email', currentCustomer.email || '—'],
                      [isEn ? 'Gender' : 'Giới tính', getGenderLabel(currentCustomer.gender)],
                      [isEn ? 'Created At' : 'Ngày tạo hồ sơ', new Date(currentCustomer.createdAt).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')],
                      [isEn ? 'OCC Version' : 'Phiên bản OCC', `#${currentCustomer.version}`],
                    ].map(([label, value]) => (
                      <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderBottom: '1px solid var(--color-border)', paddingBottom: '6px' }}>
                        <span style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', color: 'var(--color-text-secondary)' }}>{label}</span>
                        <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-primary)', fontWeight: 500 }}>{value}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Tags Section */}
              <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Tag size={14} />
                    {isEn ? 'Tags' : 'Thẻ phân loại'}
                  </div>
                  {canWrite && !isAddingTag && (
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<Plus size={12} weight="bold" />}
                      onClick={() => setIsAddingTag(true)}
                    >
                      {isEn ? 'Add / Create Tag' : 'Gắn thẻ / Tạo thẻ'}
                    </Button>
                  )}
                </div>

                {/* Assigned Tags List */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
                  {assignedTags.length === 0 ? (
                    <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', fontFamily: 'var(--font-inter)' }}>
                      {isEn ? 'No tags attached to this customer.' : 'Chưa gắn thẻ nào cho khách hàng này.'}
                    </div>
                  ) : (
                    assignedTags.map((ta) => (
                      <span
                        key={ta.id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '4px 10px',
                          borderRadius: '999px',
                          fontSize: '12px',
                          fontWeight: 600,
                          backgroundColor: `${ta.tag.color}18`,
                          color: ta.tag.color,
                          border: `1px solid ${ta.tag.color}40`,
                        }}
                      >
                        {ta.tag.name}
                        {canWrite && (
                          <button
                            onClick={() => removeTagMutation.mutate(ta.tagId || ta.tag.id)}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              color: ta.tag.color,
                              cursor: 'pointer',
                              padding: 0,
                              display: 'flex',
                              alignItems: 'center',
                            }}
                            title={isEn ? 'Remove tag' : 'Gỡ thẻ'}
                          >
                            <X size={12} weight="bold" />
                          </button>
                        )}
                      </span>
                    ))
                  )}
                </div>

                {/* Add / Create Tag Box */}
                {isAddingTag && (
                  <div
                    style={{
                      padding: '14px',
                      borderRadius: '8px',
                      border: '1px solid var(--color-border)',
                      backgroundColor: 'var(--bg-surface-muted)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '12px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                        {isEn ? 'Choose existing tag or create new:' : 'Chọn thẻ có sẵn hoặc tạo mới:'}
                      </span>
                      <button
                        onClick={() => setIsAddingTag(false)}
                        style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--color-text-muted)' }}
                      >
                        <X size={14} />
                      </button>
                    </div>

                    {/* Quick Pick Existing Studio Tags */}
                    {unassignedStudioTags.length > 0 && (
                      <div>
                        <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)', marginBottom: '6px', fontFamily: 'var(--font-inter)' }}>
                          {isEn ? 'Existing studio tags:' : 'Thẻ có sẵn trong studio:'}
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                          {unassignedStudioTags.map((tag) => (
                            <button
                              key={tag.id}
                              onClick={() => assignTagMutation.mutate(tag.id)}
                              disabled={assignTagMutation.isPending}
                              style={{
                                padding: '4px 10px',
                                borderRadius: '999px',
                                fontSize: '12px',
                                fontWeight: 500,
                                border: `1px solid ${tag.color}40`,
                                backgroundColor: 'var(--color-surface)',
                                color: tag.color,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <Plus size={11} weight="bold" />
                              {tag.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Create New Tag Form */}
                    <form onSubmit={handleCreateTagSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '10px', borderTop: '1px dashed var(--color-border)', paddingTop: '10px' }}>
                      <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)', fontFamily: 'var(--font-inter)' }}>
                        {isEn ? 'Or create a new tag:' : 'Hoặc tạo thẻ mới:'}
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <input
                          type="text"
                          value={newTagName}
                          onChange={(e) => setNewTagName(e.target.value)}
                          placeholder={isEn ? 'Tag name (e.g. VIP, New Customer...)' : 'Tên thẻ (VD: VIP, Khách mới...)'}
                          style={{
                            flex: 1,
                            height: '32px',
                            padding: '0 10px',
                            borderRadius: '6px',
                            border: '1px solid var(--color-border)',
                            fontSize: '13px',
                            fontFamily: 'var(--font-inter)',
                            backgroundColor: 'var(--color-surface)',
                            color: 'var(--color-text-primary)',
                          }}
                        />
                        <Button type="submit" variant="primary" size="sm" disabled={createAndAssignTagMutation.isPending || !newTagName.trim()}>
                          {createAndAssignTagMutation.isPending ? (isEn ? 'Creating...' : 'Đang tạo...') : (isEn ? 'Create & Attach' : 'Tạo & Gắn')}
                        </Button>
                      </div>

                      {/* Color Palette Selector */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '11px', color: 'var(--color-text-muted)', fontFamily: 'var(--font-inter)' }}>{isEn ? 'Color:' : 'Màu sắc:'}</span>
                        {PRESET_TAG_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setNewTagColor(c)}
                            style={{
                              width: '18px',
                              height: '18px',
                              borderRadius: '50%',
                              backgroundColor: c,
                              border: newTagColor === c ? '2px solid var(--color-text-primary)' : '1px solid rgba(0,0,0,0.1)',
                              cursor: 'pointer',
                            }}
                          />
                        ))}
                      </div>
                    </form>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: CHILDREN / DEPENDENTS */}
          {activeTab === 'children' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Self / own student record info */}
              {selfRel && (
                <div style={{ padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--color-border)', backgroundColor: 'var(--bg-surface-muted)', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <AvatarInitials name={selfRel.student.fullName} size={28} />
                  <div>
                    <div style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)' }}>{selfRel.student.fullName}</div>
                    <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-muted)' }}>{isEn ? 'Self (own booking account)' : 'Bản thân (tài khoản đặt lịch của khách)'}</div>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  {isEn ? `Children / Dependents (${children.length})` : `Học viên phụ thuộc (${children.length})`}
                </div>
                {canWrite && !isLinkingStudent && (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<UserPlus size={14} weight="bold" />}
                    onClick={() => setIsLinkingStudent(true)}
                  >
                    {isEn ? '+ Add Child' : '+ Thêm học viên'}
                  </Button>
                )}
              </div>

              {/* Add Child Form */}
              {isLinkingStudent && (
                <form
                  onSubmit={handleAddChildSubmit}
                  style={{
                    padding: '14px',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border)',
                    backgroundColor: 'var(--bg-surface-muted)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                      {isEn ? 'Add New Child / Dependent' : 'Thêm học viên phụ thuộc mới'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsLinkingStudent(false)}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--color-text-muted)' }}
                    >
                      <X size={14} />
                    </button>
                  </div>

                  {/* Full Name */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                      {isEn ? 'Full Name' : 'Họ và tên'} <span style={{ color: 'var(--state-danger-text)' }}>*</span>
                    </label>
                    <input
                      type="text"
                      value={childFullName}
                      onChange={(e) => setChildFullName(e.target.value)}
                      required
                      placeholder={isEn ? 'Child full name' : 'Tên đầy đủ của học viên'}
                      style={{ height: '34px', padding: '0 10px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px', fontFamily: 'var(--font-inter)', backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)', outline: 'none' }}
                    />
                  </div>

                  {/* Phone & DOB in 2 columns */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                        {isEn ? 'Phone' : 'Số điện thoại'}
                      </label>
                      <input
                        type="tel"
                        value={childPhone}
                        onChange={(e) => setChildPhone(e.target.value)}
                        placeholder="0901..."
                        style={{ height: '34px', padding: '0 10px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px', fontFamily: 'var(--font-inter)', backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)', outline: 'none' }}
                      />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                        {isEn ? 'Date of Birth' : 'Ngày sinh'}
                      </label>
                      <input
                        type="date"
                        value={childDob}
                        onChange={(e) => setChildDob(e.target.value)}
                        style={{ height: '34px', padding: '0 10px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px', fontFamily: 'var(--font-inter)', backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)', outline: 'none' }}
                      />
                    </div>
                  </div>

                  {/* Email & Gender */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                        Email
                      </label>
                      <input
                        type="email"
                        value={childEmail}
                        onChange={(e) => setChildEmail(e.target.value)}
                        placeholder="email@..."
                        style={{ height: '34px', padding: '0 10px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px', fontFamily: 'var(--font-inter)', backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)', outline: 'none' }}
                      />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                        {isEn ? 'Gender' : 'Giới tính'}
                      </label>
                      <select
                        value={childGender}
                        onChange={(e) => setChildGender(e.target.value)}
                        style={{ height: '34px', padding: '0 10px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px', fontFamily: 'var(--font-inter)', backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)' }}
                      >
                        <option value="">{isEn ? '-- Select --' : '-- Chọn --'}</option>
                        <option value="MALE">{isEn ? 'Male' : 'Nam'}</option>
                        <option value="FEMALE">{isEn ? 'Female' : 'Nữ'}</option>
                        <option value="OTHER">{isEn ? 'Other' : 'Khác'}</option>
                      </select>
                    </div>
                  </div>

                  {/* Relationship Type */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                      {isEn ? 'Relationship' : 'Mối quan hệ'} <span style={{ color: 'var(--state-danger-text)' }}>*</span>
                    </label>
                    <select
                      value={relationshipType}
                      onChange={(e) => setRelationshipType(e.target.value)}
                      style={{ height: '34px', padding: '0 10px', borderRadius: '6px', border: '1px solid var(--color-border)', fontSize: '13px', fontFamily: 'var(--font-inter)', backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)' }}
                    >
                      {relationshipOptions.filter(r => r.value !== 'SELF').map((rt) => (
                        <option key={rt.value} value={rt.value}>{rt.label}</option>
                      ))}
                    </select>
                  </div>

                  {/* Role Checkboxes */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '2px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontFamily: 'var(--font-inter)', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
                      <input type="checkbox" checked={isPrimaryContact} onChange={(e) => setIsPrimaryContact(e.target.checked)} />
                      {isEn ? 'Primary Contact' : 'Người liên hệ chính'}
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontFamily: 'var(--font-inter)', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
                      <input type="checkbox" checked={isFinancialContact} onChange={(e) => setIsFinancialContact(e.target.checked)} />
                      {isEn ? 'Financial / Tuition Contact' : 'Người thanh toán học phí'}
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontFamily: 'var(--font-inter)', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
                      <input type="checkbox" checked={isEmergencyContact} onChange={(e) => setIsEmergencyContact(e.target.checked)} />
                      {isEn ? 'Emergency Contact' : 'Liên hệ khẩn cấp'}
                    </label>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                    <Button type="button" variant="secondary" size="sm" onClick={() => setIsLinkingStudent(false)}>
                      {isEn ? 'Cancel' : 'Hủy'}
                    </Button>
                    <Button type="submit" variant="primary" size="sm" disabled={addChildMutation.isPending || !childFullName.trim()}>
                      {addChildMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Add Child' : 'Thêm học viên')}
                    </Button>
                  </div>
                </form>
              )}

              {/* Children List */}
              {children.length === 0 ? (
                <div style={{ padding: '32px 16px', textAlign: 'center', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '8px' }}>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-muted)' }}>
                    {isEn ? 'No children or dependents linked to this account yet.' : 'Chưa có học viên phụ thuộc nào được liên kết.'}
                  </div>
                  {canWrite && (
                    <div style={{ marginTop: '10px' }}>
                      <Button variant="secondary" size="sm" icon={<UserPlus size={13} />} onClick={() => setIsLinkingStudent(true)}>
                        {isEn ? 'Add first child' : 'Thêm học viên đầu tiên'}
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                children.map((rel) => (
                  <div
                    key={rel.id}
                    style={{
                      padding: '14px 16px',
                      borderRadius: '8px',
                      border: '1px solid var(--color-border)',
                      backgroundColor: 'var(--color-surface)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <AvatarInitials name={rel.student.fullName} size={32} />
                        <div>
                          <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                            {rel.student.fullName}
                          </div>
                          <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-muted)' }}>
                            {rel.student.phone || (isEn ? 'No phone' : 'Không có SĐT')}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <StatusBadge
                          status={rel.student.status}
                          size="sm"
                          label={rel.student.status === 'ACTIVE' ? (isEn ? 'Active' : 'Hoạt động') : (isEn ? 'Archived' : 'Lưu trữ')}
                        />
                        {canWrite && (
                          <button
                            onClick={() => unlinkStudentMutation.mutate(rel.id)}
                            style={{ border: 'none', background: 'transparent', color: 'var(--color-danger, #EF4444)', cursor: 'pointer', padding: '4px' }}
                            title={isEn ? 'Remove relationship' : 'Xóa liên kết'}
                          >
                            <Trash size={15} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', paddingTop: '8px', borderTop: '1px dashed var(--color-border)' }}>
                      <span style={{ fontSize: '11px', fontWeight: 600, padding: '2px 8px', borderRadius: '4px', backgroundColor: 'var(--brand-surface)', color: 'var(--brand-text)' }}>
                        {isEn ? 'Rel:' : 'Quan hệ:'} {relationshipOptions.find((r) => r.value === rel.relationshipType)?.label || rel.relationshipType}
                      </span>
                      {rel.isPrimaryContact && (
                        <span style={{ fontSize: '11px', fontWeight: 600, padding: '2px 8px', borderRadius: '4px', backgroundColor: 'var(--state-success-bg)', color: 'var(--state-success-text)' }}>
                          {isEn ? 'Primary Contact' : 'Liên hệ chính'}
                        </span>
                      )}
                      {rel.isFinancialContact && (
                        <span style={{ fontSize: '11px', fontWeight: 600, padding: '2px 8px', borderRadius: '4px', backgroundColor: 'var(--state-warning-bg)', color: 'var(--state-warning-text)' }}>
                          {isEn ? 'Financial Contact' : 'Thanh toán'}
                        </span>
                      )}
                      {rel.isEmergencyContact && (
                        <span style={{ fontSize: '11px', fontWeight: 600, padding: '2px 8px', borderRadius: '4px', backgroundColor: 'var(--state-danger-bg)', color: 'var(--state-danger-text)' }}>
                          {isEn ? 'Emergency Contact' : 'Khẩn cấp'}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 3: NOTES */}
          {activeTab === 'notes' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  {isEn ? `Profile Notes (${notes.length})` : `Ghi chú hồ sơ (${notes.length})`}
                </div>
                {canWrite && !isAddingNote && (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<Plus size={12} weight="bold" />}
                    onClick={() => setIsAddingNote(true)}
                  >
                    {isEn ? 'Add Note' : 'Thêm ghi chú'}
                  </Button>
                )}
              </div>

              {isAddingNote && (
                <form
                  onSubmit={handleCreateNote}
                  style={{
                    padding: '12px',
                    borderRadius: '8px',
                    border: '1px solid var(--color-border)',
                    backgroundColor: 'var(--bg-surface-muted)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <textarea
                    value={newNoteBody}
                    onChange={(e) => setNewNoteBody(e.target.value)}
                    placeholder={isEn ? 'Enter interaction notes with customer...' : 'Nhập nội dung ghi chú trao đổi với khách hàng...'}
                    rows={3}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--color-border)',
                      fontSize: '13px',
                      fontFamily: 'var(--font-inter)',
                      backgroundColor: 'var(--color-surface)',
                      color: 'var(--color-text-primary)',
                      resize: 'vertical',
                    }}
                  />
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontFamily: 'var(--font-inter)', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={newNoteSensitive}
                      onChange={(e) => setNewNoteSensitive(e.target.checked)}
                    />
                    {isEn ? 'Mark as internal / confidential (hidden from restricted staff)' : 'Đánh dấu là ghi chú nội bộ / nhạy cảm (Ẩn với nhân viên không đủ quyền)'}
                  </label>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                    <Button type="button" variant="secondary" size="sm" onClick={() => setIsAddingNote(false)}>
                      {isEn ? 'Cancel' : 'Hủy'}
                    </Button>
                    <Button type="submit" variant="primary" size="sm" disabled={addNoteMutation.isPending || !newNoteBody.trim()}>
                      {addNoteMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save Note' : 'Lưu ghi chú')}
                    </Button>
                  </div>
                </form>
              )}

              {notes.length === 0 ? (
                <div style={{ padding: '32px 16px', textAlign: 'center', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '8px' }}>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-muted)' }}>
                    {isEn ? 'No notes recorded for this customer yet.' : 'Chưa có ghi chú nào cho khách hàng này.'}
                  </div>
                </div>
              ) : (
                notes.map((note) => (
                  <div
                    key={note.id}
                    style={{
                      padding: '12px 14px',
                      borderRadius: '8px',
                      borderTop: '1px solid var(--color-border)',
                      borderRight: '1px solid var(--color-border)',
                      borderBottom: '1px solid var(--color-border)',
                      borderLeft: note.isSensitive ? '3px solid var(--state-danger-text)' : '3px solid var(--color-primary)',
                      backgroundColor: 'var(--color-surface)',
                    }}
                  >
                    <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-primary)', lineHeight: 1.5 }}>
                      {note.body}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', fontSize: '11px', color: 'var(--color-text-muted)', fontFamily: 'var(--font-inter)' }}>
                      <span>
                        {isEn ? 'Created by:' : 'Tạo bởi:'} <strong>{note.authorName}</strong>
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {note.isSensitive && (
                          <span style={{ color: 'var(--state-danger-text)', fontWeight: 600, backgroundColor: 'var(--state-danger-bg)', padding: '1px 5px', borderRadius: '3px' }}>
                            {isEn ? 'Internal' : 'Nội bộ'}
                          </span>
                        )}
                        <span>{new Date(note.createdAt).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}</span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 4: TIMELINE */}
          {activeTab === 'timeline' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                {isEn ? `Activity & Interaction Timeline (${timelineEvents.length})` : `Lịch sử tương tác & hoạt động (${timelineEvents.length})`}
              </div>

              {timelineEvents.length === 0 ? (
                <div style={{ padding: '32px 16px', textAlign: 'center', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '8px' }}>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-muted)' }}>
                    {isEn ? 'No timeline events recorded yet.' : 'Chưa có sự kiện nào được ghi nhận.'}
                  </div>
                </div>
              ) : (
                <div style={{ position: 'relative', paddingLeft: '18px', borderLeft: '2px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {timelineEvents.map((event) => {
                    const payload = (event.payload as Record<string, unknown>) || {}
                    return (
                      <div key={event.id} style={{ position: 'relative' }}>
                        <div
                          style={{
                            position: 'absolute',
                            left: '-24px',
                            top: '4px',
                            width: '10px',
                            height: '10px',
                            borderRadius: '50%',
                            backgroundColor: 'var(--color-primary)',
                            border: '2px solid var(--color-surface)',
                          }}
                        />
                        <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                          {(payload.title as string) || event.eventType}
                        </div>
                        {Boolean(payload.description) && (
                          <div style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                            {payload.description as string}
                          </div>
                        )}
                        <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-muted)', marginTop: '4px' }}>
                          {new Date(event.occurredAt).toLocaleString(isEn ? 'en-US' : 'vi-VN')}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Drawer Footer */}
        <div
          style={{
            padding: '14px 20px',
            borderTop: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-surface)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <Link
            href={`/customers/${currentCustomer.id}`}
            style={{
              fontFamily: 'var(--font-inter)',
              fontSize: '13px',
              fontWeight: 600,
              color: 'var(--color-primary)',
              textDecoration: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            {isEn ? 'Open Full Profile →' : 'Mở toàn trang chi tiết →'}
          </Link>
          <Button variant="secondary" size="sm" onClick={onClose}>
            {isEn ? 'Close' : 'Đóng'}
          </Button>
        </div>
      </aside>
    </>
  )
}
