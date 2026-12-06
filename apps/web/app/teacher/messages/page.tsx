'use client'

import { useState, type FormEvent } from 'react'
import { useLocale } from 'next-intl'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PaperPlaneTilt, Plus } from '@phosphor-icons/react'

interface Message {
  id: string
  body: string
  senderType: string
  senderId: string | null
  receivedAt: string
}

interface Conversation {
  id: string
  status: string
  latestMessageAt: string | null
  hasOlderMessages: boolean
  messages: Message[]
}

interface MessagesResponse {
  instructorLinked: boolean
  conversations: Conversation[]
}

function formatTime(value: string, isVi: boolean): string {
  return new Intl.DateTimeFormat(isVi ? 'vi-VN' : 'en-US', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: !isVi,
  }).format(new Date(value))
}

export default function TeacherMessagesPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null)
  const [text, setText] = useState('')
  const queryClient = useQueryClient()
  const inbox = useQuery<MessagesResponse>({
    queryKey: ['instructor-messages'],
    gcTime: 0,
    queryFn: async () => {
      const response = await fetch('/api/instructor/messages', { cache: 'no-store' })
      if (!response.ok) throw new Error(isVi ? `Không thể tải tin nhắn (${response.status})` : `Unable to load messages (${response.status})`)
      return response.json() as Promise<MessagesResponse>
    },
    refetchInterval: 30_000,
  })
  const selectedConversation = selectedConversationId === 'new'
    ? null
    : inbox.data?.conversations.find((conversation) => conversation.id === selectedConversationId)
      ?? (selectedConversationId === null ? inbox.data?.conversations[0] : null)
  const sendMessage = useMutation({
    mutationFn: async ({ body, conversationId, idempotencyKey }: {
      body: string
      conversationId?: string
      idempotencyKey: string
    }) => {
      const response = await fetch('/api/instructor/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body, idempotencyKey, ...(conversationId ? { conversationId } : {}) }),
      })
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null
        throw new Error(result?.error ?? (isVi ? `Không thể gửi tin nhắn (${response.status})` : `Unable to send message (${response.status})`))
      }
      return response.json() as Promise<{ conversationId: string }>
    },
    onSuccess: async (result) => {
      setText('')
      setSelectedConversationId(result.conversationId)
      await queryClient.invalidateQueries({ queryKey: ['instructor-messages'] })
    },
  })

  function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = text.trim()
    if (!body || sendMessage.isPending) return
    sendMessage.mutate({
      body,
      ...(selectedConversation && ['OPEN', 'PENDING'].includes(selectedConversation.status)
        ? { conversationId: selectedConversation.id }
        : {}),
      idempotencyKey: crypto.randomUUID(),
    })
  }

  return (
    <div className="h-[calc(100vh-12rem)] min-h-[28rem] rounded-2xl border border-slate-800 bg-slate-900/50 flex overflow-hidden">
      <div className="w-64 shrink-0 border-r border-slate-800 flex flex-col">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-2">
          <h1 className="text-sm font-bold text-white">{isVi ? 'Tin nhắn nội bộ' : 'Internal messages'}</h1>
          <button type="button" onClick={() => setSelectedConversationId('new')} title={isVi ? 'Tạo cuộc trò chuyện mới' : 'Start new conversation'} className="text-purple-300 hover:text-purple-100">
            <Plus size={17} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {inbox.isPending ? <p className="p-4 text-xs text-slate-400">{isVi ? 'Đang tải tin nhắn...' : 'Loading messages...'}</p> : null}
          {inbox.isError ? <p role="alert" className="p-4 text-xs text-rose-300">{inbox.error.message}</p> : null}
          {inbox.data?.instructorLinked === false ? (
            <p className="p-4 text-xs text-amber-300">{isVi ? 'Tài khoản chưa được liên kết với hồ sơ giảng viên.' : 'Account is not linked to an instructor profile.'}</p>
          ) : null}
          {inbox.data?.instructorLinked && inbox.data.conversations.length === 0 ? (
            <p className="p-4 text-xs text-slate-400">{isVi ? 'Chưa có cuộc trò chuyện nào.' : 'No conversations yet.'}</p>
          ) : null}
          {inbox.data?.conversations.map((conversation) => (
            <button
              key={conversation.id}
              type="button"
              onClick={() => setSelectedConversationId(conversation.id)}
              className={`w-full p-4 text-left border-b border-slate-800/60 hover:bg-slate-800/50 ${selectedConversation?.id === conversation.id ? 'bg-slate-800/60' : ''}`}
            >
              <span className="block text-xs font-semibold text-white">{isVi ? 'Ban quản lý studio' : 'Studio management'}</span>
              <span className="block text-[11px] text-slate-400 truncate mt-1">{conversation.messages.at(-1)?.body ?? (isVi ? 'Chưa có tin nhắn' : 'No messages yet')}</span>
              {conversation.latestMessageAt ? <span className="block text-[10px] text-slate-500 mt-1">{formatTime(conversation.latestMessageAt, isVi)}</span> : null}
            </button>
          ))}
        </div>
      </div>

      <div className="min-w-0 flex-1 flex flex-col">
        <div className="p-4 border-b border-slate-800">
          <h2 className="text-xs font-bold text-white">{isVi ? 'Ban quản lý & vận hành studio' : 'Studio management & operations'}</h2>
          <p className="text-[11px] text-slate-400 mt-1">{isVi ? 'Trao đổi nội bộ về lịch dạy và lớp học.' : 'Internal chat about teaching schedules and classes.'}</p>
        </div>

        <div className="flex-1 p-6 overflow-y-auto space-y-4">
          {selectedConversation?.hasOlderMessages ? (
            <p className="text-xs text-amber-300">{isVi ? 'Đang hiển thị 100 tin gần nhất của cuộc trò chuyện này.' : 'Showing the latest 100 messages of this conversation.'}</p>
          ) : null}
          {selectedConversation?.messages.map((message) => (
            <div key={message.id} className={`flex flex-col ${message.senderType === 'TEACHER' ? 'items-end' : 'items-start'}`}>
              <div className={`max-w-md p-3.5 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap ${
                message.senderType === 'TEACHER' ? 'bg-purple-600 text-white' : 'bg-slate-800 text-slate-200'
              }`}>{message.body}</div>
              <span className="text-[10px] text-slate-500 mt-1 px-1">{formatTime(message.receivedAt, isVi)}</span>
            </div>
          ))}
          {!selectedConversation && inbox.data?.instructorLinked ? (
            <p className="text-xs text-slate-400">{isVi ? 'Gửi tin nhắn để bắt đầu trao đổi với studio.' : 'Send a message to start chatting with the studio.'}</p>
          ) : null}
        </div>

        {sendMessage.isError ? <p role="alert" className="px-4 text-xs text-rose-300">{sendMessage.error.message}</p> : null}
        <form onSubmit={handleSend} className="p-4 border-t border-slate-800 flex items-center gap-2">
          <input
            type="text"
            placeholder={isVi ? 'Nhập tin nhắn cho studio...' : 'Type a message to the studio...'}
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={20_000}
            disabled={!inbox.data?.instructorLinked || sendMessage.isPending}
            className="flex-1 min-w-0 px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-800/80 text-white text-xs focus:outline-none focus:border-purple-500 disabled:opacity-50"
          />
          <button type="submit" disabled={!text.trim() || !inbox.data?.instructorLinked || sendMessage.isPending} className="py-2.5 px-4 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50">
            <PaperPlaneTilt size={14} weight="bold" />
            <span>{isVi ? 'Gửi' : 'Send'}</span>
          </button>
        </form>
      </div>
    </div>
  )
}
