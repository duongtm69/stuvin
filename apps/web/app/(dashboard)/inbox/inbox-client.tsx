'use client'

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import Image from 'next/image'
import {
  Tray,
  PaperPlaneTilt,
  LockKey,
  CheckCircle,
  Plus,
  EnvelopeSimple,
  ChatCircleDots,
  ArrowsClockwise,
  CaretDown,
  X,
  MagnifyingGlass,
  Check,
  ChatTeardropText,
  DeviceMobile,
  SlidersHorizontal,
  TextB,
  TextItalic,
  TextUnderline,
  TextStrikethrough,
  Quotes,
  Link as LinkIcon,
  Image as ImageIcon,
  Code as CodeIcon,
  ListBullets,
  TextHOne,
  TextHTwo,
  TextHThree,
  Eye,
  ArrowsOut,
  ArrowsIn,
  User as UserIcon,
  ArrowLeft,
  DotsThree,
  DotsThreeVertical,
  Megaphone,
  ArrowSquareOut,
  WarningCircle,
  Clock,
  Sparkle,
  Robot,
} from '@phosphor-icons/react'
import { AvatarInitials } from '@/components/ui/shared'
import { FeedbackModal } from '@/components/feedback/feedback-modal'
import { useLocale } from 'next-intl'
import { useRouter } from 'next/navigation'
import { authClient } from '@/lib/auth-client'
import { useEmailTestCommand } from '@/hooks/use-email-test-command'
import { sanitizeHtmlContent } from '@/lib/inbox-html'

// ─── Interfaces ────────────────────────────────────────────────
interface Participant {
  id: string
  participantType: 'CUSTOMER' | 'LEAD' | 'STAFF' | 'SYSTEM'
  participantId: string
  role: string
  status: string
}

interface MessageDelivery {
  id: string
  state: 'PENDING' | 'PROCESSING' | 'SENT' | 'DELIVERED' | 'FAILED' | 'UNKNOWN_RECONCILIATION_REQUIRED'
  attemptCount: number
  lastError?: string | null
  providerMessageId?: string | null
}

interface Message {
  id: string
  direction: 'INBOUND' | 'OUTBOUND' | 'INTERNAL'
  channel: 'IN_APP' | 'EMAIL' | 'SMS'
  purpose: 'SUPPORT' | 'TRANSACTIONAL' | 'INTERNAL'
  body: string
  bodyPreview: string
  senderType: string
  senderId?: string | null
  receivedAt: string
  redactedAt?: string | null
  redactionReason?: string | null
  delivery?: MessageDelivery | null
  metadata?: Record<string, unknown> | null
}

interface ConversationItem {
  id: string
  subjectType: 'CUSTOMER' | 'LEAD' | 'TEACHER' | 'SYSTEM'
  subjectId: string
  subjectName?: string
  subjectEmail?: string | null
  subjectPhone?: string | null
  channel: 'IN_APP' | 'EMAIL' | 'SMS'
  status: 'OPEN' | 'PENDING' | 'CLOSED' | 'ARCHIVED'
  assignedStaffProfileId?: string | null
  assignedStaffName?: string | null
  latestMessageAt?: string | null
  unreadCount?: number
  version: number
  participants?: Participant[]
  messages?: Message[]
  isSystem?: boolean
}

interface ConversationDetail extends ConversationItem {
  messages: Message[]
  participants: Participant[]
}

interface ContactOption {
  id: string
  fullName: string
  email: string | null
  phone: string | null
  type: 'CUSTOMER' | 'TEACHER' | 'LEAD'
}

interface StaffMember {
  id: string
  fullName: string
  email: string | null
  phone: string | null
  avatarUrl: string | null
}



// ─── Time formatter ─────────────────────────────────────────────
function formatRelativeTime(iso: string | null | undefined, isEn = false): string {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  const diffMs = now.getTime() - d.getTime()
  const diffMin = Math.floor(diffMs / 60000)
  if (diffMin < 1) return isEn ? 'Just now' : 'Vừa xong'
  if (diffMin < 60) return isEn ? `${diffMin}m` : `${diffMin}ph`
  const diffH = Math.floor(diffMin / 60)
  if (diffH < 24) return isEn ? `${diffH}h` : `${diffH}g`
  const diffD = Math.floor(diffH / 24)
  if (diffD < 7) return isEn ? `${diffD}d` : `${diffD}n`
  const diffW = Math.floor(diffD / 7)
  if (diffW < 5) return isEn ? `${diffW}w` : `${diffW}t`
  return d.toLocaleDateString(isEn ? 'en-US' : 'vi-VN', { day: '2-digit', month: '2-digit' })
}

// ─── System Announcement Item Interface ────────────────────────
interface SystemAnnouncementItem {
  id: string
  title: string
  summary: string | null
  body: string
  actionUrl: string | null
  actionLabel: string | null
  targetAudience: string
  status: string
  publishedAt: string
  authorName: string
}

// ─── Toolbar Button (with active state) ─────────────────────────
function ToolbarBtn({
  title,
  onClick,
  isActive = false,
  children,
}: {
  title: string
  onClick: () => void
  isActive?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => {
        e.preventDefault() // keep editor focus
        onClick()
      }}
      style={{
        background: isActive ? 'var(--brand-surface)' : 'none',
        border: isActive ? '1px solid var(--brand-primary)' : '1px solid transparent',
        padding: '4px 6px',
        borderRadius: '5px',
        cursor: 'pointer',
        color: isActive ? 'var(--brand-text)' : 'var(--text-muted)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transition: 'all 120ms ease',
      }}
    >
      {children}
    </button>
  )
}

// ─── WYSIWYG Toolbar ────────────────────────────────────────────
function RichToolbar({
  headingMenuRef,
  showHeadingMenu,
  setShowHeadingMenu,
  activeFormats,
}: {
  headingMenuRef: React.RefObject<HTMLDivElement>
  showHeadingMenu: boolean
  setShowHeadingMenu: (v: boolean) => void
  activeFormats: Set<string>
}) {
  const locale = useLocale()
  const isEn = locale === 'en'

  const exec = (cmd: string, val?: string) => {
    if (cmd === 'formatBlock' && val) {
      try {
        document.execCommand('formatBlock', false, `<${val}>`)
      } catch {
        document.execCommand('formatBlock', false, val)
      }
      return
    }
    document.execCommand(cmd, false, val)
  }

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '2px',
        padding: '6px 10px',
        backgroundColor: 'var(--color-surface-raised, #F8FAFC)',
        borderBottom: '1px solid var(--color-border, #E2E8F0)',
        flexWrap: 'wrap',
      }}
    >
      {/* Heading dropdown */}
      <div style={{ position: 'relative' }} ref={headingMenuRef}>
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault()
            setShowHeadingMenu(!showHeadingMenu)
          }}
          style={{
            background: 'none',
            border: '1px solid transparent',
            fontSize: '12px',
            fontWeight: 600,
            color: 'var(--text-secondary)',
            padding: '4px 6px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '2px',
            borderRadius: '5px',
          }}
        >
          Normal <CaretDown size={11} />
        </button>
        {showHeadingMenu && (
          <div
            style={{
              position: 'absolute',
              top: '100%',
              left: 0,
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-default)',
              borderRadius: '8px',
              boxShadow: '0 8px 20px rgba(0,0,0,0.1)',
              zIndex: 200,
              width: '150px',
              padding: '4px',
            }}
          >
            {[
              { label: 'Heading 1', cmd: 'h1', icon: <TextHOne size={14} /> },
              { label: 'Heading 2', cmd: 'h2', icon: <TextHTwo size={14} /> },
              { label: 'Heading 3', cmd: 'h3', icon: <TextHThree size={14} /> },
              { label: 'Normal', cmd: 'p', icon: null },
            ].map((item) => (
              <button
                key={item.cmd}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault()
                  exec('formatBlock', item.cmd)
                  setShowHeadingMenu(false)
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '7px 10px',
                  border: 'none',
                  background: 'none',
                  cursor: 'pointer',
                  fontSize: '12.5px',
                  color: 'var(--text-primary)',
                  borderRadius: '5px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div style={{ width: '1px', height: '16px', backgroundColor: 'var(--bg-surface-muted)', margin: '0 2px' }} />

      <ToolbarBtn title={isEn ? "Bold (Ctrl+B)" : "In đậm (Ctrl+B)"} isActive={activeFormats.has('bold')} onClick={() => exec('bold')}>
        <TextB size={14} weight="bold" />
      </ToolbarBtn>
      <ToolbarBtn title={isEn ? "Italic (Ctrl+I)" : "In nghiêng (Ctrl+I)"} isActive={activeFormats.has('italic')} onClick={() => exec('italic')}>
        <TextItalic size={14} />
      </ToolbarBtn>
      <ToolbarBtn title={isEn ? "Underline (Ctrl+U)" : "Gạch chân (Ctrl+U)"} isActive={activeFormats.has('underline')} onClick={() => exec('underline')}>
        <TextUnderline size={14} />
      </ToolbarBtn>
      <ToolbarBtn title={isEn ? "Strikethrough" : "Gạch ngang"} isActive={activeFormats.has('strikeThrough')} onClick={() => exec('strikeThrough')}>
        <TextStrikethrough size={14} />
      </ToolbarBtn>
      <ToolbarBtn title={isEn ? "Blockquote" : "Trích dẫn"} isActive={activeFormats.has('blockquote')} onClick={() => exec('formatBlock', 'blockquote')}>
        <Quotes size={14} />
      </ToolbarBtn>
      <ToolbarBtn title={isEn ? "Bullet list" : "Danh sách"} isActive={activeFormats.has('insertUnorderedList')} onClick={() => exec('insertUnorderedList')}>
        <ListBullets size={14} />
      </ToolbarBtn>

      <div style={{ width: '1px', height: '16px', backgroundColor: 'var(--bg-surface-muted)', margin: '0 2px' }} />

      <ToolbarBtn
        title={isEn ? "Insert link" : "Chèn liên kết"}
        isActive={false}
        onClick={() => {
          const sel = window.getSelection()
          const selectedText = sel?.toString() || ''
          const url = prompt(isEn ? 'Enter URL:' : 'Nhập URL:', 'https://')
          if (url) {
            if (selectedText) {
              exec('createLink', url)
            } else {
              const text = prompt(isEn ? 'Enter link text:' : 'Nhập văn bản liên kết:', url) || url
              document.execCommand(
                'insertHTML',
                false,
                `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`
              )
            }
          }
        }}
      >
        <LinkIcon size={14} />
      </ToolbarBtn>
      <ToolbarBtn
        title={isEn ? "Insert image" : "Chèn hình ảnh"}
        isActive={false}
        onClick={() => {
          const url = prompt(isEn ? 'Enter image URL:' : 'Nhập URL ảnh:', 'https://')
          if (url) exec('insertImage', url)
        }}
      >
        <ImageIcon size={14} />
      </ToolbarBtn>
      <ToolbarBtn title={isEn ? "Code block" : "Khối code"} isActive={activeFormats.has('pre')} onClick={() => exec('formatBlock', 'pre')}>
        <CodeIcon size={14} />
      </ToolbarBtn>
    </div>
  )
}

// ─── Main Component ─────────────────────────────────────────────
export function InboxClient() {
  const router = useRouter()
  const locale = useLocale()
  const isEn = locale === 'en'
  const { send: submitTestEmail, sending: sendingTestEmail, ready: emailActorReady } = useEmailTestCommand()

  const [activeTab, setActiveTab] = useState<'ALL' | 'INSTRUCTORS'>('ALL')
  const [conversations, setConversations] = useState<ConversationItem[]>([])
  const [activeId, setActiveId] = useState<string | null>('system_stuvin_announcements')
  const [activeConv, setActiveConv] = useState<ConversationDetail | null>(null)
  const [systemAnnouncements, setSystemAnnouncements] = useState<SystemAnnouncementItem[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [toastTone, setToastTone] = useState<'success' | 'info' | 'error'>('success')
  const [loading, setLoading] = useState(false)

  // Mobile: show left panel or right panel
  const [mobileView, setMobileView] = useState<'list' | 'thread'>('list')
  const [hoveredConvId, setHoveredConvId] = useState<string | null>(null)
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null)

  // Filter & Sort
  const [showFilterPopover, setShowFilterPopover] = useState(false)
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest' | 'unread'>('newest')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'PENDING' | 'CLOSED' | 'ARCHIVED'>('ALL')
  const filterPopoverRef = useRef<HTMLDivElement>(null)

  // Thread channel filter
  const [threadChannelFilter, setThreadChannelFilter] = useState<'ALL' | 'EMAIL' | 'SMS' | 'IN_APP'>('ALL')

  // Detail drawer & thread more menu
  const [showDetailDrawer, setShowDetailDrawer] = useState(false)
  const [showThreadMoreMenu, setShowThreadMoreMenu] = useState(false)
  const threadMoreMenuRef = useRef<HTMLDivElement>(null!)

  const { data: sessionData } = authClient.useSession()
  const [studioOwnerEmail, setStudioOwnerEmail] = useState('')

  // Composer
  const [isComposerExpanded, setIsComposerExpanded] = useState(false)
  const [composerChannel, setComposerChannel] = useState<'EMAIL' | 'SMS' | 'IN_APP'>('EMAIL')
  const [composerSubject, setComposerSubject] = useState('')
  const [composerReplyTo, setComposerReplyTo] = useState('')
  const [composerSendCopy, setComposerSendCopy] = useState(false)
  const [composerMode, setComposerMode] = useState<'REPLY' | 'INTERNAL'>('REPLY')
  const [sending, setSending] = useState(false)
  const [plainMessageBody, setPlainMessageBody] = useState('')
  const editorRef = useRef<HTMLDivElement>(null)
  const [composerActiveFormats, setComposerActiveFormats] = useState<Set<string>>(new Set())
  const [showComposerHeadingMenu, setShowComposerHeadingMenu] = useState(false)
  const composerHeadingRef = useRef<HTMLDivElement>(null!)

  // Modal heading
  const [showModalHeadingMenu, setShowModalHeadingMenu] = useState(false)
  const modalHeadingRef = useRef<HTMLDivElement>(null!)
  const [modalActiveFormats, setModalActiveFormats] = useState<Set<string>>(new Set())

  // Assign staff
  const [showAssignDropdown, setShowAssignDropdown] = useState(false)
  const assignDropdownRef = useRef<HTMLDivElement>(null!)
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([])

  // Contacts
  const [contacts, setContacts] = useState<ContactOption[]>([])
  const [teachers, setTeachers] = useState<ContactOption[]>([])

  const resolveSubjectName = useCallback((subjectId?: string, currentName?: string) => {
    if (currentName && !currentName.startsWith('cp_') && !currentName.startsWith('usr_') && !currentName.startsWith('cust_')) {
      return currentName
    }
    if (!subjectId) return currentName || ''
    const contact = contacts.find((c) => c.id === subjectId)
    if (contact?.fullName) return contact.fullName
    const teacher = teachers.find((t) => t.id === subjectId)
    if (teacher?.fullName) return teacher.fullName
    return currentName || subjectId
  }, [contacts, teachers])

  // Group message modal
  const [showGroupModal, setShowGroupModal] = useState(false)
  const [selectedContacts, setSelectedContacts] = useState<ContactOption[]>([])
  const [sendToAll, setSendToAll] = useState(false)
  const [modalChannel, setModalChannel] = useState<'EMAIL' | 'SMS' | 'IN_APP'>('EMAIL')
  const [modalReplyToEmail, setModalReplyToEmail] = useState('')
  const [modalSubject, setModalSubject] = useState('')
  const [modalSendCopy, setModalSendCopy] = useState(false)
  const [contactSearchInput, setContactSearchInput] = useState('')
  const [isDropdownOpen, setIsDropdownOpen] = useState(false)
  const [modalSending, setModalSending] = useState(false)
  const [modalPlainBody, setModalPlainBody] = useState('')
  const modalEditorRef = useRef<HTMLDivElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null!)

  // Feedback modal
  const [showFeedbackModal, setShowFeedbackModal] = useState(false)

  // Channels logic: E-mail, SMS, In-App
  const isInstructorMode = activeTab === 'INSTRUCTORS' || activeConv?.subjectType === 'TEACHER'
  const availableComposerChannels = isInstructorMode ? (['EMAIL', 'SMS'] as const) : (['EMAIL', 'SMS', 'IN_APP'] as const)
  const availableModalChannels = activeTab === 'INSTRUCTORS' ? (['EMAIL', 'SMS'] as const) : (['EMAIL', 'SMS', 'IN_APP'] as const)

  // ─── Track active formats for toolbar highlight ───────────────
  const updateActiveFormats = useCallback(() => {
    const formats = new Set<string>()
    const cmds = ['bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList']
    cmds.forEach((cmd) => {
      try {
        if (document.queryCommandState(cmd)) formats.add(cmd)
      } catch { /* ignore */ }
    })
    // Check blockquote / pre
    const sel = window.getSelection()
    if (sel && sel.rangeCount > 0) {
      let node: Node | null = sel.getRangeAt(0).startContainer
      while (node && node !== document.body) {
        const tag = (node as Element).tagName?.toLowerCase()
        if (tag === 'blockquote') formats.add('blockquote')
        if (tag === 'pre') formats.add('pre')
        node = node.parentNode
      }
    }
    return formats
  }, [])

  // ─── Load contacts, teachers & staff members ──────────────────
  const loadContacts = useCallback(async () => {
    try {
      const [custRes, teachRes, staffRes] = await Promise.all([
        fetch('/api/customers?pageSize=200').then((r) => (r.ok ? r.json() : { items: [] })),
        fetch('/api/teachers?pageSize=100').then((r) => (r.ok ? r.json() : { data: [] })),
        fetch('/api/inbox/staff').then((r) => (r.ok ? r.json() : { staff: [] })),
      ])
      setContacts(
        (custRes.items || []).map((c: { id: string; fullName?: string | null; email?: string | null; phone?: string | null }) => ({
          id: c.id,
          fullName: c.fullName || (isEn ? 'Customer' : 'Khách hàng'),
          email: c.email || null,
          phone: c.phone || null,
          type: 'CUSTOMER' as const,
        }))
      )
      setTeachers(
        (teachRes.data || []).map((t: { id: string; fullName?: string | null; email?: string | null; phone?: string | null }) => ({
          id: t.id,
          fullName: t.fullName || (isEn ? 'Instructor' : 'Giáo viên'),
          email: t.email || null,
          phone: t.phone || null,
          type: 'TEACHER' as const,
        }))
      )
      setStaffMembers(
        (staffRes.staff || []).map((s: { id: string; fullName: string; email?: string | null; phone?: string | null; avatarUrl?: string | null }) => ({
          id: s.id,
          fullName: s.fullName,
          email: s.email || null,
          phone: s.phone || null,
          avatarUrl: s.avatarUrl || null,
        }))
      )
    } catch { /* ignore */ }
  }, [isEn])

  useEffect(() => { loadContacts() }, [loadContacts])

  // Prefill Reply-To email from studio owner or logged-in user
  useEffect(() => {
    const email = studioOwnerEmail || sessionData?.user?.email
    if (email) {
      setComposerReplyTo((prev) => prev || email)
      setModalReplyToEmail((prev) => prev || email)
    }
  }, [studioOwnerEmail, sessionData])

  // ─── Close popups on outside click ───────────────────────────
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) setIsDropdownOpen(false)
      if (filterPopoverRef.current && !filterPopoverRef.current.contains(e.target as Node)) setShowFilterPopover(false)
      if (modalHeadingRef.current && !modalHeadingRef.current.contains(e.target as Node)) setShowModalHeadingMenu(false)
      if (composerHeadingRef.current && !composerHeadingRef.current.contains(e.target as Node)) setShowComposerHeadingMenu(false)
      if (assignDropdownRef.current && !assignDropdownRef.current.contains(e.target as Node)) setShowAssignDropdown(false)
      if (threadMoreMenuRef.current && !threadMoreMenuRef.current.contains(e.target as Node)) setShowThreadMoreMenu(false)
      if (!(e.target as HTMLElement).closest?.('.conv-action-menu-container')) setOpenActionMenuId(null)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // ─── Dynamic STUVIN System Conversation from DB ──────────────
  const systemConversation: ConversationDetail = useMemo(() => {
    const messages: Message[] = systemAnnouncements.map((a) => {
      const actionHtml = a.actionUrl
        ? `<br/><br/><a href="${a.actionUrl}" target="_blank" rel="noreferrer" style="display:inline-block;padding:8px 16px;background-color:#4F46E5;color:#ffffff;border-radius:6px;text-decoration:none;font-weight:600;font-size:13px;">${a.actionLabel || (isEn ? 'Learn more →' : 'Xem chi tiết →')}</a>`
        : ''
      return {
        id: a.id,
        direction: 'INBOUND',
        channel: 'IN_APP',
        purpose: 'TRANSACTIONAL',
        body: `<strong>${a.title}</strong><br/><br/>${a.body}${actionHtml}`,
        bodyPreview: a.summary || a.title,
        senderType: 'SYSTEM',
        receivedAt: a.publishedAt,
      }
    })

    const latest = systemAnnouncements[0]
    return {
      id: 'system_stuvin_announcements',
      subjectType: 'SYSTEM',
      subjectId: 'stuvin_official',
      subjectName: 'STUVIN',
      subjectEmail: 'support@stuvin.com',
      subjectPhone: null,
      channel: 'IN_APP',
      status: 'OPEN',
      latestMessageAt: latest?.publishedAt || null,
      unreadCount: 0,
      version: 1,
      isSystem: true,
      participants: [{ id: 'p_sys', participantType: 'SYSTEM', participantId: 'stuvin_team', role: 'SYSTEM', status: 'ACTIVE' }],
      messages,
    }
  }, [systemAnnouncements, isEn])

  // ─── Fetch conversations list ─────────────────────────────────
  const fetchConversations = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [convRes, annRes] = await Promise.all([
        fetch('/api/inbox/conversations?limit=50'),
        fetch('/api/inbox/announcements').catch(() => null),
      ])
      if (!convRes.ok) throw new Error((await convRes.json().catch(() => ({}))).error || (isEn ? 'Unable to load inbox' : 'Không thể tải hộp thư'))
      const json = await convRes.json()
      const items: ConversationItem[] = json.items || []
      if (json.ownerEmail) {
        setStudioOwnerEmail(json.ownerEmail)
        setComposerReplyTo((prev) => prev || json.ownerEmail)
        setModalReplyToEmail((prev) => prev || json.ownerEmail)
      }

      let loadedAnnouncements: SystemAnnouncementItem[] = []
      if (annRes?.ok) {
        const annJson = await annRes.json()
        loadedAnnouncements = annJson.announcements || []
        setSystemAnnouncements(loadedAnnouncements)
      }

      const latestAnn = loadedAnnouncements[0]
      const sysItem: ConversationItem = {
        id: 'system_stuvin_announcements',
        subjectType: 'SYSTEM',
        subjectId: 'stuvin_official',
        subjectName: 'STUVIN',
        subjectEmail: 'support@stuvin.com',
        channel: 'IN_APP',
        status: 'OPEN',
        latestMessageAt: latestAnn?.publishedAt || null,
        unreadCount: 0,
        version: 1,
        isSystem: true,
        messages: loadedAnnouncements.map((a) => ({
          id: a.id,
          direction: 'INBOUND',
          channel: 'IN_APP',
          purpose: 'TRANSACTIONAL',
          body: `<strong>${a.title}</strong><br/><br/>${a.body}`,
          bodyPreview: a.summary || a.title,
          senderType: 'SYSTEM',
          receivedAt: a.publishedAt,
        })),
      }
      setConversations([sysItem, ...items])
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [isEn])

  // ─── Fetch conversation detail ────────────────────────────────
  const fetchConversationDetail = useCallback(async (id: string) => {
    if (id === 'system_stuvin_announcements') {
      setActiveConv(systemConversation)
      return
    }
    try {
      const res = await fetch(`/api/inbox/conversations/${id}`)
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || (isEn ? 'Unable to load details' : 'Không thể tải chi tiết'))
      const json: ConversationDetail = await res.json()
      setActiveConv(json)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [isEn, systemConversation])

  useEffect(() => { fetchConversations() }, [fetchConversations])

  useEffect(() => {
    if (activeId) fetchConversationDetail(activeId)
    else setActiveConv(null)
  }, [activeId, fetchConversationDetail])

  // ─── Sync unread count to AppShellClient sidebar ─────────────
  useEffect(() => {
    const unreadTotal = conversations.filter((c) => !c.isSystem && (c.unreadCount || 0) > 0).length
    window.dispatchEvent(
      new CustomEvent('stuvin:inbox-unread-update', {
        detail: { unreadCount: unreadTotal },
      })
    )
  }, [conversations])

  // ─── Filtered + sorted conversation list ─────────────────────
  const filteredConversations = useMemo(() => {
    let list = [...conversations]

    if (activeTab === 'INSTRUCTORS') {
      const teacherIds = new Set(teachers.map((t) => t.id))
      list = list.filter((c) => !c.isSystem && (c.subjectType === 'TEACHER' || teacherIds.has(c.subjectId)))
    }

    if (statusFilter !== 'ALL') {
      list = list.filter((c) => c.isSystem || c.status === statusFilter)
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      list = list.filter((c) => {
        return (
          c.subjectName?.toLowerCase().includes(q) ||
          c.subjectEmail?.toLowerCase().includes(q) ||
          c.subjectId.toLowerCase().includes(q) ||
          c.messages?.some((m) => m.body.toLowerCase().includes(q))
        )
      })
    }

    list.sort((a, b) => {
      if (a.isSystem) return -1
      if (b.isSystem) return 1
      if (sortOrder === 'newest') {
        return new Date(b.latestMessageAt || 0).getTime() - new Date(a.latestMessageAt || 0).getTime()
      }
      if (sortOrder === 'oldest') {
        return new Date(a.latestMessageAt || 0).getTime() - new Date(b.latestMessageAt || 0).getTime()
      }
      if (sortOrder === 'unread') {
        return (b.unreadCount || 0) - (a.unreadCount || 0)
      }
      return 0
    })

    return list
  }, [conversations, activeTab, statusFilter, searchQuery, sortOrder, teachers])

  const activeThreadMessages = useMemo(() => {
    if (!activeConv?.messages) return []
    if (threadChannelFilter === 'ALL') return activeConv.messages
    return activeConv.messages.filter((m) => m.channel === threadChannelFilter)
  }, [activeConv, threadChannelFilter])

  const targetList = useMemo(() => {
    return activeTab === 'INSTRUCTORS' ? teachers : contacts
  }, [activeTab, teachers, contacts])

  const filteredDropdownContacts = useMemo(() => {
    if (!contactSearchInput.trim()) return targetList.slice(0, 30)
    const q = contactSearchInput.toLowerCase()
    return targetList.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        (c.email && c.email.toLowerCase().includes(q)) ||
        (c.phone && c.phone.toLowerCase().includes(q))
    ).slice(0, 30)
  }, [targetList, contactSearchInput])

  // ─── Handle Tab Switch ────────────────────────────────────────
  const handleTabChange = (tab: 'ALL' | 'INSTRUCTORS') => {
    setActiveTab(tab)
    setSelectedContacts([])
    setSendToAll(false)
    if (tab === 'INSTRUCTORS') {
      if (composerChannel === 'IN_APP') setComposerChannel('EMAIL')
      if (modalChannel === 'IN_APP') setModalChannel('EMAIL')
      const teacherIds = new Set(teachers.map((t) => t.id))
      const firstTeacherConv = conversations.find(
        (c) => !c.isSystem && (c.subjectType === 'TEACHER' || teacherIds.has(c.subjectId))
      )
      if (firstTeacherConv) {
        setActiveId(firstTeacherConv.id)
      } else {
        setActiveId(null)
        setActiveConv(null)
      }
    } else {
      if (!activeId) {
        setActiveId('system_stuvin_announcements')
        setActiveConv(systemConversation)
      }
    }
  }

  // ─── Send reply ───────────────────────────────────────────────
  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault()
    const isEmail = composerChannel === 'EMAIL'
    const content = isEmail ? (editorRef.current?.innerHTML || '') : plainMessageBody.trim()
    const plainText = isEmail ? (editorRef.current?.innerText.trim() || '') : plainMessageBody.trim()
    if (!activeConv || !plainText || sending || activeConv.isSystem) return

    setSending(true)
    setError(null)
    try {
      const body = (isEmail && composerSubject) ? `<strong>${composerSubject}</strong><br/><br/>${content}` : content
      const res = await fetch(`/api/inbox/conversations/${activeConv.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          direction: composerMode === 'INTERNAL' ? 'INTERNAL' : 'OUTBOUND',
          channel: composerChannel,
          purpose: composerMode === 'INTERNAL' ? 'INTERNAL' : 'SUPPORT',
          body,
          idempotencyKey: `msg_${activeConv.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || (isEn ? 'Unable to send message' : 'Không thể gửi tin nhắn'))
      if (editorRef.current) editorRef.current.innerHTML = ''
      setPlainMessageBody('')
      setComposerSubject('')
      setIsComposerExpanded(false)
      await Promise.all([fetchConversationDetail(activeConv.id), fetchConversations()])
      router.refresh()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  // ─── AI Assistant suggestion ──────────────────────────────────
  const [aiSuggesting, setAiSuggesting] = useState(false)
  const [aiSuggestionAvailable, setAiSuggestionAvailable] = useState(false)
  useEffect(() => {
    let active = true
    fetch('/api/inbox/settings')
      .then(async (response) => response.ok ? response.json() : null)
      .then((body) => { if (active) setAiSuggestionAvailable(body?.data?.aiSuggestionAvailable === true) })
      .catch(() => { if (active) setAiSuggestionAvailable(false) })
    return () => { active = false }
  }, [])
  const handleAiSuggest = async () => {
    if (!activeConv?.id || !aiSuggestionAvailable) return
    setAiSuggesting(true)
    try {
      const res = await fetch(`/api/inbox/conversations/${activeConv.id}/ai-suggest`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed to generate AI suggestion')
      if (json.data?.suggestedReply) {
        setPlainMessageBody(json.data.suggestedReply)
        if (editorRef.current) {
          editorRef.current.innerText = json.data.suggestedReply
        }
      }
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : String(err))
    } finally {
      setAiSuggesting(false)
    }
  }

  // ─── Send group message ───────────────────────────────────────
  const handleSendGroupMessage = async (e: React.FormEvent) => {
    e.preventDefault()
    const isEmail = modalChannel === 'EMAIL'
    const content = isEmail ? (modalEditorRef.current?.innerHTML || '') : modalPlainBody.trim()
    const plainText = isEmail ? (modalEditorRef.current?.innerText.trim() || '') : modalPlainBody.trim()
    if (!plainText || modalSending) return

    const isInstructors = activeTab === 'INSTRUCTORS'
    const targets = sendToAll ? (isInstructors ? teachers : contacts) : selectedContacts
    if (targets.length === 0) {
      setError(isEn ? 'Please select at least one recipient.' : 'Vui lòng chọn ít nhất một người nhận.')
      return
    }

    setModalSending(true)
    setError(null)
    try {
      let lastCreatedId: string | null = null
      for (const target of targets) {
        const subType = isInstructors ? 'TEACHER' : (target.type === 'CUSTOMER' ? 'CUSTOMER' : 'LEAD')
        let convId: string | null = null

        // Check if there is already an existing open conversation for this target
        const existingConv = conversations.find(
          (c) => !c.isSystem && (c.subjectType === subType || (subType === 'TEACHER' && teachers.some((t) => t.id === c.subjectId))) && c.subjectId === target.id
        )

        if (existingConv) {
          convId = existingConv.id
        } else {
          const createRes = await fetch('/api/inbox/conversations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              subjectType: subType,
              subjectId: target.id,
              channel: modalChannel,
            }),
          })
          if (!createRes.ok) {
            const errJson = await createRes.json().catch(() => ({}))
            throw new Error(errJson.error || (isEn ? 'Failed to create conversation' : 'Không thể tạo cuộc hội thoại'))
          }
          const conv = await createRes.json()
          convId = conv.id
        }

        if (convId) {
          lastCreatedId = convId
          const msgRes = await fetch(`/api/inbox/conversations/${convId}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              direction: 'OUTBOUND',
              channel: modalChannel,
              purpose: 'SUPPORT',
              body: (isEmail && modalSubject) ? `<strong>${modalSubject}</strong><br/><br/>${content}` : content,
              idempotencyKey: `bulk_${convId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            }),
          })
          if (!msgRes.ok) {
            const errJson = await msgRes.json().catch(() => ({}))
            throw new Error(errJson.error || (isEn ? 'Failed to send message' : 'Không thể gửi tin nhắn'))
          }
        }
      }
      setShowGroupModal(false)
      setSelectedContacts([])
      setSendToAll(false)
      setModalSubject('')
      setModalPlainBody('')
      if (modalEditorRef.current) modalEditorRef.current.innerHTML = ''
      showToast(isEn ? `Successfully sent to ${targets.length} recipients!` : `Đã gửi thành công đến ${targets.length} người nhận!`)
      await fetchConversations()
      if (lastCreatedId) {
        setActiveId(lastCreatedId)
        fetchConversationDetail(lastCreatedId)
        setMobileView('thread')
      }
      router.refresh()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setModalSending(false)
    }
  }

  const showToast = (msg: string, tone: 'success' | 'info' | 'error' = 'success') => {
    setToastTone(tone)
    setToastMessage(msg)
    setTimeout(() => setToastMessage(null), 4000)
  }

  const handleSendTestEmail = async (email: string) => {
    if (!email) {
      showToast(isEn ? 'Please provide a valid email address.' : 'Vui lòng cung cấp địa chỉ email hợp lệ.')
      return
    }
    try {
      const receipt = await submitTestEmail({
        recipientEmail: email,
        subject: isEn ? '[STUVIN Test] Email connection test' : '[STUVIN Test] Kiểm tra kết nối email',
        bodyHtml: `<p>${isEn ? 'This is an email connection test from STUVIN.' : 'Đây là email kiểm tra kết nối từ STUVIN.'}</p>`,
      })
      if (receipt) showToast(receipt.message, receipt.success ? 'success' : ['PENDING', 'PROCESSING', 'UNKNOWN'].includes(receipt.status) ? 'info' : 'error')
    } catch (error: unknown) {
      showToast(error instanceof Error ? error.message : (isEn ? 'Unable to process email request.' : 'Không thể xử lý yêu cầu email.'), 'error')
    }
  }

  const handleAssignStaff = async (staffId: string | null) => {
    if (!activeConv || activeConv.isSystem) return
    try {
      const res = await fetch(`/api/inbox/conversations/${activeConv.id}/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staffProfileId: staffId,
          expectedVersion: activeConv.version || 1,
        }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || (isEn ? 'Unable to assign staff' : 'Không thể phân công'))
      setShowAssignDropdown(false)
      showToast(staffId ? (isEn ? 'Assigned staff member!' : 'Đã phân công nhân sự!') : (isEn ? 'Unassigned staff member!' : 'Đã bỏ phân công'))
      await Promise.all([fetchConversationDetail(activeConv.id), fetchConversations()])
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleUpdateStatus = async (newStatus: 'OPEN' | 'PENDING' | 'CLOSED' | 'ARCHIVED') => {
    if (!activeConv || activeConv.isSystem) return
    try {
      const res = await fetch(`/api/inbox/conversations/${activeConv.id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: newStatus,
          expectedVersion: activeConv.version || 1,
        }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || (isEn ? 'Unable to update status' : 'Không thể cập nhật trạng thái'))
      showToast(isEn ? 'Updated status!' : 'Đã cập nhật trạng thái!')
      await Promise.all([fetchConversationDetail(activeConv.id), fetchConversations()])
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleRefresh = async () => {
    await Promise.all([
      fetchConversations(),
      activeId ? fetchConversationDetail(activeId) : Promise.resolve(),
    ])
    showToast(isEn ? 'Inbox refreshed' : 'Đã làm mới hộp thư')
  }

  const handleMarkAsRead = async (e: React.MouseEvent, conversationId: string) => {
    e.stopPropagation()
    setOpenActionMenuId(null)
    setConversations((prev) =>
      prev.map((c) => (c.id === conversationId ? { ...c, unreadCount: 0 } : c))
    )
    if (activeConv && activeConv.id === conversationId) {
      setActiveConv((prev) => (prev ? { ...prev, unreadCount: 0 } : null))
    }
    try {
      await fetch(`/api/inbox/conversations/${conversationId}/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      router.refresh()
    } catch { /* ignore */ }
  }

  const handleMarkAsUnread = async (e: React.MouseEvent, conversationId: string) => {
    e.stopPropagation()
    setOpenActionMenuId(null)
    setConversations((prev) =>
      prev.map((c) => (c.id === conversationId ? { ...c, unreadCount: 1 } : c))
    )
    if (activeConv && activeConv.id === conversationId) {
      setActiveConv((prev) => (prev ? { ...prev, unreadCount: 1 } : null))
    }
    try {
      await fetch(`/api/inbox/conversations/${conversationId}/read`, {
        method: 'DELETE',
      })
      router.refresh()
    } catch { /* ignore */ }
  }

  const handleSelectConversation = (id: string) => {
    const targetConv = conversations.find((conversation) => conversation.id === id)
    setActiveId(id)
    setMobileView('thread')
    setIsComposerExpanded(false)
    setThreadChannelFilter('ALL')
    if (targetConv?.channel === 'IN_APP') {
      setComposerChannel('IN_APP')
    } else if (targetConv?.channel === 'SMS') {
      setComposerChannel('SMS')
    } else {
      setComposerChannel('EMAIL')
    }
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, unreadCount: 0 } : c))
    )
    if (id !== 'system_stuvin_announcements') {
      fetch(`/api/inbox/conversations/${id}/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }).then(() => router.refresh()).catch(() => {})
    }
  }

  const activeFilterCount = (statusFilter !== 'ALL' ? 1 : 0) + (sortOrder !== 'newest' ? 1 : 0)

  // ─── Channel selector style ───────────────────────────────────
  const chanBtnStyle = (active: boolean): React.CSSProperties => ({
    padding: '5px 11px',
    borderRadius: '6px',
    border: '1px solid',
    borderColor: active ? 'var(--brand-primary)' : 'var(--border-strong)',
    boxShadow: active ? '0 0 0 1px #4F46E5 inset' : 'none',
    backgroundColor: active ? 'var(--brand-surface)' : 'var(--bg-surface)',
    color: active ? 'var(--brand-text)' : 'var(--text-muted)',
    fontSize: '12.5px',
    fontWeight: 600,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: '5px',
    transition: 'background-color 120ms ease, color 120ms ease, border-color 120ms ease',
  })

  // ─── Render ───────────────────────────────────────────────────
  return (
    <>
      <style>{`
        .inbox-toast { top: 20px; right: 24px; max-width: calc(100vw - 32px); }
        @media (max-width: 768px) {
          .inbox-toast { top: calc(72px + env(safe-area-inset-top, 0px)); left: 16px; right: 16px; }
          .inbox-list-pane {
            display: ${mobileView === 'thread' ? 'none' : 'flex'} !important;
            width: 100% !important;
            border-right: none !important;
          }
          .inbox-thread-pane {
            display: ${mobileView === 'list' ? 'none' : 'flex'} !important;
            width: 100% !important;
          }
          .inbox-mobile-back-btn {
            display: flex !important;
          }
          .inbox-detail-drawer { display: none !important; }
        }
        @media (min-width: 769px) {
          .inbox-list-pane {
            display: flex !important;
            width: 320px !important;
            flex-shrink: 0 !important;
            border-right: 1px solid var(--color-border, #E2E8F0) !important;
          }
          .inbox-thread-pane {
            display: flex !important;
            flex: 1 !important;
          }
          .inbox-mobile-back-btn {
            display: none !important;
          }
        }
        .inbox-toolbar-btn:hover { background: var(--bg-surface-hover) !important; color: var(--text-primary) !important; }
        .conv-item:hover { background: var(--bg-surface-hover) !important; }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes fadeInUp {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .inbox-editor:empty:before {
          content: attr(data-placeholder);
          color: var(--text-muted);
          pointer-events: none;
        }
        .inbox-editor h1 {
          font-size: 1.5rem !important;
          font-weight: 700 !important;
          margin: 0.5rem 0 !important;
          color: var(--text-primary) !important;
          line-height: 1.3 !important;
        }
        .inbox-editor h2 {
          font-size: 1.25rem !important;
          font-weight: 700 !important;
          margin: 0.4rem 0 !important;
          color: var(--text-primary) !important;
          line-height: 1.3 !important;
        }
        .inbox-editor h3 {
          font-size: 1.1rem !important;
          font-weight: 600 !important;
          margin: 0.3rem 0 !important;
          color: var(--text-primary) !important;
          line-height: 1.3 !important;
        }
        .inbox-editor p {
          margin: 0.25rem 0 !important;
        }
        .inbox-editor blockquote {
          border-left: 3px solid var(--border-strong);
          margin: 4px 0;
          padding-left: 12px;
          color: var(--text-muted);
        }
        .inbox-editor pre {
          background: var(--bg-surface-muted);
          border: 1px solid var(--border-default);
          border-radius: 6px;
          padding: 8px 12px;
          font-family: monospace;
          font-size: 13px;
          overflow-x: auto;
        }
        .inbox-editor a { color: var(--brand-text); text-decoration: underline; }
        .inbox-editor img { max-width: 100%; border-radius: 4px; margin: 4px 0; }
        .inbox-editor ul { padding-left: 20px; }
      `}</style>

      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', position: 'relative' }}>

        {/* ── Top Tabs ─────────────────────────────────────────── */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: '24px',
          borderBottom: '1px solid var(--color-border, #E2E8F0)',
          paddingBottom: '12px', marginBottom: '16px',
        }}>
          {(['ALL', 'INSTRUCTORS'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => handleTabChange(tab)}
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                fontSize: '14.5px',
                fontWeight: activeTab === tab ? 700 : 500,
                color: activeTab === tab ? 'var(--text-primary)' : 'var(--text-muted)',
                position: 'relative', padding: '4px 0',
              }}
            >
              {tab === 'ALL' ? (isEn ? 'All' : 'Tất cả') : (isEn ? 'Instructors' : 'Giáo viên')}
              {activeTab === tab && (
                <div style={{
                  position: 'absolute', bottom: '-13px', left: 0, right: 0,
                  height: '2.5px', backgroundColor: '#4F46E5', borderRadius: '2px',
                }} />
              )}
            </button>
          ))}
        </div>

        {/* ── Toast ────────────────────────────────────────────── */}
        {toastMessage && (
          <div className="inbox-toast" role="status" aria-live="polite" style={{
            position: 'fixed', zIndex: 999999,
            backgroundColor: toastTone === 'success' ? '#10B981' : toastTone === 'info' ? '#B45309' : '#DC2626', color: '#fff', padding: '12px 20px',
            borderRadius: '10px', fontSize: '13.5px', fontWeight: 600,
            boxShadow: '0 8px 24px rgba(0,0,0,0.15)',
            display: 'flex', alignItems: 'center', gap: '8px',
            animation: 'fadeInUp 200ms ease',
          }}>
            {toastTone === 'success' ? <CheckCircle size={18} weight="fill" /> : <WarningCircle size={18} />}
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{toastMessage}</span>
          </div>
        )}

        {/* ── Error Banner ─────────────────────────────────────── */}
        {error && (
          <div style={{
            padding: '8px 16px', marginBottom: '10px',
            backgroundColor: 'var(--state-danger-bg)', border: '1px solid var(--state-danger-border)',
            borderRadius: '8px', color: 'var(--state-danger-text)', fontSize: '12.5px',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}>
            <span>{error}</span>
            <button onClick={() => setError(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--state-danger-text)', fontWeight: 700, fontSize: '16px' }}>✕</button>
          </div>
        )}

        {/* ── Main Workspace ───────────────────────────────────── */}
        <div style={{
          display: 'flex', flex: 1, minHeight: 0,
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--color-border, #E2E8F0)',
          borderRadius: '12px',
          boxShadow: '0 2px 10px rgba(0,0,0,0.04)',
          overflow: 'hidden', position: 'relative',
        }}>

          {/* ── LEFT: Conversation List Pane ─────────────────── */}
          <div
            className="inbox-list-pane"
            style={{
              width: '320px',
              borderRight: '1px solid var(--border-default)',
              flexDirection: 'column',
              flexShrink: 0,
              backgroundColor: 'var(--bg-surface)',
            }}
          >
            {/* Sidebar top actions */}
            <div style={{ padding: '10px 12px 8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                {/* Refresh button */}
                <button
                  onClick={handleRefresh}
                  disabled={loading}
                  title={isEn ? "Refresh list" : "Làm mới danh sách"}
                  style={{
                    background: 'none', border: '1px solid var(--border-default)', borderRadius: '6px',
                    padding: '6px 8px', cursor: loading ? 'not-allowed' : 'pointer', color: 'var(--text-secondary)',
                    display: 'flex', alignItems: 'center',
                    transition: 'all 120ms',
                    opacity: loading ? 0.7 : 1,
                  }}
                  className="inbox-toolbar-btn"
                >
                  <ArrowsClockwise size={15} weight={loading ? 'bold' : 'regular'} style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }} />
                </button>

                {/* Filter/Sort button */}
                <div style={{ position: 'relative' }} ref={filterPopoverRef}>
                  <button
                    onClick={() => setShowFilterPopover(!showFilterPopover)}
                    title={isEn ? "Sort & Filter" : "Sắp xếp & Lọc"}
                    style={{
                      backgroundColor: activeFilterCount > 0 ? 'var(--brand-surface)' : 'transparent',
                      border: activeFilterCount > 0 ? '1px solid var(--brand-primary)' : '1px solid var(--border-default)',
                      borderRadius: '6px', padding: '6px 8px', cursor: 'pointer',
                      color: activeFilterCount > 0 ? 'var(--brand-text)' : 'var(--text-secondary)',
                      display: 'flex', alignItems: 'center', gap: '4px',
                    }}
                  >
                    <SlidersHorizontal size={15} />
                    {activeFilterCount > 0 && (
                      <span style={{
                        backgroundColor: '#4F46E5', color: '#fff',
                        fontSize: '10px', fontWeight: 700,
                        borderRadius: '999px', padding: '0 5px', lineHeight: '16px',
                      }}>
                        {activeFilterCount}
                      </span>
                    )}
                  </button>

                  {showFilterPopover && (
                    <div style={{
                      position: 'absolute', top: '100%', left: 0, marginTop: '6px',
                      backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-default)',
                      borderRadius: '10px', boxShadow: '0 10px 30px rgba(0,0,0,0.12)',
                      zIndex: 300, width: '220px', padding: '12px',
                    }}>
                      <p style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 6px' }}>
                        {isEn ? 'Sort' : 'Sắp xếp'}
                      </p>
                      {([
                        { key: 'newest', label: isEn ? 'Newest first' : 'Mới nhất trước' },
                        { key: 'oldest', label: isEn ? 'Oldest first' : 'Cũ nhất trước' },
                        { key: 'unread', label: isEn ? 'Unread first' : 'Chưa đọc trước' },
                      ] as const).map((s) => (
                        <button key={s.key} onClick={() => { setSortOrder(s.key); setShowFilterPopover(false) }}
                          style={{
                            width: '100%', textAlign: 'left', padding: '6px 8px',
                            borderRadius: '6px', border: 'none',
                            backgroundColor: sortOrder === s.key ? 'var(--brand-surface)' : 'transparent',
                            color: sortOrder === s.key ? 'var(--brand-text)' : 'var(--text-primary)',
                            fontSize: '12.5px', fontWeight: sortOrder === s.key ? 600 : 400,
                            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                          }}>
                          {s.label}
                          {sortOrder === s.key && <Check size={13} weight="bold" />}
                        </button>
                      ))}

                      <div style={{ height: '1px', backgroundColor: 'var(--bg-surface-muted)', margin: '8px 0' }} />

                      <p style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 6px' }}>{isEn ? 'Status' : 'Trạng thái'}</p>
                      {([
                        { key: 'ALL', label: isEn ? 'All' : 'Tất cả' },
                        { key: 'OPEN', label: isEn ? 'Open' : 'Đang mở' },
                        { key: 'PENDING', label: isEn ? 'Pending' : 'Chờ xử lý' },
                        { key: 'CLOSED', label: isEn ? 'Resolved' : 'Đã giải quyết' },
                        { key: 'ARCHIVED', label: isEn ? 'Archived' : 'Đã lưu trữ' },
                      ] as const).map((st) => (
                        <button key={st.key} onClick={() => { setStatusFilter(st.key); setShowFilterPopover(false) }}
                          style={{
                            width: '100%', textAlign: 'left', padding: '6px 8px',
                            borderRadius: '6px', border: 'none',
                            backgroundColor: statusFilter === st.key ? 'var(--brand-surface)' : 'transparent',
                            color: statusFilter === st.key ? 'var(--brand-text)' : 'var(--text-primary)',
                            fontSize: '12.5px', fontWeight: statusFilter === st.key ? 600 : 400,
                            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                          }}>
                          {st.label}
                          {statusFilter === st.key && <Check size={13} weight="bold" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Compose new / group */}
              <button
                onClick={() => setShowGroupModal(true)}
                title={isEn ? 'Compose message' : 'Gửi tin nhắn nhóm'}
                style={{
                  backgroundColor: '#4F46E5', color: '#fff',
                  border: 'none', borderRadius: '6px',
                  padding: '6px 11px', fontSize: '12px', fontWeight: 600,
                  cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px',
                }}>
                <Plus size={13} weight="bold" />
                <span>{isEn ? 'Compose' : 'Gửi tin'}</span>
              </button>
            </div>

            {/* Search */}
            <div style={{ padding: '0 12px 8px' }}>
              <div style={{
                display: 'flex', alignItems: 'center', gap: '8px',
                backgroundColor: 'var(--bg-surface-muted)', border: '1px solid var(--border-default)',
                borderRadius: '8px', padding: '6px 10px',
              }}>
                <MagnifyingGlass size={15} color="#94A3B8" />
                <input
                  type="text"
                  placeholder={isEn ? 'Search conversations...' : 'Tìm kiếm hội thoại...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  style={{ border: 'none', background: 'none', outline: 'none', fontSize: '13px', width: '100%', color: 'var(--text-primary)' }}
                />
                {searchQuery && (
                  <button onClick={() => setSearchQuery('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 0 }}>
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            {/* Conversation list */}
            <div style={{ flex: 1, overflowY: 'auto' }}>
              {loading && conversations.length === 0 ? (
                <div style={{ padding: '40px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                  {isEn ? 'Loading...' : 'Đang tải...'}
                </div>
              ) : filteredConversations.length === 0 ? (
                <div style={{ padding: '40px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  <Tray size={28} style={{ opacity: 0.4, marginBottom: '8px', display: 'block', margin: '0 auto 8px' }} />
                  <p style={{ fontSize: '13px', margin: 0 }}>{isEn ? 'No conversations found' : 'Không tìm thấy hội thoại'}</p>
                </div>
              ) : (
                filteredConversations.map((c) => {
                  const isActive = activeId === c.id
                  const isSys = !!c.isSystem
                  const displayName = isSys ? 'STUVIN' : resolveSubjectName(c.subjectId, c.subjectName)
                  const lastMsg = c.messages?.[c.messages.length - 1]
                  const preview = lastMsg?.bodyPreview || lastMsg?.body?.replace(/<[^>]+>/g, '').slice(0, 60) || (isEn ? 'No messages yet' : 'Chưa có tin nhắn')
                  const hasUnread = !isSys && (c.unreadCount || 0) > 0
                  const isHovered = hoveredConvId === c.id
                  const isActionMenuOpen = openActionMenuId === c.id

                  return (
                    <div
                      key={c.id}
                      className="conv-item"
                      onMouseEnter={() => setHoveredConvId(c.id)}
                      onMouseLeave={() => setHoveredConvId(null)}
                      onClick={() => handleSelectConversation(c.id)}
                      style={{
                        padding: '11px 14px',
                        borderBottom: '1px solid var(--border-subtle)',
                        cursor: 'pointer',
                        backgroundColor: isActive ? 'var(--brand-surface)' : 'var(--bg-surface)',
                        borderLeft: isActive ? '3px solid var(--brand-primary)' : '3px solid transparent',
                        display: 'flex', alignItems: 'flex-start', gap: '10px',
                        transition: 'all 100ms',
                        position: 'relative',
                      }}
                    >
                      {/* Avatar */}
                      {isSys ? (
                        <div style={{
                          width: 36, height: 36, borderRadius: '50%',
                          backgroundColor: 'var(--bg-surface)',
                          border: '1px solid var(--border-default)',
                          boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          flexShrink: 0, overflow: 'hidden', padding: '5px',
                        }}>
                          <Image src="/logo-icon.png" alt="STUVIN" width={36} height={36} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                        </div>
                      ) : (
                        <AvatarInitials name={displayName} size={36} />
                      )}

                      <div style={{ flex: 1, minWidth: 0 }}>
                        {/* Top row: Name + Timestamp */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '3px' }}>
                          <span style={{
                            fontSize: '13.5px',
                            fontWeight: hasUnread || isActive ? 700 : 600,
                            color: 'var(--text-primary)',
                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            flex: 1, marginRight: '6px',
                            display: 'flex', alignItems: 'center', gap: '6px',
                          }}>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName}</span>
                            {c.status === 'PENDING' && (
                              <span style={{
                                fontSize: '10px',
                                padding: '1px 5px',
                                backgroundColor: 'var(--state-warning-bg)',
                                color: 'var(--state-warning-text)',
                                borderRadius: '4px',
                                fontWeight: 700,
                                flexShrink: 0,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}>
                                <WarningCircle size={11} weight="bold" color="#D97706" />
                                {isEn ? 'Pending' : 'Cần xử lý'}
                              </span>
                            )}
                          </span>
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)', flexShrink: 0 }}>
                            {formatRelativeTime(c.latestMessageAt, isEn)}
                          </span>
                        </div>

                        {/* Bottom row: Message preview + 3-dots action / unread dot */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                          <p style={{
                            margin: 0,
                            fontSize: '12px',
                            color: hasUnread ? 'var(--brand-text)' : 'var(--text-muted)',
                            fontWeight: hasUnread ? 600 : 400,
                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            flex: 1, minWidth: 0,
                          }}>
                            {preview}
                          </p>

                          {/* Right action controls: fixed slot to prevent layout shifting */}
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', width: '22px', height: '20px', position: 'relative', flexShrink: 0 }}>
                            {/* Unread circle dot (shown when not hovered or action menu closed) */}
                            {hasUnread && !isHovered && !isActionMenuOpen && (
                              <div
                                style={{
                                  width: '8px',
                                  height: '8px',
                                  borderRadius: '50%',
                                  backgroundColor: '#4F46E5',
                                  flexShrink: 0,
                                }}
                              />
                            )}

                            {!isSys && (
                              <div className="conv-action-menu-container" style={{ position: 'relative', display: (isHovered || isActionMenuOpen) ? 'block' : 'none' }}>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setOpenActionMenuId(isActionMenuOpen ? null : c.id)
                                  }}
                                  title={isEn ? 'More options' : 'Tùy chọn'}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    width: '20px',
                                    height: '20px',
                                    borderRadius: '4px',
                                    border: '1px solid var(--border-default)',
                                    backgroundColor: 'var(--brand-surface)',
                                    color: 'var(--brand-text)',
                                    cursor: 'pointer',
                                    padding: 0,
                                    transition: 'all 120ms',
                                  }}
                                >
                                  <DotsThreeVertical size={13} weight="bold" />
                                </button>

                                {/* Dropdown Popover */}
                                {isActionMenuOpen && (
                                  <div
                                    style={{
                                      position: 'absolute',
                                      top: '100%',
                                      right: 0,
                                      marginTop: '4px',
                                      backgroundColor: 'var(--bg-surface)',
                                      border: '1px solid var(--border-default)',
                                      borderRadius: '10px',
                                      boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
                                      zIndex: 300,
                                      minWidth: '150px',
                                      padding: '4px',
                                    }}
                                  >
                                    {hasUnread ? (
                                      <button
                                        type="button"
                                        onClick={(e) => handleMarkAsRead(e, c.id)}
                                        style={{
                                          width: '100%',
                                          textAlign: 'left',
                                          padding: '7px 10px',
                                          border: 'none',
                                          background: 'none',
                                          cursor: 'pointer',
                                          fontSize: '12.5px',
                                          color: 'var(--text-primary)',
                                          borderRadius: '6px',
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: '8px',
                                          fontWeight: 500,
                                        }}
                                        onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-hover)' }}
                                        onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
                                      >
                                        <ChatTeardropText size={15} color="#4F46E5" />
                                        <span>{isEn ? 'Mark as read' : 'Đánh dấu đã đọc'}</span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={(e) => handleMarkAsUnread(e, c.id)}
                                        style={{
                                          width: '100%',
                                          textAlign: 'left',
                                          padding: '7px 10px',
                                          border: 'none',
                                          background: 'none',
                                          cursor: 'pointer',
                                          fontSize: '12.5px',
                                          color: 'var(--text-primary)',
                                          borderRadius: '6px',
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: '8px',
                                          fontWeight: 500,
                                        }}
                                        onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-hover)' }}
                                        onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
                                      >
                                        <ChatCircleDots size={15} color="#4F46E5" />
                                        <span>{isEn ? 'Mark as unread' : 'Đánh dấu chưa đọc'}</span>
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>

          {/* ── MIDDLE: Thread + Composer ────────────────────── */}
          <div
            className="inbox-thread-pane"
            style={{
              flex: 1, display: mobileView === 'list' ? 'none' : 'flex',
              flexDirection: 'column', minWidth: 0, backgroundColor: 'var(--bg-surface)',
              position: 'relative',
            }}
          >
            {!activeConv ? (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', gap: '10px' }}>
                <Tray size={36} weight="duotone" style={{ opacity: 0.4 }} />
                <p style={{ fontSize: '13.5px', margin: 0 }}>{isEn ? 'Select a conversation' : 'Chọn một cuộc trò chuyện'}</p>
              </div>
            ) : isComposerExpanded ? (
              /* ────────── EXPANDED COMPOSER (fills full pane) ────────── */
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                {/* Composer header */}
                <div style={{
                  padding: '12px 18px',
                  borderBottom: '1px solid var(--border-default)',
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  backgroundColor: 'var(--bg-surface)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {/* Mobile back button */}
                    <button
                      className="inbox-mobile-back-btn"
                      onClick={() => { setMobileView('list'); setIsComposerExpanded(false) }}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 0 }}
                    >
                      <ArrowLeft size={18} />
                    </button>
                    <AvatarInitials name={resolveSubjectName(activeConv.subjectId, activeConv.subjectName)} size={28} />
                    <span style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {resolveSubjectName(activeConv.subjectId, activeConv.subjectName)}
                    </span>
                  </div>
                  <button
                    onClick={() => setIsComposerExpanded(false)}
                    title={isEn ? "Minimize" : "Thu nhỏ"}
                    style={{ background: 'none', border: '1px solid var(--border-default)', borderRadius: '6px', padding: '5px 7px', cursor: 'pointer', color: 'var(--text-muted)' }}
                  >
                    <ArrowsIn size={16} />
                  </button>
                </div>

                {/* Mode switcher & Channel selector row */}
                <div style={{ padding: '12px 18px 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <button
                      type="button"
                      onClick={() => setComposerMode('REPLY')}
                      style={{
                        background: 'none', borderTop: 'none', borderLeft: 'none', borderRight: 'none', cursor: 'pointer',
                        fontSize: '13px', fontWeight: composerMode === 'REPLY' ? 700 : 500,
                        color: composerMode === 'REPLY' ? 'var(--brand-text)' : 'var(--text-muted)',
                        padding: '2px 0', borderBottom: composerMode === 'REPLY' ? '2px solid var(--brand-primary)' : '2px solid transparent',
                      }}
                    >
                      {isEn ? 'Customer Reply' : 'Phản hồi khách hàng'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setComposerMode('INTERNAL')}
                      style={{
                        background: 'none', borderTop: 'none', borderLeft: 'none', borderRight: 'none', cursor: 'pointer',
                        fontSize: '13px', fontWeight: composerMode === 'INTERNAL' ? 700 : 500,
                        color: composerMode === 'INTERNAL' ? 'var(--state-warning-text)' : 'var(--text-muted)',
                        padding: '2px 0', borderBottom: composerMode === 'INTERNAL' ? '2px solid var(--state-warning-text)' : '2px solid transparent',
                        display: 'flex', alignItems: 'center', gap: '4px',
                      }}
                    >
                      <LockKey size={13} weight="bold" />
                      <span>{isEn ? 'Internal Note' : 'Ghi chú nội bộ'}</span>
                    </button>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {composerMode === 'REPLY' ? (
                      availableComposerChannels.map((ch) => (
                        <button key={ch} type="button" onClick={() => setComposerChannel(ch)} style={chanBtnStyle(composerChannel === ch)}>
                          {ch === 'EMAIL' ? <><EnvelopeSimple size={14} weight="bold" /><span>E-mail</span></> :
                            ch === 'SMS' ? <><ChatCircleDots size={14} /><span>SMS</span></> :
                              <><DeviceMobile size={14} /><span>In-App</span></>}
                        </button>
                      ))
                    ) : (
                      <span style={{ fontSize: '12px', color: 'var(--state-warning-text)', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 500 }}>
                        <LockKey size={13} /> {isEn ? 'Staff-only note (not sent to customer)' : 'Ghi chú chỉ nhân sự nhìn thấy (không gửi khách)'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Form fields: Only for EMAIL when in REPLY mode */}
                {composerMode === 'REPLY' && composerChannel === 'EMAIL' && (
                  <div style={{ padding: '12px 18px 0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', width: '64px' }}>Reply to</label>
                      <input
                        type="email" value={composerReplyTo} onChange={(e) => setComposerReplyTo(e.target.value)}
                        style={{ width: '260px', padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '13px', outline: 'none' }}
                      />
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                        <input
                          type="checkbox" checked={composerSendCopy}
                          onChange={(e) => setComposerSendCopy(e.target.checked)}
                          style={{ accentColor: '#4F46E5' }}
                        />
                        {isEn ? 'Send me a copy' : 'Gửi cho tôi một bản sao'}
                      </label>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', width: '64px' }}>Subject</label>
                      <input
                        type="text" placeholder={isEn ? "Subject..." : "Tiêu đề..."} value={composerSubject} onChange={(e) => setComposerSubject(e.target.value)}
                        style={{ flex: 1, padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '13px', outline: 'none' }}
                      />
                    </div>
                  </div>
                )}

                {/* Editor */}
                {composerMode === 'INTERNAL' ? (
                  <div style={{
                    flex: 1, margin: '12px 18px 0',
                    border: '1px solid var(--state-warning-border)', borderRadius: '8px',
                    display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0,
                    backgroundColor: 'var(--state-warning-bg)',
                  }}>
                    <div style={{ padding: '8px 14px', backgroundColor: 'var(--state-warning-bg)', borderBottom: '1px solid var(--state-warning-border)', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--state-warning-text)', fontWeight: 600 }}>
                      <LockKey size={14} weight="bold" />
                      <span>{isEn ? 'Internal Note - Visible only to Studio Staff' : 'Ghi chú nội bộ - Chỉ hiển thị với nhân sự Studio'}</span>
                    </div>
                    <textarea
                      value={plainMessageBody}
                      onChange={(e) => setPlainMessageBody(e.target.value)}
                      placeholder={isEn ? "Write notes or customer context for staff members..." : "Nhập ghi chú hoặc thông tin khách hàng cho các nhân viên khác..."}
                      style={{
                        flex: 1, width: '100%', resize: 'none',
                        padding: '12px 14px', fontSize: '13.5px', lineHeight: '1.6', outline: 'none', border: 'none',
                        backgroundColor: 'var(--state-warning-bg)', color: 'var(--state-warning-text)',
                        fontFamily: 'inherit',
                      }}
                    />
                  </div>
                ) : composerChannel === 'EMAIL' ? (
                  <div style={{
                    flex: 1, margin: '12px 18px 0',
                    border: '1px solid var(--border-strong)', borderRadius: '8px',
                    display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0,
                  }}>
                    <RichToolbar
                      headingMenuRef={composerHeadingRef}
                      showHeadingMenu={showComposerHeadingMenu}
                      setShowHeadingMenu={setShowComposerHeadingMenu}
                      activeFormats={composerActiveFormats}
                    />
                    <div
                      ref={editorRef}
                      contentEditable
                      suppressContentEditableWarning
                      data-placeholder={isEn ? "Type an email message..." : "Soạn email..."}
                      className="inbox-editor"
                      onKeyUp={() => setComposerActiveFormats(updateActiveFormats())}
                      onMouseUp={() => setComposerActiveFormats(updateActiveFormats())}
                      style={{
                        flex: 1, overflowY: 'auto',
                        padding: '12px 14px', fontSize: '13.5px', lineHeight: '1.6', outline: 'none',
                      }}
                    />
                  </div>
                ) : (
                  <div style={{
                    flex: 1, margin: '12px 18px 0',
                    border: '1px solid var(--border-strong)', borderRadius: '8px',
                    display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0,
                  }}>
                    <textarea
                      value={plainMessageBody}
                      onChange={(e) => setPlainMessageBody(e.target.value)}
                      placeholder={
                        isEn
                          ? (composerChannel === 'SMS' ? "Type SMS message..." : "Type in-app message...")
                          : (composerChannel === 'SMS' ? "Nhập nội dung tin nhắn SMS..." : "Nhập nội dung tin nhắn in-app...")
                      }
                      style={{
                        flex: 1, width: '100%', resize: 'none',
                        padding: '12px 14px', fontSize: '13.5px', lineHeight: '1.6', outline: 'none', border: 'none',
                        fontFamily: 'inherit',
                      }}
                    />
                    {composerChannel === 'SMS' && (
                      <div style={{ padding: '6px 14px', fontSize: '11.5px', color: 'var(--text-muted)', borderTop: '1px solid var(--border-subtle)', textAlign: 'right' }}>
                        {plainMessageBody.length} {isEn ? 'characters' : 'ký tự'} ({Math.ceil(plainMessageBody.length / 160) || 1} SMS)
                      </div>
                    )}
                  </div>
                )}

                {/* Bottom bar */}
                <div style={{
                  padding: '12px 18px',
                  borderTop: '1px solid var(--border-default)',
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  backgroundColor: composerMode === 'INTERNAL' ? 'var(--state-warning-bg)' : 'var(--bg-surface-muted)',
                  gap: '10px', flexWrap: 'wrap',
                }}>
                  <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', flex: 1 }}>
                    {composerMode === 'INTERNAL'
                      ? (isEn ? "Internal notes are never sent to the customer." : "Ghi chú nội bộ không bao giờ được gửi tới khách hàng.")
                      : (isEn ? "The customer will receive this message even if they've unsubscribed." : "Khách hàng sẽ nhận được tin nhắn này ngay cả khi đã hủy đăng ký.")}
                  </span>
                  <div style={{ display: 'flex', gap: '8px', minWidth: 0, maxWidth: '100%' }}>
                    {composerChannel === 'EMAIL' && (
                      <button
                        type="button"
                        onClick={() => handleSendTestEmail(composerReplyTo)}
                        disabled={sendingTestEmail || !emailActorReady}
                        style={{
                          padding: '7px 13px', borderRadius: '8px',
                          border: '1.5px solid var(--brand-primary)', backgroundColor: 'transparent',
                          color: 'var(--brand-text)', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer',
                          whiteSpace: 'normal', overflowWrap: 'anywhere', minWidth: 0,
                        }}
                      >
                        {isEn ? `Send test email to ${composerReplyTo}` : `Gửi email thử nghiệm tới ${composerReplyTo}`}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSendMessage}
                      disabled={sending}
                      style={{
                        padding: '6px 18px', borderRadius: '8px',
                        backgroundColor: sending ? '#A5B4FC' : '#4F46E5', color: '#fff',
                        border: 'none', fontSize: '13px', fontWeight: 600,
                        cursor: sending ? 'not-allowed' : 'pointer',
                        display: 'flex', alignItems: 'center', gap: '6px',
                      }}
                    >
                      <PaperPlaneTilt size={15} weight="bold" />
                      {sending ? (isEn ? 'Sending...' : 'Đang gửi...') : (isEn ? 'Send' : 'Gửi tin')}
                    </button>
                  </div>
                </div>
              </div>
            ) : activeConv.isSystem ? (
              /* ────────── STUVIN SYSTEM FEED ────────── */
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                {/* Header */}
                <div style={{
                  padding: '14px 20px', borderBottom: '1px solid var(--border-default)',
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <button className="inbox-mobile-back-btn" onClick={() => setMobileView('list')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 0 }}>
                      <ArrowLeft size={18} />
                    </button>
                    <div style={{
                      width: 32, height: 32, borderRadius: '50%',
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-default)',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      flexShrink: 0, overflow: 'hidden', padding: '4px',
                    }}>
                      <Image src="/logo-icon.png" alt="STUVIN" width={32} height={32} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                    </div>
                    <div>
                      <h2 style={{ fontSize: '15px', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>STUVIN</h2>
                      <span style={{ fontSize: '11.5px', color: '#10B981', fontWeight: 600 }}>{isEn ? '● System Announcement' : '● Thông báo hệ thống'}</span>
                    </div>
                  </div>
                </div>

                {/* Messages */}
                {activeConv.messages.length === 0 ? (
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', gap: '12px', padding: '40px 20px', textAlign: 'center', backgroundColor: 'var(--bg-surface-muted)' }}>
                    <Megaphone size={44} color="#94A3B8" weight="duotone" style={{ opacity: 0.5 }} />
                    <h3 style={{ fontSize: '15px', fontWeight: 700, margin: 0, color: 'var(--text-secondary)' }}>
                      {isEn ? 'No system announcements yet' : 'Chưa có thông báo nào từ hệ thống STUVIN'}
                    </h3>
                    <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: 0, maxWidth: '400px' }}>
                      {isEn
                        ? 'Official platform updates and announcements from STUVIN will appear here.'
                        : 'Các thông báo và bản tin phát sóng chính thức từ ban quản trị STUVIN sẽ xuất hiện tại đây.'}
                    </p>
                  </div>
                ) : (
                  <div style={{ flex: 1, overflowY: 'auto', padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: '20px', backgroundColor: 'var(--bg-surface-muted)' }}>
                    {activeConv.messages.map((msg) => (
                      <div key={msg.id}>
                        <div style={{ textAlign: 'center', marginBottom: '14px' }}>
                          <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', backgroundColor: 'var(--bg-surface-muted)', padding: '3px 12px', borderRadius: '12px' }}>
                            {new Date(msg.receivedAt).toLocaleDateString(isEn ? 'en-US' : 'vi-VN', { year: 'numeric', month: 'short', day: 'numeric' })}
                          </span>
                        </div>
                        <div style={{
                          backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: '12px',
                          padding: '20px 22px', boxShadow: '0 1px 4px rgba(0,0,0,0.03)',
                        }}>
                          <div style={{ fontSize: '13.5px', lineHeight: '1.65', color: 'var(--text-secondary)', overflowWrap: 'anywhere' }} dangerouslySetInnerHTML={{ __html: sanitizeHtmlContent(msg.body, true) }} />
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--border-subtle)', fontSize: '11.5px', color: 'var(--text-muted)' }}>
                            <EnvelopeSimple size={13} />
                            <span>{isEn ? 'Official Broadcast' : 'Thông báo chính thức'} · {new Date(msg.receivedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ padding: '14px 20px', borderTop: '1px solid var(--border-default)', backgroundColor: 'var(--bg-surface)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    {isEn ? '📢 This is a STUVIN system announcement channel (Read-only).' : '📢 Đây là kênh thông báo hệ thống STUVIN (Chỉ đọc).'}
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button onClick={() => setShowFeedbackModal(true)} style={{
                      background: 'none', border: '1px solid var(--border-default)', borderRadius: '8px', padding: '6px 12px', color: 'var(--brand-text)', fontSize: '12px',
                      fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px',
                    }}>
                      <ChatTeardropText size={16} /> {isEn ? 'Send feedback' : 'Gửi phản hồi'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* ────────── NORMAL CONVERSATION ────────── */
              <>
                {/* Thread header */}
                <div style={{
                  padding: '12px 18px', borderBottom: '1px solid var(--border-default)',
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  backgroundColor: 'var(--bg-surface)', flexWrap: 'wrap', gap: '8px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <button className="inbox-mobile-back-btn" onClick={() => setMobileView('list')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 0 }}>
                      <ArrowLeft size={18} />
                    </button>
                    <AvatarInitials name={resolveSubjectName(activeConv.subjectId, activeConv.subjectName)} size={30} />
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <h2 style={{ fontSize: '14.5px', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                          {resolveSubjectName(activeConv.subjectId, activeConv.subjectName)}
                        </h2>
                        {activeConv.status === 'PENDING' && (
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            backgroundColor: 'var(--state-warning-bg)',
                            border: '1px solid var(--state-warning-border)',
                            color: 'var(--state-warning-text)',
                            padding: '2px 8px',
                            borderRadius: '6px',
                            fontSize: '11px',
                            fontWeight: 700,
                          }}>
                            <WarningCircle size={13} weight="bold" color="#D97706" />
                            {isEn ? '⚠️ Needs Staff Attention' : '⚠️ Cần nhân viên tiếp quản'}
                          </span>
                        )}
                      </div>
                      {activeConv.subjectEmail && (
                        <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{activeConv.subjectEmail}</span>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {/* Status select */}
                    <select
                      value={activeConv.status}
                      onChange={(e) => handleUpdateStatus(e.target.value as 'OPEN' | 'PENDING' | 'CLOSED' | 'ARCHIVED')}
                      style={{
                        padding: '5px 8px', borderRadius: '6px',
                        border: '1px solid var(--border-strong)', fontSize: '12px', fontWeight: 600,
                        backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)', cursor: 'pointer', outline: 'none',
                      }}
                    >
                      <option value="OPEN">{isEn ? 'Open' : 'Đang mở'}</option>
                      <option value="PENDING">{isEn ? 'Pending' : 'Chờ xử lý'}</option>
                      <option value="CLOSED">{isEn ? 'Resolved' : 'Đã giải quyết'}</option>
                      <option value="ARCHIVED">{isEn ? 'Archived' : 'Lưu trữ'}</option>
                    </select>

                    {/* More options dropdown */}
                    <div style={{ position: 'relative' }} ref={threadMoreMenuRef}>
                      <button
                        type="button"
                        data-testid="thread-more-options-btn"
                        onClick={() => setShowThreadMoreMenu(!showThreadMoreMenu)}
                        title={isEn ? 'More options' : 'Tùy chọn'}
                        style={{
                          background: showThreadMoreMenu ? 'var(--brand-surface)' : 'none',
                          border: showThreadMoreMenu ? '1px solid var(--brand-primary)' : '1px solid var(--border-default)',
                          borderRadius: '6px', padding: '5px 7px', cursor: 'pointer',
                          color: showThreadMoreMenu ? 'var(--brand-text)' : 'var(--text-muted)',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}
                      >
                        <DotsThree size={18} weight="bold" />
                      </button>

                      {showThreadMoreMenu && (
                        <div
                          style={{
                            position: 'absolute', top: '100%', right: 0, marginTop: '4px',
                            backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-default)',
                            borderRadius: '10px', boxShadow: '0 10px 25px rgba(0,0,0,0.12)',
                            zIndex: 300, minWidth: '170px', padding: '4px',
                          }}
                        >
                          {(() => {
                            const currentItem = conversations.find((c) => c.id === activeConv.id)
                            const isUnread = (currentItem?.unreadCount || activeConv.unreadCount || 0) > 0
                            return isUnread ? (
                              <button
                                type="button"
                                onClick={async (e) => {
                                  setShowThreadMoreMenu(false)
                                  if (activeConv) await handleMarkAsRead(e, activeConv.id)
                                }}
                                style={{
                                  width: '100%', textAlign: 'left', padding: '7px 10px',
                                  border: 'none', background: 'none', cursor: 'pointer',
                                  fontSize: '12.5px', color: 'var(--text-primary)', borderRadius: '6px',
                                  display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 500,
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-hover)' }}
                                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
                              >
                                <ChatTeardropText size={15} color="#4F46E5" />
                                <span>{isEn ? 'Mark as read' : 'Đánh dấu đã đọc'}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={async (e) => {
                                  setShowThreadMoreMenu(false)
                                  if (activeConv) await handleMarkAsUnread(e, activeConv.id)
                                }}
                                style={{
                                  width: '100%', textAlign: 'left', padding: '7px 10px',
                                  border: 'none', background: 'none', cursor: 'pointer',
                                  fontSize: '12.5px', color: 'var(--text-primary)', borderRadius: '6px',
                                  display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 500,
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-hover)' }}
                                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
                              >
                                <ChatCircleDots size={15} color="#4F46E5" />
                                <span>{isEn ? 'Mark as unread' : 'Đánh dấu chưa đọc'}</span>
                              </button>
                            )
                          })()}

                          <button
                            type="button"
                            onClick={async () => {
                              setShowThreadMoreMenu(false)
                              await handleUpdateStatus('ARCHIVED')
                            }}
                            style={{
                              width: '100%', textAlign: 'left', padding: '7px 10px',
                              border: 'none', background: 'none', cursor: 'pointer',
                              fontSize: '12.5px', color: 'var(--text-primary)', borderRadius: '6px',
                              display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 500,
                            }}
                            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-hover)' }}
                            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
                          >
                            <Tray size={15} color="#64748B" />
                            <span>{isEn ? 'Archive conversation' : 'Lưu trữ hội thoại'}</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Detail drawer toggle */}
                    <button
                      data-testid="thread-detail-btn"
                      onClick={() => setShowDetailDrawer(!showDetailDrawer)}
                      style={{
                        backgroundColor: showDetailDrawer ? 'var(--brand-surface)' : 'var(--bg-surface)',
                        border: '1px solid var(--border-strong)', borderRadius: '8px',
                        padding: '5px 11px', fontSize: '12.5px', fontWeight: 600,
                        color: showDetailDrawer ? 'var(--brand-text)' : 'var(--text-secondary)',
                        cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px',
                      }}
                    >
                      <Eye size={15} /> Detail
                    </button>
                  </div>
                </div>

                {/* Thread channel filter pills */}
                <div style={{
                  padding: '7px 18px', borderBottom: '1px solid var(--border-subtle)',
                  display: 'flex', alignItems: 'center', gap: '6px',
                  backgroundColor: 'var(--bg-surface-muted)',
                }}>
                  {([
                    { key: 'ALL' as const, label: isEn ? 'All' : 'Tất cả', icon: null },
                    { key: 'EMAIL' as const, label: 'E-mail', icon: <EnvelopeSimple size={13} /> },
                    { key: 'SMS' as const, label: 'SMS', icon: <ChatCircleDots size={13} /> },
                    ...(isInstructorMode ? [] : [{ key: 'IN_APP' as const, label: 'In-App', icon: <DeviceMobile size={13} /> }]),
                  ] as { key: 'ALL' | 'EMAIL' | 'SMS' | 'IN_APP'; label: string; icon: React.ReactNode }[]).map((f) => (
                    <button
                      key={f.key}
                      onClick={() => setThreadChannelFilter(f.key)}
                      style={{
                        padding: '3px 10px', borderRadius: '6px', border: 'none',
                        backgroundColor: threadChannelFilter === f.key ? 'var(--brand-surface)' : 'transparent',
                        color: threadChannelFilter === f.key ? 'var(--brand-text)' : 'var(--text-muted)',
                        fontSize: '12px', fontWeight: threadChannelFilter === f.key ? 700 : 500,
                        cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px',
                      }}
                    >
                      {f.icon} {f.label}
                    </button>
                  ))}
                </div>

                {/* Messages */}
                <div style={{
                  flex: 1, overflowY: 'auto',
                  padding: '20px 24px',
                  display: 'flex', flexDirection: 'column', gap: '14px',
                  backgroundColor: 'var(--bg-surface-muted)',
                }}>
                  {activeThreadMessages.length === 0 ? (
                    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
                      <p style={{ fontSize: '13px', textAlign: 'center' }}>{isEn ? 'No messages in this channel' : 'Chưa có tin nhắn trong kênh này'}</p>
                    </div>
                  ) : (
                    activeThreadMessages.map((m) => {
                      const isOut = m.direction === 'OUTBOUND'
                      const isInternal = m.direction === 'INTERNAL'
                      const isAi = m.metadata?.isAiAgent === true
                      const cleanBody = isAi ? m.body.replace(/^\[🤖 AI (?:Trợ lý|Support Agent)\]:\s*/, '') : m.body
                      const isEscalated = m.metadata?.needsHuman === true
                      const aiConfidence = typeof m.metadata?.confidence === 'number' ? m.metadata.confidence : null
                      return (
                        <div key={m.id} style={{ display: 'flex', alignItems: 'flex-end', gap: '8px', justifyContent: isOut ? 'flex-end' : 'flex-start' }}>
                          {!isOut && (
                            <AvatarInitials name={resolveSubjectName(activeConv.subjectId, activeConv.subjectName) || 'KH'} size={28} />
                          )}
                          <div style={{
                            maxWidth: '75%',
                            padding: '12px 16px', borderRadius: isOut ? '12px 12px 2px 12px' : '12px 12px 12px 2px',
                            backgroundColor: isInternal ? 'var(--state-warning-bg)' : isAi ? '#4338CA' : isOut ? 'var(--brand-primary)' : 'var(--bg-surface)',
                            backgroundImage: isAi ? 'linear-gradient(135deg, #4F46E5 0%, #3730A3 100%)' : undefined,
                            border: isInternal ? '1px solid var(--state-warning-border)' : isAi ? '1px solid var(--brand-primary)' : isOut ? 'none' : '1px solid var(--border-default)',
                            color: isInternal ? 'var(--state-warning-text)' : isOut ? '#fff' : 'var(--text-primary)',
                            boxShadow: isAi ? '0 4px 12px rgba(79, 70, 229, 0.2)' : '0 1px 4px rgba(0,0,0,0.04)',
                            fontSize: '13.5px', lineHeight: '1.55',
                          }}>
                            {isInternal && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700, marginBottom: '6px', color: 'var(--state-warning-text)' }}>
                                <LockKey size={12} /> {isEn ? 'Internal note' : 'Nội bộ'}
                              </div>
                            )}
                            {isAi && (
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', gap: '8px', borderBottom: '1px solid rgba(255,255,255,0.18)', paddingBottom: '6px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', fontWeight: 700, color: '#EEF2FF' }}>
                                  <Robot size={15} weight="fill" />
                                  <span>{isEn ? 'AI Support Agent' : 'AI Trợ lý STUVIN'}</span>
                                  {aiConfidence !== null && (
                                    <span style={{ fontSize: '10px', opacity: 0.85, fontWeight: 500 }}>· {Math.round(aiConfidence * 100)}%</span>
                                  )}
                                </div>
                                {isEscalated && (
                                  <span style={{ fontSize: '10px', backgroundColor: 'var(--state-warning-bg)', color: 'var(--state-warning-text)', padding: '1px 6px', borderRadius: '4px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                    <WarningCircle size={10} weight="bold" />
                                    {isEn ? 'Handoff' : 'Chuyển nhân viên'}
                                  </span>
                                )}
                              </div>
                            )}
                            {isOut && !isAi && (
                              <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.85)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <span>{isEn ? 'To:' : 'Gửi đến:'}</span>
                                <span style={{ fontWeight: 600 }}>{resolveSubjectName(activeConv.subjectId, activeConv.subjectName)}</span>
                                {activeConv.subjectEmail && (
                                  <span style={{ opacity: 0.85 }}>&lt;{activeConv.subjectEmail}&gt;</span>
                                )}
                              </div>
                            )}
                            {!isOut && (
                              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <span style={{ fontWeight: 600 }}>{resolveSubjectName(activeConv.subjectId, activeConv.subjectName)}</span>
                                {activeConv.subjectEmail && (
                                  <span style={{ color: 'var(--text-muted)' }}>&lt;{activeConv.subjectEmail}&gt;</span>
                                )}
                              </div>
                            )}
                            <div
                              style={{ wordBreak: 'break-word' }}
                              dangerouslySetInnerHTML={{ __html: sanitizeHtmlContent(cleanBody, m.channel === 'EMAIL') }}
                            />
                            <div style={{
                              display: 'flex', alignItems: 'center', gap: '5px', marginTop: '8px',
                              fontSize: '11px', color: isOut ? 'rgba(255,255,255,0.7)' : 'var(--text-muted)',
                              justifyContent: 'flex-end',
                            }}>
                              {m.channel === 'EMAIL' ? <EnvelopeSimple size={12} /> : m.channel === 'SMS' ? <ChatCircleDots size={12} /> : <DeviceMobile size={12} />}
                              {m.delivery?.state === 'FAILED' ? (
                                <span style={{ color: '#F87171', display: 'inline-flex', alignItems: 'center', gap: '3px', fontWeight: 600 }}>
                                  <WarningCircle size={12} weight="bold" /> {isEn ? 'Failed to deliver' : 'Gửi thất bại'}
                                </span>
                              ) : m.delivery?.state === 'PENDING' || m.delivery?.state === 'PROCESSING' ? (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                  <Clock size={12} /> {isEn ? 'Sending...' : 'Đang gửi...'}
                                </span>
                              ) : (
                                <span>{isEn ? 'Sent' : 'Đã gửi'}</span>
                              )}
                              <span>· {new Date(m.receivedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</span>
                            </div>
                          </div>
                          {isOut && (
                            isAi ? (
                              <div
                                title={isEn ? 'STUVIN AI Support Agent' : 'AI Trợ lý STUVIN'}
                                style={{
                                  width: 28, height: 28, borderRadius: '50%',
                                  backgroundColor: 'var(--brand-surface)', color: 'var(--brand-text)',
                                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                                  fontSize: '13px', fontWeight: 700, flexShrink: 0,
                                  border: '1.5px solid var(--brand-primary)',
                                }}
                              >
                                <Robot size={16} weight="duotone" />
                              </div>
                            ) : (
                              <div style={{
                                width: 28, height: 28, borderRadius: '50%',
                                backgroundColor: 'var(--brand-surface)', color: 'var(--brand-text)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                fontSize: '12px', fontWeight: 700, flexShrink: 0,
                              }}>
                                {(sessionData?.user?.name || sessionData?.user?.email || 'S').charAt(0).toUpperCase()}
                              </div>
                            )
                          )}
                        </div>
                      )
                    })
                  )}
                </div>

                {/* ── Collapsed Composer / Closed State Banner ── */}
                {activeConv.status === 'CLOSED' || activeConv.status === 'ARCHIVED' ? (
                  <div style={{
                    padding: '14px 18px', borderTop: '1px solid var(--border-default)',
                    backgroundColor: 'var(--bg-surface-muted)',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    gap: '12px', flexWrap: 'wrap',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <CheckCircle size={18} color="#64748B" weight="fill" />
                      <span style={{ fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 500 }}>
                        {activeConv.status === 'CLOSED'
                          ? (isEn ? 'This conversation is resolved (closed).' : 'Hội thoại này đã được giải quyết (đã đóng).')
                          : (isEn ? 'This conversation is archived.' : 'Hội thoại này đã được lưu trữ.')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUpdateStatus('OPEN')}
                      style={{
                        padding: '6px 14px', borderRadius: '6px',
                        backgroundColor: '#4F46E5', color: '#fff',
                        border: 'none', fontSize: '12.5px', fontWeight: 600,
                        cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px',
                      }}
                    >
                      <ArrowsClockwise size={14} />
                      <span>{isEn ? 'Reopen conversation' : 'Mở lại hội thoại'}</span>
                    </button>
                  </div>
                ) : (
                  <div style={{
                    padding: '10px 18px', borderTop: '1px solid var(--border-default)',
                    backgroundColor: composerMode === 'INTERNAL' ? 'var(--state-warning-bg)' : 'var(--bg-surface)',
                    display: 'flex', flexDirection: 'column', gap: '8px',
                    transition: 'background-color 150ms ease',
                  }}>
                    {/* Mode switcher + Channel pills + expand */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <button
                          type="button"
                          onClick={() => setComposerMode('REPLY')}
                          style={{
                            background: 'none', borderTop: 'none', borderLeft: 'none', borderRight: 'none', cursor: 'pointer',
                            fontSize: '12.5px', fontWeight: composerMode === 'REPLY' ? 700 : 500,
                            color: composerMode === 'REPLY' ? 'var(--brand-text)' : 'var(--text-muted)',
                            padding: '2px 0', borderBottom: composerMode === 'REPLY' ? '2px solid var(--brand-primary)' : '2px solid transparent',
                          }}
                        >
                          {isEn ? 'Customer Reply' : 'Phản hồi khách hàng'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setComposerMode('INTERNAL')}
                          style={{
                            background: 'none', borderTop: 'none', borderLeft: 'none', borderRight: 'none', cursor: 'pointer',
                            fontSize: '12.5px', fontWeight: composerMode === 'INTERNAL' ? 700 : 500,
                            color: composerMode === 'INTERNAL' ? 'var(--state-warning-text)' : 'var(--text-muted)',
                            padding: '2px 0', borderBottom: composerMode === 'INTERNAL' ? '2px solid var(--state-warning-text)' : '2px solid transparent',
                            display: 'flex', alignItems: 'center', gap: '4px',
                          }}
                        >
                          <LockKey size={13} weight="bold" />
                          <span>{isEn ? 'Internal Note' : 'Ghi chú nội bộ'}</span>
                        </button>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {composerMode === 'REPLY' ? (
                          availableComposerChannels.map((ch) => (
                            <button key={ch} type="button" onClick={() => setComposerChannel(ch)} style={chanBtnStyle(composerChannel === ch)}>
                              {ch === 'EMAIL' ? <><EnvelopeSimple size={13} weight="bold" /><span>E-mail</span></> :
                                ch === 'SMS' ? <><ChatCircleDots size={13} /><span>SMS</span></> :
                                  <><DeviceMobile size={13} /><span>In-App</span></>}
                            </button>
                          ))
                        ) : (
                          <span style={{ fontSize: '11px', color: 'var(--state-warning-text)', display: 'flex', alignItems: 'center', gap: '3px', fontWeight: 500 }}>
                            <LockKey size={12} /> {isEn ? 'Staff-only note' : 'Chỉ nhân sự nhìn thấy'}
                          </span>
                        )}
                        {composerMode === 'REPLY' && !activeConv?.isSystem && aiSuggestionAvailable && (
                          <button
                            type="button"
                            onClick={handleAiSuggest}
                            disabled={aiSuggesting}
                            title={isEn ? "Generate AI reply draft based on studio schedule & pricing" : "Gợi ý câu trả lời AI dựa trên lịch học & bảng giá của studio"}
                            style={{
                              background: 'var(--brand-surface)',
                              border: '1px solid var(--border-default)',
                              borderRadius: '6px',
                              padding: '4px 8px',
                              cursor: aiSuggesting ? 'not-allowed' : 'pointer',
                              color: 'var(--brand-text)',
                              fontSize: '11px',
                              fontWeight: 700,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <Sparkle size={13} weight="fill" style={{ color: '#F59E0B' }} />
                            <span>{aiSuggesting ? (isEn ? 'Drafting...' : 'Đang soạn...') : (isEn ? 'AI Suggest' : 'Gợi ý AI')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setIsComposerExpanded(true)}
                          title={isEn ? "Expand composer" : "Mở rộng khung soạn tin"}
                          style={{ background: 'none', border: '1px solid var(--border-default)', borderRadius: '6px', padding: '4px 6px', cursor: 'pointer', color: 'var(--text-muted)' }}
                        >
                          <ArrowsOut size={15} />
                        </button>
                      </div>
                    </div>

                    {/* Subject: ONLY for EMAIL when in REPLY mode */}
                    {composerMode === 'REPLY' && composerChannel === 'EMAIL' && (
                      <input
                        type="text" placeholder={isEn ? "Subject..." : "Tiêu đề..."}
                        value={composerSubject} onChange={(e) => setComposerSubject(e.target.value)}
                        style={{ padding: '6px 11px', borderRadius: '6px', border: '1px solid var(--border-default)', fontSize: '13px', outline: 'none', width: '100%' }}
                      />
                    )}

                    {/* Editor: textarea for SMS/In-App/Internal, contentEditable for Email Reply */}
                    <div style={{ position: 'relative' }}>
                      {composerMode === 'REPLY' && composerChannel === 'EMAIL' ? (
                        <div
                          ref={editorRef}
                          contentEditable
                          suppressContentEditableWarning
                          data-placeholder={isEn ? "Type an email message..." : "Nhập nội dung email..."}
                          className="inbox-editor"
                          onKeyUp={() => setComposerActiveFormats(updateActiveFormats())}
                          onMouseUp={() => setComposerActiveFormats(updateActiveFormats())}
                          style={{
                            minHeight: '60px', maxHeight: '120px', overflowY: 'auto',
                            padding: '9px 44px 9px 11px',
                            borderRadius: '8px', border: '1px solid var(--border-default)',
                            fontSize: '13px', outline: 'none', backgroundColor: 'var(--bg-surface)',
                          }}
                        />
                      ) : (
                        <textarea
                          value={plainMessageBody}
                          onChange={(e) => setPlainMessageBody(e.target.value)}
                          placeholder={
                            composerMode === 'INTERNAL'
                              ? (isEn ? "Write an internal note (visible only to studio staff)..." : "Viết ghi chú nội bộ (chỉ nhân viên studio nhìn thấy)...")
                              : (isEn
                                  ? (composerChannel === 'SMS' ? "Type an SMS message..." : "Type an in-app message...")
                                  : (composerChannel === 'SMS' ? "Nhập tin nhắn SMS..." : "Nhập tin nhắn in-app..."))
                          }
                          rows={2}
                          style={{
                            width: '100%', minHeight: '60px', maxHeight: '120px', resize: 'vertical',
                            padding: '9px 44px 9px 11px',
                            borderRadius: '8px',
                            border: composerMode === 'INTERNAL' ? '1px solid var(--state-warning-border)' : '1px solid var(--border-default)',
                            fontSize: '13px', outline: 'none',
                            backgroundColor: composerMode === 'INTERNAL' ? 'var(--state-warning-bg)' : 'var(--bg-surface)',
                            color: composerMode === 'INTERNAL' ? 'var(--state-warning-text)' : 'var(--text-primary)',
                            fontFamily: 'inherit',
                          }}
                        />
                      )}
                      <button
                        type="button"
                        onClick={handleSendMessage}
                        disabled={sending}
                        title={composerMode === 'INTERNAL' ? (isEn ? 'Save note' : 'Lưu ghi chú') : (isEn ? 'Send' : 'Gửi')}
                        style={{
                          position: 'absolute', right: '7px', bottom: '7px',
                          width: '30px', height: '30px', borderRadius: '6px',
                          backgroundColor: sending
                            ? 'var(--border-strong)'
                            : composerMode === 'INTERNAL' ? '#D97706' : 'var(--brand-primary)',
                          color: '#fff',
                          border: 'none', cursor: sending ? 'not-allowed' : 'pointer',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}
                      >
                        {composerMode === 'INTERNAL' ? <LockKey size={14} weight="bold" /> : <PaperPlaneTilt size={15} weight="bold" />}
                      </button>
                    </div>

                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      {composerMode === 'INTERNAL'
                        ? (isEn ? "Internal notes are never sent to the customer." : "Ghi chú nội bộ không bao giờ được gửi tới khách hàng.")
                        : (isEn ? "The customer will receive this message even if they've unsubscribed." : "Khách hàng sẽ nhận được tin nhắn này ngay cả khi đã hủy đăng ký.")}
                    </span>
                  </div>
                )}
              </>
            )}
          </div>

          {/* ── RIGHT: Detail Drawer ─────────────────────────── */}
          {showDetailDrawer && activeConv && !activeConv.isSystem && !isComposerExpanded && (
            <div
              className="inbox-detail-drawer"
              style={{
                width: '270px', borderLeft: '1px solid var(--border-default)',
                backgroundColor: 'var(--bg-surface)', display: 'flex', flexDirection: 'column',
                flexShrink: 0, padding: '18px 16px', gap: '18px', overflowY: 'auto',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button onClick={() => setShowDetailDrawer(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
                  <X size={18} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '6px' }}>
                <AvatarInitials name={resolveSubjectName(activeConv.subjectId, activeConv.subjectName)} size={64} />
                <h3 style={{ fontSize: '16px', fontWeight: 700, margin: '4px 0 0', color: 'var(--text-primary)' }}>
                  {resolveSubjectName(activeConv.subjectId, activeConv.subjectName)}
                </h3>
                {activeConv.subjectEmail && (
                  <span style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>{activeConv.subjectEmail}</span>
                )}
                {activeConv.subjectPhone && (
                  <span style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>{activeConv.subjectPhone}</span>
                )}

                {/* Assign staff */}
                <div style={{ position: 'relative', width: '100%', marginTop: '4px' }} ref={assignDropdownRef}>
                  <button
                    type="button"
                    onClick={() => setShowAssignDropdown(!showAssignDropdown)}
                    style={{
                      width: '100%', backgroundColor: 'var(--bg-surface-muted)', border: '1px solid var(--border-default)',
                      borderRadius: '8px', padding: '8px 12px', fontSize: '13px', fontWeight: 600,
                      color: 'var(--text-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                    }}
                  >
                    <UserIcon size={15} />
                    {activeConv.assignedStaffName || activeConv.assignedStaffProfileId
                      ? (isEn ? `Assigned: ${activeConv.assignedStaffName || 'Staff'}` : `Phụ trách: ${activeConv.assignedStaffName || 'Nhân sự'}`)
                      : (isEn ? 'Assign staff member' : 'Phân công nhân sự')}
                  </button>
                  {showAssignDropdown && (
                    <div style={{
                      position: 'absolute', top: '100%', left: 0, right: 0, marginTop: '4px',
                      backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-default)', borderRadius: '8px',
                      boxShadow: '0 10px 25px rgba(0,0,0,0.1)', zIndex: 100, padding: '4px',
                      maxHeight: '200px', overflowY: 'auto',
                    }}>
                      {staffMembers.length === 0 ? (
                        <div style={{ padding: '10px', fontSize: '12px', color: 'var(--text-muted)', textAlign: 'center' }}>
                          {isEn ? 'No staff members' : 'Không có nhân viên'}
                        </div>
                      ) : (
                        staffMembers.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => handleAssignStaff(s.id)}
                            style={{
                              width: '100%', textAlign: 'left', padding: '7px 10px', borderRadius: '5px',
                              border: 'none', background: 'none', fontSize: '12.5px', color: 'var(--text-primary)',
                              cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '1px',
                            }}
                            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-hover)' }}
                            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
                          >
                            <span style={{ fontWeight: 600 }}>{s.fullName}</span>
                            {s.email && <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{s.email}</span>}
                          </button>
                        ))
                      )}
                      <div style={{ height: '1px', backgroundColor: 'var(--bg-surface-muted)', margin: '4px 0' }} />
                      <button
                        type="button"
                        onClick={() => handleAssignStaff(null)}
                        style={{ width: '100%', textAlign: 'left', padding: '7px 10px', borderRadius: '5px', border: 'none', background: 'none', fontSize: '12px', color: 'var(--state-danger-text)', cursor: 'pointer', fontWeight: 600 }}
                      >
                        {isEn ? 'Unassign' : 'Bỏ phân công'}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div style={{ height: '1px', backgroundColor: 'var(--bg-surface-muted)' }} />

              {/* Subject specific details without mock data */}
              {activeConv.subjectType === 'CUSTOMER' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', width: '100%' }}>
                  <a
                    href={`/customers/${activeConv.subjectId}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--brand-surface)',
                      color: 'var(--brand-text)',
                      border: '1px solid var(--border-default)',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      textDecoration: 'none',
                      width: '100%',
                    }}
                  >
                    <span>{isEn ? 'View customer profile' : 'Xem hồ sơ khách hàng'}</span>
                    <ArrowSquareOut size={14} weight="bold" />
                  </a>

                  <div>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                      {isEn ? 'Customer info' : 'Thông tin khách hàng'}
                    </span>
                    <div style={{ marginTop: '8px', fontSize: '12.5px', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--text-muted)' }}>{isEn ? 'Status:' : 'Trạng thái:'}</span>
                        <span style={{ fontWeight: 600, color: '#10B981', backgroundColor: 'var(--state-success-bg)', padding: '1px 8px', borderRadius: '12px', fontSize: '11px' }}>
                          {isEn ? 'Active' : 'Hoạt động'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--text-muted)' }}>{isEn ? 'Channel:' : 'Kênh:'}</span>
                        <span style={{ fontWeight: 600 }}>{activeConv.channel}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--text-muted)' }}>{isEn ? 'Messages:' : 'Tổng tin nhắn:'}</span>
                        <span style={{ fontWeight: 600 }}>{activeConv.messages.length}</span>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', width: '100%' }}>
                  <div>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                      {isEn ? 'Instructor info' : 'Thông tin giáo viên'}
                    </span>
                    <div style={{ marginTop: '8px', fontSize: '12.5px', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--text-muted)' }}>{isEn ? 'Role:' : 'Vai trò:'}</span>
                        <span style={{ fontWeight: 600 }}>{isEn ? 'Instructor' : 'Giáo viên'}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--text-muted)' }}>{isEn ? 'Status:' : 'Trạng thái:'}</span>
                        <span style={{ fontWeight: 600, color: '#10B981', backgroundColor: 'var(--state-success-bg)', padding: '1px 8px', borderRadius: '12px', fontSize: '11px' }}>
                          {isEn ? 'Active' : 'Đang giảng dạy'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--text-muted)' }}>{isEn ? 'Messages:' : 'Tổng tin nhắn:'}</span>
                        <span style={{ fontWeight: 600 }}>{activeConv.messages.length}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── Group Message Modal ───────────────────────────── */}
        {showGroupModal && (
          <div style={{
            position: 'fixed', inset: 0, zIndex: 99999,
            backgroundColor: 'rgba(15,23,42,0.45)', backdropFilter: 'blur(3px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px',
          }}>
            <div style={{
              backgroundColor: 'var(--bg-surface)', borderRadius: '16px',
              width: '100%', maxWidth: '660px', maxHeight: '92vh',
              boxShadow: '0 20px 50px rgba(0,0,0,0.2)',
              display: 'flex', flexDirection: 'column', overflow: 'hidden',
            }}>
              {/* Modal header */}
              <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border-default)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <h2 style={{ fontSize: '18px', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                  {activeTab === 'INSTRUCTORS'
                    ? (isEn ? 'Send message to instructors' : 'Gửi tin nhắn cho giáo viên')
                    : (isEn ? 'Send message to customers' : 'Gửi tin nhắn cho khách hàng')}
                </h2>
                <button type="button" aria-label={isEn ? 'Close message composer' : 'Đóng cửa sổ soạn tin'} onClick={() => setShowGroupModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: '4px' }}><X size={20} /></button>
              </div>

              {/* Form */}
              <form onSubmit={handleSendGroupMessage} style={{ padding: '20px 24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* Send to */}
                <div>
                  <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: '6px' }}>
                    {isEn ? 'Send to' : 'Người nhận'}
                  </label>
                  <div style={{ position: 'relative' }} ref={dropdownRef}>
                    <div
                      onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        padding: '8px 12px', borderRadius: '8px',
                        border: isDropdownOpen ? '2px solid var(--brand-primary)' : '1px solid var(--border-strong)',
                        cursor: 'pointer', minHeight: '40px', flexWrap: 'wrap', gap: '4px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1, flexWrap: 'wrap' }}>
                        {sendToAll ? (
                          <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--brand-text)' }}>
                            {activeTab === 'INSTRUCTORS'
                              ? (isEn ? `All instructors (${teachers.length} recipients)` : `Tất cả giáo viên (${teachers.length} người)`)
                              : (isEn ? `All customers (${contacts.length} recipients)` : `Tất cả khách hàng (${contacts.length} người)`)}
                          </span>
                        ) : selectedContacts.length > 0 ? (
                          selectedContacts.map((c) => (
                            <span key={c.id} style={{ backgroundColor: 'var(--brand-surface)', color: 'var(--brand-text)', padding: '2px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              {c.fullName}
                              <X size={11} style={{ cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); setSelectedContacts(selectedContacts.filter((x) => x.id !== c.id)) }} />
                            </span>
                          ))
                        ) : (
                          <span style={{ fontSize: '13.5px', color: 'var(--text-muted)' }}>{isEn ? 'Select recipients...' : 'Chọn người nhận...'}</span>
                        )}
                      </div>
                      <CaretDown size={16} color="#64748B" />
                    </div>

                    {isDropdownOpen && (
                      <div style={{
                        position: 'absolute', top: '100%', left: 0, right: 0, marginTop: '4px',
                        backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-default)',
                        borderRadius: '10px', boxShadow: '0 10px 25px rgba(0,0,0,0.1)',
                        zIndex: 200, maxHeight: '220px', overflowY: 'auto', padding: '6px',
                      }}>
                        <div style={{ padding: '6px 6px 8px' }}>
                          <input
                            type="text" autoFocus
                            placeholder={activeTab === 'INSTRUCTORS' ? (isEn ? 'Search instructor name, email...' : 'Tìm tên giáo viên, email...') : (isEn ? 'Search customer name, email...' : 'Tìm tên khách hàng, email...')}
                            value={contactSearchInput} onChange={(e) => setContactSearchInput(e.target.value)}
                            style={{ width: '100%', padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '13px', outline: 'none' }}
                          />
                        </div>
                        {filteredDropdownContacts.map((c) => {
                          const sel = selectedContacts.some((x) => x.id === c.id)
                          return (
                            <div key={c.id} onClick={() => {
                              setSendToAll(false)
                              if (sel) setSelectedContacts(selectedContacts.filter((x) => x.id !== c.id))
                              else setSelectedContacts([...selectedContacts, c])
                            }}
                              style={{
                                padding: '8px 10px', borderRadius: '6px', cursor: 'pointer',
                                backgroundColor: sel ? 'var(--brand-surface)' : 'transparent',
                                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                              }}>
                              <div>
                                <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>{c.fullName}</div>
                                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{c.email || c.phone || (isEn ? 'No info' : 'Chưa có thông tin')}</div>
                              </div>
                              {sel && <Check size={15} color="#4F46E5" weight="bold" />}
                            </div>
                          )
                        })}
                        {filteredDropdownContacts.length === 0 && (
                          <div style={{ padding: '12px', textAlign: 'center', fontSize: '12.5px', color: 'var(--text-muted)' }}>{isEn ? 'No results found' : 'Không tìm thấy'}</div>
                        )}
                      </div>
                    )}
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', marginTop: '8px', fontSize: '13px', color: 'var(--text-secondary)' }}>
                    <input type="checkbox" checked={sendToAll} onChange={(e) => { setSendToAll(e.target.checked); if (e.target.checked) setSelectedContacts([]) }} style={{ accentColor: '#4F46E5' }} />
                    {activeTab === 'INSTRUCTORS'
                      ? (isEn ? `Send to all your instructors (${teachers.length})` : `Gửi cho tất cả giáo viên (${teachers.length})`)
                      : (isEn ? `Send to all your customers (${contacts.length})` : `Gửi cho tất cả khách hàng (${contacts.length})`)}
                  </label>
                </div>

                {/* Channel */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', minWidth: '60px' }}>{isEn ? 'Channel' : 'Kênh gửi'}</label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    {availableModalChannels.map((ch) => (
                      <button key={ch} type="button" onClick={() => setModalChannel(ch)} style={chanBtnStyle(modalChannel === ch)}>
                        {ch === 'EMAIL' ? <><EnvelopeSimple size={14} weight="bold" /><span>E-mail</span></> :
                          ch === 'SMS' ? <><ChatCircleDots size={14} /><span>SMS</span></> :
                            <><DeviceMobile size={14} /><span>In-App</span></>}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Reply to: Only for EMAIL */}
                {modalChannel === 'EMAIL' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', minWidth: '60px' }}>{isEn ? 'Reply to' : 'Gửi từ'}</label>
                    <input type="email" value={modalReplyToEmail} onChange={(e) => setModalReplyToEmail(e.target.value)}
                      style={{ flex: 1, padding: '7px 11px', borderRadius: '7px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '13px', outline: 'none' }} />
                  </div>
                )}

                {/* Subject: Only for EMAIL */}
                {modalChannel === 'EMAIL' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', minWidth: '60px' }}>{isEn ? 'Subject' : 'Tiêu đề'}</label>
                    <input type="text" placeholder={isEn ? 'Subject...' : 'Tiêu đề...'} value={modalSubject} onChange={(e) => setModalSubject(e.target.value)}
                      style={{ flex: 1, padding: '7px 11px', borderRadius: '7px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '13px', outline: 'none' }} />
                  </div>
                )}

                {/* Send copy: Only for EMAIL */}
                {modalChannel === 'EMAIL' && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', color: 'var(--text-secondary)' }}>
                    <input type="checkbox" checked={modalSendCopy} onChange={(e) => setModalSendCopy(e.target.checked)} style={{ accentColor: '#4F46E5' }} />
                    {isEn ? 'Send me a copy' : 'Gửi cho tôi một bản sao'}
                  </label>
                )}

                {/* Editor */}
                {modalChannel === 'EMAIL' ? (
                  <div style={{ border: '1px solid var(--border-strong)', borderRadius: '10px', overflow: 'hidden' }}>
                    <RichToolbar
                      headingMenuRef={modalHeadingRef}
                      showHeadingMenu={showModalHeadingMenu}
                      setShowHeadingMenu={setShowModalHeadingMenu}
                      activeFormats={modalActiveFormats}
                    />
                    <div
                      ref={modalEditorRef}
                      contentEditable
                      suppressContentEditableWarning
                      data-placeholder={isEn ? 'Type message body...' : 'Soạn nội dung tin nhắn...'}
                      className="inbox-editor"
                      onKeyUp={() => setModalActiveFormats(updateActiveFormats())}
                      onMouseUp={() => setModalActiveFormats(updateActiveFormats())}
                      style={{ minHeight: '140px', maxHeight: '240px', overflowY: 'auto', padding: '13px 14px', fontSize: '13.5px', lineHeight: '1.6', outline: 'none' }}
                    />
                  </div>
                ) : (
                  <div style={{ border: '1px solid var(--border-strong)', borderRadius: '10px', overflow: 'hidden' }}>
                    <textarea
                      value={modalPlainBody}
                      onChange={(e) => setModalPlainBody(e.target.value)}
                      placeholder={
                        isEn
                          ? (modalChannel === 'SMS' ? 'Type SMS message...' : 'Type in-app message...')
                          : (modalChannel === 'SMS' ? 'Nhập nội dung tin nhắn SMS...' : 'Nhập nội dung tin nhắn in-app...')
                      }
                      rows={5}
                      style={{
                        width: '100%', resize: 'none',
                        padding: '13px 14px', fontSize: '13.5px', lineHeight: '1.6', outline: 'none', border: 'none',
                        backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)',
                        fontFamily: 'inherit',
                      }}
                    />
                    {modalChannel === 'SMS' && (
                      <div style={{ padding: '6px 14px', fontSize: '11.5px', color: 'var(--text-muted)', borderTop: '1px solid var(--border-subtle)', textAlign: 'right' }}>
                        {modalPlainBody.length} {isEn ? 'characters' : 'ký tự'} ({Math.ceil(modalPlainBody.length / 160) || 1} SMS)
                      </div>
                    )}
                  </div>
                )}

                {/* Bottom row */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: modalChannel === 'EMAIL' ? 'space-between' : 'flex-end', paddingTop: '4px', gap: '10px' }}>
                  {modalChannel === 'EMAIL' && (
                    <button type="button" onClick={() => handleSendTestEmail(modalReplyToEmail)} disabled={sendingTestEmail || !emailActorReady}
                      style={{ padding: '7px 13px', borderRadius: '8px', border: '1.5px solid var(--brand-primary)', backgroundColor: 'transparent', color: 'var(--brand-text)', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'normal', overflowWrap: 'anywhere', minWidth: 0 }}>
                      {isEn ? `Send test email to ${modalReplyToEmail}` : `Gửi email thử nghiệm tới ${modalReplyToEmail}`}
                    </button>
                  )}
                  <button type="submit" disabled={modalSending}
                    style={{
                      width: '42px', height: '42px', flexShrink: 0, borderRadius: '50%',
                      backgroundColor: modalSending ? '#A5B4FC' : '#4F46E5', color: '#fff',
                      border: 'none', cursor: modalSending ? 'not-allowed' : 'pointer',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      boxShadow: '0 4px 12px rgba(79,70,229,0.3)',
                    }}>
                    <PaperPlaneTilt size={19} weight="bold" />
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ── Shared Feedback Modal ────────────────────────── */}
        <FeedbackModal open={showFeedbackModal} onClose={() => setShowFeedbackModal(false)} />
      </div>
    </>
  )
}
