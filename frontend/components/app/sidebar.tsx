'use client'

import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useLocation, useNavigate } from 'react-router-dom'
import { Link } from '@/components/navigation/link'
import { Button } from '@/components/ui/button'
import { ChevronUp, HelpCircle, LogOut, PanelLeftClose, Settings, User, X } from 'lucide-react'
import { Logo, LogoMark } from '@/components/brand/logo'
import { EASE_OUT } from '@/components/motion/primitives'
import { openClarifications, useAppState } from '@/lib/store'
import { listFreelancerProjectRequests, PROJECT_REQUESTS_UPDATED_EVENT } from '@/lib/clarification-api'
import { cn } from '@/lib/utils'
import { ACCOUNT_NAV, ROLE_NAV, type CountKey, type NavItem } from './nav-config'
import { useAuth } from '@/components/auth/auth-provider'

export function initials(name: string) {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')
}

function useCounts(role: string, pathname: string): Record<CountKey, number> {
  const { briefs } = useAppState()
  const [pendingRequests, setPendingRequests] = useState(0)

  useEffect(() => {
    if (role !== 'FREELANCER') {
      setPendingRequests(0)
      return
    }
    let active = true
    const loadCount = () => {
      listFreelancerProjectRequests()
        .then((res) => {
          if (active) setPendingRequests(res.pending_count ?? 0)
        })
        .catch(() => {
          // Keep previous count if offline/reloading
        })
    }
    loadCount()
    window.addEventListener(PROJECT_REQUESTS_UPDATED_EVENT, loadCount)
    return () => {
      active = false
      window.removeEventListener(PROJECT_REQUESTS_UPDATED_EVENT, loadCount)
    }
  }, [role, pathname])

  return {
    all: briefs.length,
    pending: briefs.filter((b) => b.status === 'draft').length,
    clarifications: briefs.reduce((n, b) => n + openClarifications(b), 0),
    approved: briefs.filter((b) => b.status === 'approved').length,
    pendingRequests,
  }
}

interface SidebarProps {
  collapsed: boolean
  onToggleCollapse: () => void
  mobileOpen: boolean
  onCloseMobile: () => void
}

export function Sidebar({ collapsed, onToggleCollapse, mobileOpen, onCloseMobile }: SidebarProps) {
  const { profile } = useAppState()
  const { user, signOut } = useAuth()
  const counts = useCounts(user?.role ?? 'CLIENT', useLocation().pathname)
  const pathname = useLocation().pathname
  const navigate = useNavigate()
  const role = user?.role ?? 'CLIENT'
  const isClient = role === 'CLIENT'
  const navigation = ROLE_NAV[role]
  const displayName = user?.full_name || profile.name
  const displayRole = role === 'ADMIN' ? 'Platform Administrator' : isClient ? 'Client / Project Owner' : 'Freelancer / Builder'
  const shortRole = role === 'ADMIN' ? 'Admin' : isClient ? 'Client' : 'Freelancer'
  const profileHref = role === 'ADMIN' ? '/dashboard/settings' : '/dashboard/profile'
  const prefersReducedMotion = useReducedMotion()

  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const accountRef = useRef<HTMLDivElement>(null)
  const accountTriggerRef = useRef<HTMLButtonElement>(null)
  const accountMenuRef = useRef<HTMLUListElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)

  const shortEmail = user?.email && user.email.length <= 28 && !/[a-f0-9]{10,}/i.test(user.email) ? user.email : null

  useEffect(() => {
    if (mobileOpen) closeButton.current?.focus()
    else setAccountMenuOpen(false)
  }, [mobileOpen])

  useEffect(() => {
    if (!accountMenuOpen) return
    const focusTimer = window.setTimeout(() => {
      const items = accountMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')
      items?.[0]?.focus()
    }, 0)
    const onDown = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setAccountMenuOpen(false)
        accountTriggerRef.current?.focus()
        return
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = Array.from(
          accountMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [],
        )
        if (!items.length) return
        e.preventDefault()
        const currentIdx = items.indexOf(document.activeElement as HTMLElement)
        const nextIdx =
          e.key === 'ArrowDown'
            ? currentIdx < items.length - 1 ? currentIdx + 1 : 0
            : currentIdx > 0 ? currentIdx - 1 : items.length - 1
        items[nextIdx]?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [accountMenuOpen])

  async function handleLogout() {
    if (signingOut) return
    setSigningOut(true)
    setLogoutError(null)
    try {
      await signOut()
      setAccountMenuOpen(false)
      onCloseMobile()
      navigate('/sign-in')
    } catch {
      setLogoutError('Unable to end your session. Please try again.')
      setSigningOut(false)
    }
  }

  const renderItem = (item: NavItem) => {
    const route = item.href.split('#', 1)[0]
    const active = route === '/dashboard' ? pathname === route : pathname.startsWith(route)
    const Icon = item.icon
    const label = !isClient && item.freelancerLabel ? item.freelancerLabel : item.label
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          onClick={onCloseMobile}
          aria-current={active ? 'page' : undefined}
          title={collapsed ? label : undefined}
          className={cn(
            'relative flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:min-h-0 lg:text-[13px]',
            active ? 'bg-sidebar-primary font-semibold text-sidebar-primary-foreground' : 'text-sidebar-foreground hover:bg-sidebar-accent',
            collapsed && 'lg:justify-center lg:px-0',
          )}
        >
          {active && (
            <motion.span
              layoutId="sidebar-active-pill"
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              className="absolute inset-0 rounded-lg border border-sidebar-primary bg-sidebar-primary shadow-xs"
            />
          )}
          <Icon className="relative z-10 size-4 shrink-0" aria-hidden="true" />
          <span className={cn('relative z-10 flex-1 truncate', collapsed && 'lg:sr-only')}>{label}</span>
          {item.count && (item.count !== 'pendingRequests' || counts.pendingRequests > 0) && (
            <span
              className={cn(
                'relative z-10 flex min-w-5 h-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums',
                item.count === 'pendingRequests'
                  ? 'bg-brand text-brand-foreground'
                  : 'bg-sidebar-accent text-sidebar-foreground',
                collapsed && 'lg:hidden',
              )}
            >
              {counts[item.count]}
            </span>
          )}
        </Link>
      </li>
    )
  }

  return (
    <>
      <div
        className={cn('fixed inset-0 z-40 bg-foreground/30 lg:hidden', mobileOpen ? 'block' : 'hidden')}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside
        id="workspace-navigation"
        role={mobileOpen ? 'dialog' : undefined}
        aria-modal={mobileOpen || undefined}
        onKeyDown={(event) => {
          if (!mobileOpen || event.key !== 'Tab') return
          const stops = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'))
            .filter((element) => element.getClientRects().length > 0)
          const first = stops[0]
          const last = stops.at(-1)
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last?.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first?.focus()
          }
        }}
        className={cn(
          'workspace-sidebar fixed inset-y-0 left-0 z-50 flex w-[min(18rem,calc(100%-2rem))] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground shadow-[4px_0_24px_rgba(23,36,59,0.04)] transition-transform lg:visible lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0',
          mobileOpen ? 'visible translate-x-0' : 'invisible -translate-x-full',
          collapsed ? 'lg:w-[68px]' : 'lg:w-[238px]',
        )}
        aria-label="Workspace navigation"
      >
        <div className="flex h-[58px] shrink-0 items-center justify-between gap-2 border-b border-sidebar-border px-4">
          <Link href="/" onClick={onCloseMobile} aria-label="BriefReady home" className={cn(collapsed && 'lg:hidden')}>
            <Logo tone="dark" />
          </Link>
          {collapsed && (
            <Link href="/" aria-label="BriefReady home" className="hidden lg:mx-auto lg:block">
              <LogoMark tone="dark" />
            </Link>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggleCollapse}
            className={cn('hidden text-sidebar-foreground lg:inline-flex', collapsed && 'lg:hidden')}
            aria-label="Collapse sidebar"
          >
            <PanelLeftClose className="size-5" />
          </Button>
          <Button ref={closeButton} type="button" variant="ghost" size="icon" onClick={onCloseMobile} className="text-sidebar-foreground lg:hidden" aria-label="Close menu">
            <X className="size-5" />
          </Button>
        </div>

        <nav className="relative z-0 min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3.5" aria-label="Main">
          <p className={cn('mb-1.5 px-2.5 text-xs font-semibold text-sidebar-foreground', collapsed && 'lg:sr-only')}>
            {role === 'ADMIN' ? 'Admin menu' : isClient ? 'Client menu' : 'Freelancer menu'}
          </p>
          <ul className="flex flex-col gap-1">{navigation.map(renderItem)}</ul>
          <p className={cn('mb-1.5 mt-5 px-2.5 text-xs font-semibold text-sidebar-foreground', collapsed && 'lg:sr-only')}>
            Account
          </p>
          <ul className="flex flex-col gap-1">{ACCOUNT_NAV.map(renderItem)}</ul>
        </nav>

        <div ref={accountRef} className="relative z-20 mt-auto shrink-0 border-t border-sidebar-border bg-sidebar p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
          <AnimatePresence>
            {accountMenuOpen && (
              <motion.div
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
                animate={
                  prefersReducedMotion
                    ? { opacity: 1, transition: { duration: 0.01 } }
                    : { opacity: 1, y: 0, scale: 1, transition: { duration: 0.2, ease: EASE_OUT } }
                }
                exit={
                  prefersReducedMotion
                    ? { opacity: 0, transition: { duration: 0.01 } }
                    : { opacity: 0, y: 6, scale: 0.98, transition: { duration: 0.16, ease: EASE_OUT } }
                }
                className={cn(
                  'br-account-glass br-account-popover absolute bottom-full z-[var(--z-popover)] mb-2 max-h-[calc(100dvh-140px)] overflow-y-auto',
                  collapsed ? 'lg:left-2.5 lg:right-auto lg:w-[248px]' : 'left-2.5 right-2.5 !w-auto',
                )}
              >
                <div className="flex items-center gap-2.5 border-b border-primary/10 px-1.5 pb-2.5 pt-1">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] font-bold text-brand-foreground shadow-xs">
                    {initials(displayName)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold leading-tight text-foreground">{displayName}</p>
                    {shortEmail && <p className="mt-0.5 truncate text-[11px] leading-tight text-muted-foreground">{shortEmail}</p>}
                    <p className="mt-0.5 truncate text-[11px] font-semibold text-primary">{shortRole}</p>
                  </div>
                </div>
                <ul ref={accountMenuRef} className="mt-2 flex flex-col gap-1" role="menu" aria-label="Account actions">
                  <li role="none">
                    <Link
                      href={profileHref}
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false)
                        onCloseMobile()
                      }}
                      className="br-account-menu-item group min-h-11 lg:min-h-0"
                    >
                      <User className="size-4 shrink-0 text-primary transition-colors group-hover:text-primary-hover" aria-hidden="true" />
                      <span>My profile</span>
                    </Link>
                  </li>
                  <li role="none">
                    <Link
                      href="/dashboard/settings"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false)
                        onCloseMobile()
                      }}
                      className="br-account-menu-item group min-h-11 lg:min-h-0"
                    >
                      <Settings className="size-4 shrink-0 text-primary transition-colors group-hover:text-primary-hover" aria-hidden="true" />
                      <span>Account settings</span>
                    </Link>
                  </li>
                  <li role="none">
                    <Link
                      href="/dashboard/help"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false)
                        onCloseMobile()
                      }}
                      className="br-account-menu-item group min-h-11 lg:min-h-0"
                    >
                      <HelpCircle className="size-4 shrink-0 text-primary transition-colors group-hover:text-primary-hover" aria-hidden="true" />
                      <span>Help and support</span>
                    </Link>
                  </li>
                  <li role="none" className="mt-1 border-t border-border pt-2">
                    {logoutError && (
                      <p role="alert" className="px-3 py-1 text-[11px] text-destructive">
                        {logoutError}
                      </p>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      disabled={signingOut}
                      onClick={() => void handleLogout()}
                      className="br-account-menu-item br-account-menu-item--destructive min-h-11 w-full text-left text-destructive disabled:opacity-60 lg:min-h-0"
                    >
                      <LogOut className="size-4 shrink-0" aria-hidden="true" />
                      <span>{signingOut ? 'Logging out...' : 'Log out'}</span>
                    </button>
                  </li>
                </ul>
              </motion.div>
            )}
          </AnimatePresence>

          <button
            ref={accountTriggerRef}
            type="button"
            onClick={() => setAccountMenuOpen((o) => !o)}
            aria-expanded={accountMenuOpen}
            aria-haspopup="menu"
            aria-label={`${displayName}, ${displayRole} — Account menu`}
            title={collapsed ? `${displayName} — Account menu` : undefined}
            className={cn(
              'flex min-h-11 w-full items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-left transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
              accountMenuOpen && 'bg-sidebar-accent',
              collapsed && 'lg:justify-center lg:px-0',
            )}
          >
            <span
              className={cn(
                'flex size-8 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] font-bold text-brand-foreground transition-all duration-200',
                accountMenuOpen && !prefersReducedMotion && 'scale-[1.04] ring-2 ring-brand/30',
              )}
            >
              {initials(displayName)}
            </span>
            <span className={cn('min-w-0 flex-1', collapsed && 'lg:sr-only')}>
              <span className="block truncate text-[13px] font-semibold leading-tight text-sidebar-foreground">{displayName}</span>
              <span className="mt-0.5 block truncate text-[11px] leading-tight text-sidebar-foreground">{displayRole}</span>
            </span>
            <ChevronUp
              className={cn(
                'size-4 shrink-0 text-sidebar-foreground transition-transform duration-200',
                accountMenuOpen && 'rotate-180 text-sidebar-ring',
                collapsed && 'lg:hidden',
              )}
              aria-hidden="true"
            />
          </button>
        </div>
      </aside>
    </>
  )
}
