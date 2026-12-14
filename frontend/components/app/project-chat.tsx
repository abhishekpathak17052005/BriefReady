'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ExternalLink, Loader2, MessageSquare, Send, Users, X } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { cn, parseServerDate } from '@/lib/utils'
import type { AuthRole } from '@/lib/auth-api'
import {
  listProjectChatMessages,
  markProjectChatMessagesRead,
  sendProjectChatMessage,
  type ProjectChatMessage,
  type ProjectChatParticipant,
  type ProjectChatThreadSummary,
} from '@/lib/clarification-api'

interface ProjectChatPopoverProps {
  currentUserId: string
  currentUserRole: AuthRole
  activeRouteSessionId: string | null
  threads: ProjectChatThreadSummary[]
  loadingThreads: boolean
  onRefreshThreads: () => void
  onClose: () => void
}

function formatMessageTime(iso: string): string {
  const date = parseServerDate(iso)
  if (Number.isNaN(date.getTime())) return ''
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const now = new Date()
  if (date.toDateString() === now.toDateString()) return time
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`
}

function formatRoleLabel(role: string): string {
  if (role === 'CLIENT') return 'Client'
  if (role === 'FREELANCER') return 'Freelancer'
  if (role === 'ADMIN') return 'Admin'
  return role
}

function counterpartSummary(thread: ProjectChatThreadSummary, currentUserRole: AuthRole): string {
  if (currentUserRole === 'FREELANCER') {
    return thread.client ? `Client: ${thread.client.full_name}` : 'Client'
  }
  if (thread.assigned_freelancers.length === 0) {
    return 'No freelancer assigned'
  }
  if (thread.assigned_freelancers.length === 1) {
    return `Freelancer: ${thread.assigned_freelancers[0].full_name}`
  }
  return `${thread.assigned_freelancers[0].full_name} +${thread.assigned_freelancers.length - 1} more`
}

export function ProjectChatPopover({
  currentUserId,
  currentUserRole,
  activeRouteSessionId,
  threads,
  loadingThreads,
  onRefreshThreads,
  onClose,
}: ProjectChatPopoverProps) {
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(() => {
    if (activeRouteSessionId && threads.some((t) => t.session_id === activeRouteSessionId)) {
      return activeRouteSessionId
    }
    return threads[0]?.session_id ?? null
  })
  const [mobileShowThread, setMobileShowThread] = useState(() => Boolean(activeRouteSessionId && selectedSessionId === activeRouteSessionId))
  const [messages, setMessages] = useState<ProjectChatMessage[]>([])
  const [participants, setParticipants] = useState<ProjectChatParticipant[]>([])
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)

  const selectedThread = useMemo(
    () => threads.find((t) => t.session_id === selectedSessionId) ?? null,
    [threads, selectedSessionId],
  )

  useEffect(() => {
    if (threads.length === 0) {
      setSelectedSessionId(null)
      return
    }
    if (!selectedSessionId || !threads.some((t) => t.session_id === selectedSessionId)) {
      const preferred =
        activeRouteSessionId && threads.some((t) => t.session_id === activeRouteSessionId)
          ? activeRouteSessionId
          : threads[0].session_id
      setSelectedSessionId(preferred)
    }
  }, [threads, selectedSessionId, activeRouteSessionId])

  useEffect(() => {
    if (!selectedSessionId) {
      setMessages([])
      setParticipants([])
      return
    }
    let active = true
    setLoadingMessages(true)
    setError('')

    const fetchMessages = async (markRead: boolean) => {
      try {
        const res = await listProjectChatMessages(selectedSessionId)
        if (!active) return
        setMessages(res.items)
        setParticipants(res.participants)
        if (markRead && res.unread_count > 0) {
          await markProjectChatMessagesRead(selectedSessionId)
          if (active) onRefreshThreads()
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not load project messages.')
        }
      } finally {
        if (active) setLoadingMessages(false)
      }
    }

    void fetchMessages(true)
    const timer = window.setInterval(() => {
      void fetchMessages(true)
    }, 4000)

    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [selectedSessionId, onRefreshThreads])

  useEffect(() => {
    if (!scrollRef.current) return
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [messages.length, selectedSessionId])

  async function handleSend(e?: React.FormEvent) {
    if (e) e.preventDefault()
    if (!selectedSessionId || sending) return
    const trimmed = draft.trim()
    if (!trimmed) return

    setSending(true)
    setError('')
    try {
      const created = await sendProjectChatMessage(selectedSessionId, trimmed)
      setMessages((prev) => [...prev, created])
      setDraft('')
      onRefreshThreads()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Message could not be sent.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-label="Project chat"
      className="br-popup-surface flex size-full min-w-0 overflow-hidden border border-emerald-100 bg-white shadow-2xl"
    >
      {/* Left: Assigned project threads */}
      <div
        className={cn(
          'flex w-full flex-col border-r border-border/60 bg-white md:w-80 md:shrink-0',
          mobileShowThread && selectedThread ? 'hidden md:flex' : 'flex',
        )}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-slate-50 px-3 py-2 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <MessageSquare className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">Project chat</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">Choose a project and message its team</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {loadingThreads && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden="true" />}
            <button type="button" onClick={onClose} aria-label="Close project chat" className="grid size-11 place-items-center rounded-lg text-muted-foreground hover:bg-muted md:hidden"><X className="size-5" aria-hidden="true" /></button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
          {threads.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-4 text-center">
              <Users className="mb-2 size-7 text-muted-foreground/70" aria-hidden="true" />
              <p className="text-xs font-semibold text-foreground">No assigned project chats</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                {currentUserRole === 'CLIENT'
                  ? 'Assign a freelancer to a project to start chatting here.'
                  : 'Once a client assigns you to a project, you can message them here.'}
              </p>
              {currentUserRole === 'CLIENT' && (
                <Link
                  href="/dashboard/projects"
                  onClick={onClose}
                  className="mt-3 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-95"
                >
                  View Projects
                </Link>
              )}
            </div>
          ) : (
            <ul className="space-y-1.5">
              {threads.map((thread) => {
                const active = thread.session_id === selectedSessionId
                return (
                  <li key={thread.session_id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSessionId(thread.session_id)
                        setMobileShowThread(true)
                      }}
                      className={cn(
                        'flex w-full flex-col rounded-xl border px-3 py-3 text-left transition',
                        active ? 'border-emerald-200 bg-emerald-50 text-foreground shadow-sm' : 'border-transparent bg-white hover:border-slate-200 hover:bg-slate-50',
                      )}
                      title={thread.project_title}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                          {thread.project_title}
                        </span>
                        {thread.unread_count > 0 && (
                          <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-brand text-[10px] font-bold text-brand-foreground">
                            {thread.unread_count > 9 ? '9+' : thread.unread_count}
                          </span>
                        )}
                      </div>
                      <span className="mt-1 truncate text-xs font-medium text-emerald-800">
                        {counterpartSummary(thread, currentUserRole)}
                      </span>
                      {thread.last_message ? (
                        <span className="mt-1.5 truncate text-xs text-muted-foreground">
                          {thread.last_message.sender_id === currentUserId ? 'You: ' : ''}
                          {thread.last_message.content}
                        </span>
                      ) : (
                        <span className="mt-1.5 text-xs italic text-muted-foreground">
                          No messages yet
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Right: Active conversation */}
      <div
        className={cn(
          'flex min-w-0 flex-1 flex-col bg-white',
          !mobileShowThread || !selectedThread ? 'hidden md:flex' : 'flex',
        )}
      >
        {!selectedThread ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <MessageSquare className="mb-2 size-8 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-semibold text-foreground">Select an assigned project</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Choose a project on the left to message the assigned client or freelancer.
            </p>
          </div>
        ) : (
          <>
            <div className="flex min-h-16 shrink-0 items-center justify-between gap-1.5 border-b border-border/60 bg-slate-50 px-2 py-2 sm:gap-3 sm:px-5 sm:py-3">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted md:hidden"
                  aria-label="Back to project chats"
                >
                  <ArrowLeft className="size-4" />
                </button>
                <div className="min-w-0">
                  <p className="line-clamp-2 text-sm font-bold leading-snug text-foreground" title={selectedThread.project_title}>
                    {selectedThread.project_title}
                  </p>
                  <p className="mt-1 line-clamp-2 text-xs font-medium text-emerald-800">
                    {participants.length > 0
                      ? participants
                          .filter((p) => p.id !== currentUserId)
                          .map((p) => `${p.role === 'FREELANCER' ? 'Project freelancer' : p.role === 'CLIENT' ? 'Client' : formatRoleLabel(p.role)}: ${p.full_name}`)
                          .join(' · ')
                      : counterpartSummary(selectedThread, currentUserRole)}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <Link
                  href={`/dashboard/clarification-sessions/${encodeURIComponent(selectedThread.session_id)}`}
                  onClick={onClose}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-md px-2 text-[11px] font-semibold text-primary hover:bg-white/70"
                  title="Open project workspace"
                  aria-label="Open project workspace"
                >
                  <span className="hidden sm:inline">Open</span>
                  <ExternalLink className="size-4" aria-hidden="true" />
                </Link>
                <button type="button" onClick={onClose} aria-label="Close project chat" className="grid size-11 place-items-center rounded-lg text-muted-foreground hover:bg-muted"><X className="size-5" aria-hidden="true" /></button>
              </div>
            </div>

            <div ref={scrollRef} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-3.5 py-3">
              {loadingMessages && messages.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                  Loading messages…
                </div>
              ) : messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <p className="text-xs font-medium text-foreground">Start the conversation</p>
                  <p className="mt-1 max-w-xs text-[11px] text-muted-foreground">
                    Send a message to coordinate scope details, questions, or next steps.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isMine = msg.sender_id === currentUserId
                  return (
                    <div
                      key={msg.id}
                      className={cn('flex flex-col', isMine ? 'items-end' : 'items-start')}
                    >
                      <div className="mb-0.5 flex flex-wrap items-center gap-x-1.5 text-[10px] text-muted-foreground">
                        <span className="font-semibold text-foreground/80">
                          {isMine ? 'You' : msg.sender_name}
                        </span>
                        <span>· {formatRoleLabel(msg.sender_role)}</span>
                        <span>· {formatMessageTime(msg.created_at)}</span>
                      </div>
                      <div
                        className={cn(
                          'max-w-[85%] whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-xs leading-relaxed shadow-xs',
                          isMine
                            ? 'bg-primary text-primary-foreground'
                            : 'border border-border/70 bg-white/90 text-foreground',
                        )}
                      >
                        {msg.content}
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {error && (
              <div role="alert" className="border-t border-red-200 bg-red-50/90 px-3.5 py-1.5 text-[11px] text-red-700">
                {error}
              </div>
            )}

            <form onSubmit={handleSend} className="flex shrink-0 items-end gap-2 border-t border-border/60 bg-white/50 p-2.5">
              <textarea
                rows={2}
                maxLength={2000}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void handleSend()
                  }
                }}
                placeholder="Write a message… (Enter to send)"
                aria-label="Project chat message"
                className="min-h-11 min-w-0 flex-1 resize-none rounded-lg border border-border/70 bg-white/90 px-3 py-1.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                aria-label="Send message"
                className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sending ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="size-3.5" aria-hidden="true" />
                )}
                Send
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
