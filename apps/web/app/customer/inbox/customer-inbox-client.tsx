'use client'

import React, { useState, useEffect, useRef, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslations, useLocale } from 'next-intl'
import {
  ChatCircleDots,
  PaperPlaneRight,
  MagnifyingGlass,
  Plus,
  ArrowLeft,
  Check,
  Buildings,
  SpinnerGap,
  X,
  ChatTeardropDots,
  ArrowSquareOut,
  Sparkle,
} from '@phosphor-icons/react'

interface LastMessage {
  id: string
  body: string
  direction: 'INBOUND' | 'OUTBOUND'
  senderType: 'CUSTOMER' | 'STAFF' | 'SYSTEM'
  sentAt: string
}

interface ConversationSummary {
  id: string
  organizationId: string
  studioName: string
  studioSlug: string
  studioLogo: string | null
  status: string
  latestMessageAt: string
  lastMessage: LastMessage | null
  unreadCount: number
}

interface AvailableStudio {
  id: string
  name: string
  slug: string
  logo: string | null
  isEnrolled: boolean
  hasExistingConversation: boolean
}

interface MessageItem {
  id: string
  direction: 'INBOUND' | 'OUTBOUND'
  senderType: 'CUSTOMER' | 'STAFF' | 'SYSTEM'
  senderName: string
  senderAvatar: string | null
  body: string
  sentAt: string
  channel: string
  isFromCustomer: boolean
}

function formatRelativeTime(iso: string | null | undefined, isEn: boolean): string {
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
  if (diffD === 1) return isEn ? 'Yesterday' : 'Hôm qua'
  if (diffD < 7) return isEn ? `${diffD}d` : `${diffD}n`
  return d.toLocaleDateString(isEn ? 'en-US' : 'vi-VN', {
    day: '2-digit',
    month: '2-digit',
  })
}

function formatMessageTime(iso: string | null | undefined, isEn: boolean): string {
  if (!iso) return ''
  const d = new Date(iso)
  return d.toLocaleTimeString(isEn ? 'en-US' : 'vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

function getDateDividerLabel(iso: string, isEn: boolean): string {
  const d = new Date(iso)
  const today = new Date()
  if (d.toDateString() === today.toDateString()) {
    return isEn ? 'Today' : 'Hôm nay'
  }
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (d.toDateString() === yesterday.toDateString()) {
    return isEn ? 'Yesterday' : 'Hôm qua'
  }
  return d.toLocaleDateString(isEn ? 'en-US' : 'vi-VN', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

export default function CustomerInboxClient() {
  const t = useTranslations('customerInbox')
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()

  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [messageInput, setMessageInput] = useState('')
  const [isNewModalOpen, setIsNewModalOpen] = useState(false)
  const [selectedStudioForNewChat, setSelectedStudioForNewChat] = useState<string | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // 1. Fetch conversations list and available studios
  const {
    data: inboxData,
    isLoading: loadingConversations,
  } = useQuery<{
    success: boolean
    conversations: ConversationSummary[]
    availableStudios: AvailableStudio[]
  }>({
    queryKey: ['customer-inbox-conversations'],
    queryFn: async () => {
      const res = await fetch('/api/customer/inbox')
      if (!res.ok) throw new Error('Failed to fetch inbox')
      return res.json()
    },
    refetchInterval: 8000,
  })

  const conversations = useMemo(() => inboxData?.conversations || [], [inboxData])
  const availableStudios = useMemo(() => inboxData?.availableStudios || [], [inboxData])

  // Automatically select the first conversation on desktop if none selected
  useEffect(() => {
    if (!selectedConversationId && conversations.length > 0 && typeof window !== 'undefined' && window.innerWidth >= 768) {
      setSelectedConversationId(conversations[0]?.id ?? null)
    }
  }, [conversations, selectedConversationId])

  // 2. Fetch messages for active conversation
  const {
    data: activeConversationData,
    isLoading: loadingMessages,
  } = useQuery<{
    success: boolean
    conversation: { id: string; organizationId: string; status: string }
    studio: { id: string; name: string; slug: string; logo: string | null }
    messages: MessageItem[]
  }>({
    queryKey: ['customer-inbox-messages', selectedConversationId],
    queryFn: async () => {
      if (!selectedConversationId) return null
      const res = await fetch(`/api/customer/inbox/${selectedConversationId}`)
      if (!res.ok) throw new Error('Failed to fetch conversation')
      return res.json()
    },
    enabled: !!selectedConversationId,
    refetchInterval: 4000,
  })

  const messages = activeConversationData?.messages || []
  const activeStudio = activeConversationData?.studio || null

  // Auto scroll to bottom when messages update
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages.length, selectedConversationId])

  // Filter conversations
  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return conversations
    return conversations.filter(
      (c) =>
        c.studioName.toLowerCase().includes(q) ||
        (c.lastMessage?.body && c.lastMessage.body.toLowerCase().includes(q)),
    )
  }, [conversations, searchQuery])

  // 3. Send Message Mutation
  const sendMessageMutation = useMutation({
    mutationFn: async ({
      orgId,
      convId,
      text,
    }: {
      orgId?: string
      convId?: string
      text: string
    }) => {
      const res = await fetch('/api/customer/inbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: orgId,
          conversationId: convId,
          message: text,
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'Failed to send message')
      }
      return res.json()
    },
    onSuccess: (data) => {
      setMessageInput('')
      if (data.conversationId && data.conversationId !== selectedConversationId) {
        setSelectedConversationId(data.conversationId)
      }
      queryClient.invalidateQueries({ queryKey: ['customer-inbox-conversations'] })
      queryClient.invalidateQueries({ queryKey: ['customer-inbox-unread-count'] })
      if (data.conversationId) {
        queryClient.invalidateQueries({ queryKey: ['customer-inbox-messages', data.conversationId] })
      }
      setIsNewModalOpen(false)
      setSelectedStudioForNewChat(null)
    },
  })

  const handleSendMessage = (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    const trimmed = messageInput.trim()
    if (!trimmed || sendMessageMutation.isPending) return

    if (selectedConversationId) {
      sendMessageMutation.mutate({
        convId: selectedConversationId,
        text: trimmed,
      })
    } else if (selectedStudioForNewChat) {
      sendMessageMutation.mutate({
        orgId: selectedStudioForNewChat,
        text: trimmed,
      })
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSendMessage()
    }
  }

  // Handle starting a conversation from modal
  const handleStartConversationWithStudio = (studio: AvailableStudio) => {
    const existing = conversations.find((c) => c.organizationId === studio.id)
    if (existing) {
      setSelectedConversationId(existing.id)
      setIsNewModalOpen(false)
    } else {
      setSelectedStudioForNewChat(studio.id)
      setSelectedConversationId(null)
      setIsNewModalOpen(false)
      // Focus textarea
      setTimeout(() => textareaRef.current?.focus(), 100)
    }
  }

  // Group messages by date
  const groupedMessages = useMemo(() => {
    const groups: { dateLabel: string; items: MessageItem[] }[] = []
    let currentLabel = ''
    let currentGroup: MessageItem[] = []

    messages.forEach((msg) => {
      const label = getDateDividerLabel(msg.sentAt, isEn)
      if (label !== currentLabel) {
        if (currentGroup.length > 0) {
          groups.push({ dateLabel: currentLabel, items: currentGroup })
        }
        currentLabel = label
        currentGroup = [msg]
      } else {
        currentGroup.push(msg)
      }
    })
    if (currentGroup.length > 0) {
      groups.push({ dateLabel: currentLabel, items: currentGroup })
    }
    return groups
  }, [messages, isEn])

  // Quick prompt templates
  const quickPrompts = [
    t('quickPrompt1'),
    t('quickPrompt2'),
    t('quickPrompt3'),
  ]

  return (
    <div className="flex flex-col h-[calc(100vh-140px)] min-h-[580px] max-h-[880px] w-full bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl shadow-xs overflow-hidden">
      {/* ── Main Pane Container (Two-Columns) ── */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* ── LEFT COLUMN: Conversations List ── */}
        <aside
          className={`w-full md:w-[320px] lg:w-[360px] flex-shrink-0 flex flex-col border-r border-[var(--border-default)] bg-[var(--bg-surface)] ${
            selectedConversationId ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* Header */}
          <div className="p-3.5 border-b border-[var(--border-default)] flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="text-base font-semibold text-[var(--text-primary)] font-manrope">
                  {t('title')}
                </h1>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                  In-App
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)] line-clamp-1">
                {t('subtitle')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsNewModalOpen(true)}
              className="p-1.5 rounded-lg bg-[var(--brand-primary)] text-white hover:opacity-90 transition-all flex items-center justify-center shrink-0 cursor-pointer shadow-xs"
              title={t('newMessage')}
              aria-label={t('newMessage')}
            >
              <Plus size={16} weight="bold" />
            </button>
          </div>

          {/* Search bar */}
          <div className="p-2.5 border-b border-[var(--border-default)] bg-[var(--bg-app)]/50">
            <div className="relative flex items-center">
              <MagnifyingGlass
                size={15}
                weight="bold"
                className="absolute left-2.5 text-[var(--text-muted)] pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-lg text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X size={13} weight="bold" />
                </button>
              )}
            </div>
          </div>

          {/* Conversations Scroll Area */}
          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-default)]/60">
            {loadingConversations ? (
              <div className="flex flex-col items-center justify-center h-48 gap-2 text-[var(--text-muted)]">
                <SpinnerGap size={20} className="animate-spin text-[var(--brand-primary)]" />
                <span className="text-xs">Đang tải cuộc trò chuyện...</span>
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="p-6 text-center flex flex-col items-center justify-center h-56 gap-2">
                <div className="w-10 h-10 rounded-full bg-[var(--bg-surface-muted)] flex items-center justify-center text-[var(--text-muted)]">
                  <ChatTeardropDots size={22} weight="duotone" />
                </div>
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  {t('noConversations')}
                </h3>
                <p className="text-[11px] text-[var(--text-muted)] max-w-[220px]">
                  {t('noConversationsDesc')}
                </p>
                <button
                  type="button"
                  onClick={() => setIsNewModalOpen(true)}
                  className="mt-2 px-3 py-1.5 text-xs font-medium rounded-lg bg-[var(--brand-surface)] text-[var(--brand-text)] hover:opacity-90 transition-all cursor-pointer flex items-center gap-1.5"
                >
                  <Plus size={13} weight="bold" />
                  <span>{t('newMessage')}</span>
                </button>
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isSelected = selectedConversationId === conv.id
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => {
                      setSelectedConversationId(conv.id)
                      setSelectedStudioForNewChat(null)
                    }}
                    className={`w-full text-left p-3 flex items-start gap-3 transition-colors cursor-pointer relative ${
                      isSelected
                        ? 'bg-[var(--brand-surface)] text-[var(--brand-text)]'
                        : 'hover:bg-[var(--bg-surface-muted)] text-[var(--text-primary)]'
                    }`}
                  >
                    {/* Studio Logo / Avatar */}
                    <div className="relative shrink-0">
                      <div className="w-10 h-10 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden flex items-center justify-center text-xs font-bold font-manrope">
                        {conv.studioLogo ? (
                          <img
                            src={conv.studioLogo}
                            alt={conv.studioName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-[var(--brand-text)]">
                            {conv.studioName.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                      </div>
                      {conv.unreadCount > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 w-3 h-3 bg-[#2563EB] rounded-full border-2 border-[var(--bg-surface)]" />
                      )}
                    </div>

                    {/* Details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="text-xs font-semibold truncate text-[var(--text-primary)]">
                          {conv.studioName}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                          {formatRelativeTime(conv.latestMessageAt, isEn)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <p
                          className={`text-xs truncate ${
                            conv.unreadCount > 0
                              ? 'font-semibold text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {conv.lastMessage ? (
                            <>
                              {conv.lastMessage.direction === 'INBOUND' ? (
                                <span className="text-[var(--text-muted)]">{isEn ? 'You: ' : 'Bạn: '}</span>
                              ) : null}
                              {conv.lastMessage.body}
                            </>
                          ) : (
                            <span className="italic text-[var(--text-muted)]">
                              {isEn ? 'No messages yet' : 'Chưa có tin nhắn'}
                            </span>
                          )}
                        </p>

                        {conv.unreadCount > 0 && (
                          <span className="shrink-0 px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-[#2563EB] text-white leading-none">
                            {conv.unreadCount > 9 ? '9+' : conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </aside>

        {/* ── RIGHT COLUMN: Active Chat Pane ── */}
        <section
          className={`flex-1 flex flex-col bg-[var(--bg-app)] min-w-0 ${
            selectedConversationId || selectedStudioForNewChat
              ? 'flex'
              : 'hidden md:flex'
          }`}
        >
          {selectedConversationId || selectedStudioForNewChat ? (
            <>
              {/* Chat Header */}
              <div className="p-3 md:px-5 py-3 border-b border-[var(--border-default)] bg-[var(--bg-surface)] flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  {/* Mobile Back Button */}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedConversationId(null)
                      setSelectedStudioForNewChat(null)
                    }}
                    className="md:hidden p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
                    aria-label="Back to conversations"
                  >
                    <ArrowLeft size={18} weight="bold" />
                  </button>

                  {/* Studio Info */}
                  <div className="w-9 h-9 rounded-full border border-[var(--border-default)] overflow-hidden bg-[var(--bg-surface-muted)] flex items-center justify-center shrink-0">
                    {activeStudio?.logo ? (
                      <img
                        src={activeStudio.logo}
                        alt={activeStudio.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Buildings size={18} className="text-[var(--brand-primary)]" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate font-manrope">
                        {activeStudio?.name ||
                          availableStudios.find((s) => s.id === selectedStudioForNewChat)?.name ||
                          'Studio'}
                      </h2>
                      <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                        In-App
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />
                      <span>{t('online')}</span>
                    </div>
                  </div>
                </div>

                {/* Studio link if slug available */}
                {activeStudio?.slug && (
                  <a
                    href={`/${activeStudio.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="hidden sm:flex items-center gap-1 text-xs text-[var(--brand-text)] hover:underline"
                  >
                    <span>{isEn ? 'View studio' : 'Trang studio'}</span>
                    <ArrowSquareOut size={13} weight="bold" />
                  </a>
                )}
              </div>

              {/* Message Feed Container */}
              <div className="flex-1 p-3 md:p-5 overflow-y-auto space-y-4">
                {loadingMessages && !messages.length ? (
                  <div className="flex flex-col items-center justify-center h-48 gap-2 text-[var(--text-muted)]">
                    <SpinnerGap size={22} className="animate-spin text-[var(--brand-primary)]" />
                    <span className="text-xs">Đang tải tin nhắn...</span>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full min-h-[220px] text-center p-6 text-[var(--text-muted)]">
                    <div className="w-12 h-12 rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] flex items-center justify-center mb-2 text-[var(--brand-primary)] shadow-xs">
                      <Sparkle size={24} weight="duotone" />
                    </div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">
                      {isEn ? 'Start a conversation' : 'Bắt đầu cuộc trò chuyện'}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] max-w-xs mt-1">
                      {isEn
                        ? 'Send your questions about schedules, workshops, or memberships directly to the studio.'
                        : 'Gửi thắc mắc về lịch học, workshop hoặc gói tập trực tiếp tới ban quản lý studio.'}
                    </p>
                  </div>
                ) : (
                  groupedMessages.map((group) => (
                    <div key={group.dateLabel} className="space-y-3">
                      {/* Date Divider */}
                      <div className="flex items-center justify-center my-3">
                        <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg-surface-muted)] text-[10px] font-medium text-[var(--text-muted)] shadow-2xs">
                          {group.dateLabel}
                        </span>
                      </div>

                      {/* Messages within group */}
                      {group.items.map((msg) => {
                        const isCustomer = msg.direction === 'INBOUND'

                        return (
                          <div
                            key={msg.id}
                            className={`flex items-end gap-2 ${
                              isCustomer ? 'justify-end' : 'justify-start'
                            }`}
                          >
                            {/* Left avatar for studio/staff */}
                            {!isCustomer && (
                              <div className="w-7 h-7 rounded-full bg-[var(--bg-surface-muted)] border border-[var(--border-default)] overflow-hidden flex items-center justify-center shrink-0 mb-1">
                                {msg.senderAvatar ? (
                                  <img
                                    src={msg.senderAvatar}
                                    alt={msg.senderName}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <Buildings size={14} className="text-[var(--text-muted)]" />
                                )}
                              </div>
                            )}

                            {/* Message Bubble */}
                            <div className={`max-w-[75%] md:max-w-[65%] flex flex-col ${isCustomer ? 'items-end' : 'items-start'}`}>
                              {!isCustomer && (
                                <span className="text-[10px] text-[var(--text-muted)] font-medium mb-1 px-1">
                                  {msg.senderName}
                                </span>
                              )}

                              <div
                                className={`p-3 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap break-words shadow-2xs ${
                                  isCustomer
                                    ? 'bg-[#2563EB] text-white rounded-br-xs'
                                    : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-bl-xs'
                                }`}
                              >
                                {msg.body}
                              </div>

                              {/* Time + Status */}
                              <div className="flex items-center gap-1 mt-1 px-1 text-[10px] text-[var(--text-muted)]">
                                <span>{formatMessageTime(msg.sentAt, isEn)}</span>
                                {isCustomer && (
                                  <Check size={12} weight="bold" className="text-blue-500" />
                                )}
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Quick Action Chips */}
              <div className="px-3 md:px-5 py-2 border-t border-[var(--border-default)]/60 bg-[var(--bg-surface)]/50 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => {
                      setMessageInput((prev) => (prev ? `${prev} - ${prompt}` : prompt))
                      textareaRef.current?.focus()
                    }}
                    className="px-2.5 py-1 text-[11px] rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] whitespace-nowrap transition-all cursor-pointer shrink-0"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              {/* Message Composer Footer */}
              <form
                onSubmit={handleSendMessage}
                className="p-3 md:px-5 border-t border-[var(--border-default)] bg-[var(--bg-surface)] flex items-end gap-2"
              >
                <div className="flex-1 relative">
                  <textarea
                    ref={textareaRef}
                    rows={1}
                    value={messageInput}
                    onChange={(e) => setMessageInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={t('typeMessage')}
                    className="w-full resize-none py-2 px-3.5 text-xs bg-[var(--bg-app)] border border-[var(--border-default)] rounded-xl text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] max-h-28 transition-all"
                    style={{ minHeight: '38px' }}
                  />
                </div>

                <button
                  type="submit"
                  disabled={!messageInput.trim() || sendMessageMutation.isPending}
                  className="h-[38px] px-3.5 rounded-xl bg-[#2563EB] text-white hover:bg-blue-600 disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center justify-center shrink-0 cursor-pointer shadow-xs gap-1.5 font-medium text-xs"
                >
                  {sendMessageMutation.isPending ? (
                    <SpinnerGap size={16} className="animate-spin" />
                  ) : (
                    <>
                      <span>{t('send')}</span>
                      <PaperPlaneRight size={15} weight="bold" />
                    </>
                  )}
                </button>
              </form>
            </>
          ) : (
            /* Empty State: No Conversation Selected */
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[var(--bg-surface)]">
              <div className="w-16 h-16 rounded-2xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] flex items-center justify-center text-[var(--brand-primary)] mb-3 shadow-xs">
                <ChatCircleDots size={32} weight="duotone" />
              </div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)] font-manrope">
                {t('selectConversation')}
              </h2>
              <p className="text-xs text-[var(--text-muted)] max-w-sm mt-1">
                {isEn
                  ? 'Choose a studio from the list or start a new conversation to ask questions and get direct updates.'
                  : 'Chọn studio từ danh sách bên trái hoặc nhấn nút "Nhắn tin mới" để trao đổi trực tiếp với huấn luyện viên.'}
              </p>
              <button
                type="button"
                onClick={() => setIsNewModalOpen(true)}
                className="mt-4 px-4 py-2 text-xs font-semibold rounded-lg bg-[var(--brand-primary)] text-white hover:opacity-90 transition-all cursor-pointer flex items-center gap-1.5 shadow-xs"
              >
                <Plus size={14} weight="bold" />
                <span>{t('newMessage')}</span>
              </button>
            </div>
          )}
        </section>
      </div>

      {/* ── NEW MESSAGE / STUDIO SELECTOR MODAL ── */}
      {isNewModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl max-w-md w-full shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
            {/* Modal Header */}
            <div className="p-4 border-b border-[var(--border-default)] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)] font-manrope">
                  {t('chooseStudio')}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {isEn
                    ? 'Select a studio to start a direct message thread'
                    : 'Chọn studio bạn muốn gửi tin nhắn trao đổi'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsNewModalOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                <X size={16} weight="bold" />
              </button>
            </div>

            {/* Modal Studios List */}
            <div className="p-3 overflow-y-auto divide-y divide-[var(--border-default)]/60 space-y-1">
              {availableStudios.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                  {t('noStudioJoined')}
                </div>
              ) : (
                availableStudios.map((studio) => (
                  <button
                    key={studio.id}
                    type="button"
                    onClick={() => handleStartConversationWithStudio(studio)}
                    className="w-full text-left p-3 rounded-lg hover:bg-[var(--bg-surface-muted)] transition-colors flex items-center justify-between gap-3 cursor-pointer group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden flex items-center justify-center shrink-0">
                        {studio.logo ? (
                          <img
                            src={studio.logo}
                            alt={studio.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Buildings size={18} className="text-[var(--brand-primary)]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[var(--text-primary)] group-hover:text-[var(--brand-primary)] transition-colors truncate">
                            {studio.name}
                          </span>
                          {studio.isEnrolled && (
                            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 font-medium">
                              {isEn ? 'Enrolled' : 'Đã tham gia'}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-[var(--text-muted)] truncate block">
                          /{studio.slug}
                        </span>
                      </div>
                    </div>

                    <span className="text-xs text-[var(--brand-primary)] font-medium shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                      {t('startChat')} &rarr;
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
