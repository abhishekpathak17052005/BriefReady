'use client'

import { AnimatePresence, motion } from 'framer-motion'
import { useLocation } from 'react-router-dom'
import { Link } from '@/components/navigation/link'
import { useEffect, useRef, useState } from 'react'
import { Bell, CalendarDays, ChevronDown, LogOut, Menu, PanelLeftOpen } from 'lucide-react'
import { actions, openClarifications, useAppState } from '@/lib/store'
import type { Period } from '@/lib/types'
import { cn } from '@/lib/utils'
import { PAGE_TITLES } from './nav-config'
import { initials } from './sidebar'
import { useAuth } from '@/components/auth/auth-provider'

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
}

export function Topbar({ collapsed, onExpand, onOpenMobile }: TopbarProps) {
  const auth = useAuth()
  const role = auth.user?.role ?? 'CLIENT'
  const pathname = useLocation().pathname
  const { period, briefs, profile } = useAppState()
  const [menu, setMenu] = useState<'period' | 'notifications' | 'profile' | null>(null)
  const close = () => setMenu(null)
  const ref = useDismiss(menu !== null, close)

  const briefMatch = pathname.match(/^\/dashboard\/briefs\/(.+)$/)
  const current = briefMatch
    ? briefs.find((b) => b.id === decodeURIComponent(briefMatch[1]))?.title ?? 'Brief'
    : PAGE_TITLES[pathname] ?? 'Overview'

  const notifications = briefs
    .filter((b) => openClarifications(b) > 0 || b.status === 'approved')
    .slice(0, 3)
    .map((b) => ({
      id: b.id,
      text:
        b.status === 'approved'
          ? `${b.title} was approved and is ready to share.`
          : `${openClarifications(b)} open question${openClarifications(b) > 1 ? 's' : ''} on ${b.title}.`,
    }))

  return (
    <header className="glass-chrome sticky top-0 z-30 flex h-[58px] items-center gap-3 border-b border-white/75 px-5 shadow-[0_2px_16px_rgba(11,93,69,0.04)] md:px-7">
      <button type="button" onClick={onOpenMobile} className="rounded-lg p-2 hover:bg-muted lg:hidden" aria-label="Open menu">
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
          <li className="hidden text-border sm:block" aria-hidden="true">
            /
          </li>
          <li className="truncate font-semibold" aria-current="page">
            {current}
          </li>
        </ol>
      </nav>

      <div ref={ref} className="flex items-center gap-2 md:gap-3">
        <div className={cn('relative hidden md:block', role !== 'CLIENT' && 'hidden')}>
          <button
            type="button"
            onClick={() => setMenu(menu === 'period' ? null : 'period')}
            aria-expanded={menu === 'period'}
            aria-haspopup="listbox"
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold hover:bg-muted"
          >
            <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
            {PERIODS.find((p) => p.value === period)?.label}
            <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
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
                className="glass-panel absolute right-0 top-full mt-2 w-44 rounded-xl border p-1 shadow-xl"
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
                      className={cn('w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-white/70', p.value === period && 'bg-secondary font-semibold text-primary')}
                    >
                      {p.label}
                    </button>
                  </li>
                ))}
              </motion.ul>
            )}
          </AnimatePresence>
        </div>

        <span className="hidden h-8 w-px bg-border md:block" aria-hidden="true" />

        {role === 'CLIENT' && <div className="relative">
          <button
            type="button"
            onClick={() => setMenu(menu === 'notifications' ? null : 'notifications')}
            aria-expanded={menu === 'notifications'}
            aria-label={`Notifications, ${notifications.length} new`}
            className="relative rounded-lg p-2 text-muted-foreground hover:bg-muted"
          >
            <Bell className="size-5" />
            {notifications.length > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex size-5 items-center justify-center rounded-full bg-brand text-[10px] font-bold text-brand-foreground ring-2 ring-card">
                {notifications.length}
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
                className="glass-panel absolute right-0 top-full mt-2 w-80 rounded-xl border p-2 shadow-xl"
              >
                <p className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Notifications</p>
                <ul className="flex flex-col">
                  {notifications.map((n) => (
                    <li key={n.id}>
                      <Link href={`/dashboard/briefs/${n.id}`} onClick={close} className="block rounded-lg px-3 py-2.5 text-sm leading-relaxed hover:bg-white/70">
                        {n.text}
                      </Link>
                    </li>
                  ))}
                  {notifications.length === 0 && <li className="px-3 py-2.5 text-sm text-muted-foreground">You&apos;re all caught up.</li>}
                </ul>
              </motion.div>
            )}
          </AnimatePresence>
        </div>}

        <Link
          href="/sign-in"
          onClick={(event) => { event.preventDefault(); void auth.signOut() }}
          className="hidden items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted sm:flex"
        >
          <LogOut className="size-4" aria-hidden="true" />
          Log out
        </Link>

        <span className="hidden h-10 w-px bg-border md:block" aria-hidden="true" />

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenu(menu === 'profile' ? null : 'profile')}
            aria-expanded={menu === 'profile'}
            className="flex items-center gap-3 rounded-lg p-1 hover:bg-muted"
          >
            <span className="flex size-10 items-center justify-center rounded-full bg-brand text-sm font-bold text-brand-foreground">
              {initials(auth.user?.full_name || profile.name)}
            </span>
            <span className="hidden text-left xl:block">
              <span className="block text-sm font-semibold">{auth.user?.full_name || profile.name}</span>
              <span className="mt-0.5 inline-block rounded border border-border bg-muted px-1.5 text-[10px] font-medium">{role === 'CLIENT' ? 'Client' : role === 'ADMIN' ? 'Admin' : 'Freelancer'}</span>
            </span>
            <ChevronDown className="hidden size-4 text-muted-foreground xl:block" aria-hidden="true" />
          </button>
          <AnimatePresence>
            {menu === 'profile' && (
              <motion.ul
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ duration: 0.16 }}
                className="glass-panel absolute right-0 top-full mt-2 w-48 rounded-xl border p-1 shadow-xl"
              >
                <li>
                  <Link href="/dashboard/settings" onClick={close} className="block rounded-lg px-3 py-2 text-sm hover:bg-white/70">
                    Settings
                  </Link>
                </li>
                <li>
                  <Link href="/dashboard/help" onClick={close} className="block rounded-lg px-3 py-2 text-sm hover:bg-white/70">
                    Help & Support
                  </Link>
                </li>
                <li>
                  <Link
                    href="/sign-in"
                    onClick={(event) => {
                      event.preventDefault()
                      void auth.signOut()
                      close()
                    }}
                    className="block rounded-lg px-3 py-2 text-sm hover:bg-white/70"
                  >
                    Log out
                  </Link>
                </li>
              </motion.ul>
            )}
          </AnimatePresence>
        </div>
      </div>
    </header>
  )
}
