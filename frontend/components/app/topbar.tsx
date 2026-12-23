'use client'

import { AnimatePresence, motion } from 'framer-motion'
import * as ReactRouterDom from 'react-router-dom'
import { Link } from '@/components/navigation/link'
import { useCallback, useEffect, useRef, useState, type Ref } from 'react'
import { Bell, CalendarDays, CheckCheck, ChevronDown, Menu, MessageSquare, PanelLeftOpen } from 'lucide-react'
import { actions, useAppState } from '@/lib/store'
import type { Period } from '@/lib/types'
import { cn } from '@/lib/utils'
import { PAGE_TITLES } from './nav-config'
import { ProjectChatPopover } from './project-chat'
import { useAuth } from '@/components/auth/auth-provider'
import {
  listNotifications,
  listProjectChatThreads,
  markAllNotificationsRead,
  markNotificationRead,
  type AppNotification,
  type ProjectChatThreadSummary,
} from '@/lib/clarification-api'

const PERIODS: { value: Period; label: string }[] = [
  { value: 'this-month', label: 'This month' },
  { value: 'last-30', label: 'Last 30 days' },
  { value: 'all-time', label: 'All time' },
]

function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, close])
  return ref
}

interface TopbarProps {
  collapsed: boolean
  onExpand: () => void
  onOpenMobile: () => void
  mobileOpen: boolean
  mobileTrigger: Ref<HTMLButtonElement>
}

export function Topbar({ collapsed, onExpand, onOpenMobile, mobileOpen, mobileTrigger }: TopbarProps) {
  const auth = useAuth()
  const navigate = ReactRouterDom.useNavigate()
  const role = auth.user?.role ?? 'CLIENT'
  const pathname = ReactRouterDom.useLocation().pathname
  const { period, briefs } = useAppState()
  const [menu, setMenu] = useState<'period' | 'notifications' | 'chat' | null>(null)
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [chatThreads, setChatThreads] = useState<ProjectChatThreadSummary[]>([])
  const [chatUnreadCount, setChatUnreadCount] = useState(0)
  const [loadingChatThreads, setLoadingChatThreads] = useState(false)
  const close = useCallback(() => setMenu(null), [])
  const ref = useDismiss(menu !== null, close)
  const isCostEstimate = pathname.endsWith('/cost-estimate')

  useEffect(() => {
    close()
  }, [pathname, mobileOpen, close])

  const refreshChatThreads = useCallback(() => {
    if (auth.status !== 'authenticated' || !auth.user) {
      setChatThreads([])
      setChatUnreadCount(0)
      return
    }
    setLoadingChatThreads(true)
    listProjectChatThreads()
      .then((res) => {
        setChatThreads(res.items)
        setChatUnreadCount(res.total_unread)
      })
      .catch(() => {
        // Ignore transient chat fetch failures in topbar chrome.
      })
      .finally(() => {
        setLoadingChatThreads(false)
      })
  }, [auth.status, auth.user])

  useEffect(() => {
    refreshChatThreads()
    if (auth.status !== 'authenticated' || !auth.user) return
    const timer = window.setInterval(() => {
      refreshChatThreads()
    }, 15000)
    return () => window.clearInterval(timer)
  }, [auth.status, auth.user, pathname, refreshChatThreads])

  useEffect(() => {
    if (auth.status !== 'authenticated' || !auth.user) {
      setNotifications([])
      setUnreadCount(0)
      return
    }
    let active = true
    listNotifications({ offset: 0, limit: 12 })
      .then((res) => {
        if (active) {
          setNotifications(res.items)
          setUnreadCount(res.unread_count)
        }
      })
      .catch(() => {
        // Ignore transient notification fetch failures in topbar chrome.
      })
    return () => {
      active = false
    }
  }, [auth.status, auth.user, pathname, menu])

  async function handleNotificationClick(item: AppNotification) {
    if (!item.is_read) {
      try {
        const updated = await markNotificationRead(item.id)
        setNotifications((prev) => prev.map((n) => (n.id === updated.id ? updated : n)))
        setUnreadCount((count) => Math.max(0, count - 1))
      } catch {
        // Navigate cleanly even if read mark fails.
      }
    }
    close()
    if (item.link) {
      navigate(item.link)
    }
  }

  async function handleMarkAllRead() {
    try {
      await markAllNotificationsRead()
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
      setUnreadCount(0)
    } catch {
      // Keep dropdown open gracefully if request fails.
    }
  }

  const sessionMatch = pathname.match(/^\/dashboard\/clarification-sessions\/([^/]+)/)
  const activeRouteSessionId = sessionMatch ? decodeURIComponent(sessionMatch[1]) : null
  const briefMatch = pathname.match(/^\/dashboard\/briefs\/(.+)$/)
  const current = briefMatch
    ? briefs.find((b) => b.id === decodeURIComponent(briefMatch[1]))?.title ?? 'Brief'
    : pathname.endsWith('/feasibility')
        ? 'Feasibility & Risks'
        : pathname.endsWith('/cost-estimate')
          ? 'Cost Estimate'
          : pathname.endsWith('/assign-freelancers')
            ? 'Assign Freelancers'
            : pathname.startsWith('/dashboard/clarification-sessions/')
              ? 'Project Workspace'
              : PAGE_TITLES[pathname] ?? 'Overview'

  const showPeriodFilter = role === 'CLIENT' && pathname === '/dashboard'

  return (
    <header className="glass-chrome sticky top-0 z-[var(--z-sticky)] flex h-[58px] items-center gap-1.5 border-b border-border px-2 shadow-[0_2px_16px_rgba(23,36,59,0.04)] sm:gap-3 sm:px-5 md:px-7">
      <button ref={mobileTrigger} type="button" onClick={onOpenMobile} className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-muted lg:hidden" aria-label="Open menu" aria-controls="workspace-navigation" aria-expanded={mobileOpen}>
        <Menu className="size-5" />
      </button>
      {collapsed && (
        <button type="button" onClick={onExpand} className="hidden rounded-lg p-2 text-muted-foreground hover:bg-muted lg:block" aria-label="Expand sidebar">
          <PanelLeftOpen className="size-5" />
        </button>
      )}

      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex items-center gap-2 text-sm">
          <li className="hidden sm:block">
            <Link href="/dashboard" className="text-muted-foreground hover:text-foreground">
              {pathname === '/dashboard' ? 'BriefReady' : 'Overview'}
            </Link>
          </li>
          <li className="hidden text-muted-foreground sm:block" aria-hidden="true">
            /
          </li>
          <li className="truncate font-semibold" aria-current="page">
            {current}
          </li>
        </ol>
      </nav>

      <div ref={ref} className="flex shrink-0 items-center gap-0.5 md:gap-3">
        {role === 'CLIENT' && <div className={cn('relative', pathname !== '/dashboard' && 'hidden md:block')}>
        <button
          type="button"
          onClick={() => setMenu(menu === 'period' ? null : 'period')}
          aria-expanded={menu === 'period'}
          aria-haspopup="listbox"
          aria-label={`Reporting period, ${PERIODS.find((p) => p.value === period)?.label}`}
          className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg px-2 text-sm font-semibold hover:bg-muted sm:px-3"
        >
            <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
            <span className="hidden md:inline">{PERIODS.find((p) => p.value === period)?.label}</span>
            <ChevronDown className="hidden size-4 text-muted-foreground md:block" aria-hidden="true" />
          </button>
          <AnimatePresence>
            {menu === 'period' && (
              <motion.ul
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ duration: 0.16 }}
                role="listbox"
                aria-label="Reporting period"
                className="br-popup-surface absolute right-0 top-full z-[var(--z-dropdown)] mt-2 w-44 p-1.5"
              >
                {PERIODS.map((p) => (
                  <li key={p.value}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={p.value === period}
                      onClick={() => {
                        actions.setPeriod(p.value)
                        close()
                      }}
                      className={cn('w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-muted', p.value === period && 'bg-secondary font-semibold text-primary')}
                    >
                      {p.label}
                    </button>
                  </li>
                ))}
              </motion.ul>
            )}
          </AnimatePresence>
        </div>}

        {showPeriodFilter && (
          <span className="hidden h-8 w-px bg-border md:block" aria-hidden="true" />
        )}

        <div className="xl:relative">
          <button
            type="button"
            onClick={() => {
              if (isCostEstimate) {
                close()
                window.dispatchEvent(new Event('briefready:open-project-chat'))
                return
              }
              const next = menu === 'chat' ? null : 'chat'
              setMenu(next)
              if (next === 'chat') refreshChatThreads()
            }}
            aria-expanded={menu === 'chat'}
            aria-label={`Project chat, ${chatUnreadCount} unread`}
            className={cn(
              'relative inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg px-2 text-muted-foreground hover:bg-muted',
              isCostEstimate && 'border border-border bg-accent text-sm font-semibold text-accent-foreground sm:px-3',
            )}
          >
            <MessageSquare className="size-5" aria-hidden="true" />
            {isCostEstimate && <span className="hidden sm:inline">Chat</span>}
            {chatUnreadCount > 0 && (
              <span className="tabular-nums absolute right-1 top-1 flex min-w-4 h-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold leading-none text-brand-foreground ring-2 ring-card">
                {chatUnreadCount > 9 ? '9+' : chatUnreadCount}
              </span>
            )}
          </button>
          <AnimatePresence>
            {menu === 'chat' && auth.user && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ duration: 0.16 }}
                className="absolute inset-x-2 top-full z-[var(--z-popover)] mt-2 h-[min(40rem,calc(100dvh-4.5rem))] xl:inset-x-auto xl:right-0 xl:w-[min(58rem,calc(100vw-6rem))]"
              >
                <ProjectChatPopover
                  currentUserId={auth.user.id}
                  currentUserRole={role}
                  activeRouteSessionId={activeRouteSessionId}
                  threads={chatThreads}
                  loadingThreads={loadingChatThreads}
                  onRefreshThreads={refreshChatThreads}
                  onClose={close}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenu(menu === 'notifications' ? null : 'notifications')}
            aria-expanded={menu === 'notifications'}
            aria-label={`Notifications, ${unreadCount} unread`}
            className="relative grid size-11 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
          >
            <Bell className="size-5" />
            {unreadCount > 0 && (
              <span className="tabular-nums absolute right-1 top-1 flex min-w-4 h-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold leading-none text-brand-foreground ring-2 ring-card">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>
          <AnimatePresence>
            {menu === 'notifications' && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ duration: 0.16 }}
                className="br-popup-surface absolute right-0 top-full z-[var(--z-popover)] mt-2 w-[min(20rem,calc(100vw-2rem))] p-2"
              >
                <div className="flex items-center justify-between px-3 py-2">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Notifications
                  </p>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleMarkAllRead()}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                    >
                      <CheckCheck className="size-3.5" aria-hidden="true" />
                      Mark all read
                    </button>
                  )}
                </div>
                <ul className="flex max-h-[min(20rem,calc(100dvh-8rem))] flex-col overflow-y-auto overscroll-contain">
                  {notifications.map((n) => (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => void handleNotificationClick(n)}
                        className={cn(
                          'flex w-full items-start gap-2 rounded-lg px-3 py-2.5 text-left text-xs leading-relaxed transition hover:bg-card/75',
                          !n.is_read && 'bg-accent/60',
                        )}
                      >
                        <span
                          className={cn(
                            'mt-1.5 size-2 shrink-0 rounded-full',
                            n.is_read ? 'bg-transparent' : 'bg-brand',
                          )}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold text-foreground">{n.title}</span>
                          <span className="mt-0.5 block text-muted-foreground">{n.message}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                  {notifications.length === 0 && (
                    <li className="px-3 py-3 text-sm text-muted-foreground">
                      You&apos;re all caught up.
                    </li>
                  )}
                </ul>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </header>
  )
}
