'use client'

import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import {
  AnimatePresence,
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'framer-motion'
import * as ReactRouterDom from 'react-router-dom'

const routerMod = ReactRouterDom as unknown as {
  useLocation?: typeof ReactRouterDom.useLocation
  useNavigate?: typeof ReactRouterDom.useNavigate
  default?: {
    useLocation?: typeof ReactRouterDom.useLocation
    useNavigate?: typeof ReactRouterDom.useNavigate
  }
}
const useRouterLocation = (routerMod.useLocation ?? routerMod.default?.useLocation)!
const useRouterNavigate = (routerMod.useNavigate ?? routerMod.default?.useNavigate)!
import { Link } from '@/components/navigation/link'
import {
  Bell,
  CheckCheck,
  HelpCircle,
  LogOut,
  PanelLeftClose,
  Search,
  Settings,
  User,
  X,
} from 'lucide-react'
import { Logo, LogoMark } from '@/components/brand/logo'
import { EASE_OUT } from '@/components/motion/primitives'
import { openClarifications, useAppState } from '@/lib/store'
import { cn } from '@/lib/utils'
import { ACCOUNT_NAV, ROLE_NAV, type CountKey, type NavItem } from './nav-config'
import { useAuth } from '@/components/auth/auth-provider'
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type AppNotification,
} from '@/lib/clarification-api'

export function initials(name: string) {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')
}

function useCounts(): Record<CountKey, number> {
  const { briefs } = useAppState()
  return {
    all: briefs.length,
    pending: briefs.filter((b) => b.status === 'draft').length,
    clarifications: briefs.reduce((n, b) => n + openClarifications(b), 0),
    approved: briefs.filter((b) => b.status === 'approved').length,
  }
}

interface Sidebar3DItemProps {
  children: ReactNode
  className?: string
  depth?: number
  moveRange?: number
  tiltRange?: number
  disabled?: boolean
}

/**
 * Interactive 3D + cursor-reactive pop-move wrapper applied to every element in the sidebar.
 */
function Sidebar3DItem({
  children,
  className,
  depth = 14,
  moveRange = 6,
  tiltRange = 8,
  disabled = false,
}: Sidebar3DItemProps) {
  const prefersReducedMotion = useReducedMotion()
  const ref = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState(false)

  const normX = useMotionValue(0)
  const normY = useMotionValue(0)
  const glareX = useMotionValue(50)
  const glareY = useMotionValue(50)

  const springCfg = { stiffness: 320, damping: 22, mass: 0.45 }
  const sx = useSpring(normX, springCfg)
  const sy = useSpring(normY, springCfg)

  const moveX = useTransform(sx, [-0.5, 0.5], [-moveRange, moveRange])
  const moveY = useTransform(sy, [-0.5, 0.5], [-moveRange * 0.65, moveRange * 0.65])
  const rotateY = useTransform(sx, [-0.5, 0.5], [-tiltRange, tiltRange])
  const rotateX = useTransform(sy, [-0.5, 0.5], [tiltRange * 0.8, -tiltRange * 0.8])
  const glareBg = useMotionTemplate`radial-gradient(120px circle at ${glareX}% ${glareY}%, rgba(198, 237, 224, 0.22), transparent 72%)`

  const interactive = !prefersReducedMotion && !disabled

  const handleMove = (event: MouseEvent<HTMLDivElement>) => {
    if (!interactive) return
    const rect = ref.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || rect.height === 0) return
    const px = (event.clientX - rect.left) / rect.width
    const py = (event.clientY - rect.top) / rect.height
    normX.set(px - 0.5)
    normY.set(py - 0.5)
    glareX.set(px * 100)
    glareY.set(py * 100)
  }

  const handleEnter = () => {
    if (!interactive) return
    setHovered(true)
  }

  const handleLeave = () => {
    setHovered(false)
    normX.set(0)
    normY.set(0)
  }

  return (
    <div
      ref={ref}
      onMouseMove={handleMove}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      style={{ perspective: 900 }}
      className={cn('relative', className)}
    >
      <motion.div
        style={
          interactive
            ? {
                x: moveX,
                y: moveY,
                rotateX,
                rotateY,
                transformStyle: 'preserve-3d',
              }
            : undefined
        }
        animate={
          interactive
            ? {
                scale: hovered ? 1.04 : 1,
                z: hovered ? depth : 0,
              }
            : { scale: 1, z: 0 }
        }
        transition={{ type: 'spring', stiffness: 360, damping: 24, mass: 0.5 }}
        className={cn(
          'relative rounded-xl transition-shadow duration-200',
          hovered && interactive && 'shadow-[0_14px_24px_-10px_rgba(0,0,0,0.52)]',
        )}
      >
        {interactive && (
          <motion.span
            aria-hidden="true"
            style={{ background: glareBg }}
            animate={{ opacity: hovered ? 1 : 0 }}
            transition={{ duration: 0.18 }}
            className="pointer-events-none absolute inset-0 z-20 rounded-[inherit]"
          />
        )}
        {children}
      </motion.div>
    </div>
  )
}

interface SidebarProps {
  collapsed: boolean
  onToggleCollapse: () => void
  mobileOpen: boolean
  onCloseMobile: () => void
}

export function Sidebar({ collapsed, onToggleCollapse, mobileOpen, onCloseMobile }: SidebarProps) {
  const { profile } = useAppState()
  const { user, status: authStatus, signOut } = useAuth()
  const counts = useCounts()
  const pathname = useRouterLocation().pathname
  const navigate = useRouterNavigate()
  const role = user?.role ?? 'CLIENT'
  const isClient = role === 'CLIENT'
  const navigation = ROLE_NAV[role]
  const displayName = user?.full_name || profile.name
  const displayRole = role === 'ADMIN' ? 'Platform Administrator' : isClient ? 'Client / Project Owner' : 'Freelancer / Builder'
  const shortRole = role === 'ADMIN' ? 'Admin' : isClient ? 'Client' : 'Freelancer'
  const profileHref = role === 'ADMIN' ? '/dashboard/settings' : '/dashboard/profile'
  const prefersReducedMotion = useReducedMotion()

  const [activePopover, setActivePopover] = useState<'account' | 'search' | 'notifications' | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [signingOut, setSigningOut] = useState(false)
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const footerRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  // Subtle whole-sidebar 3D container tilt & ambient emerald cursor glow
  const asideRef = useRef<HTMLElement>(null)
  const shellX = useMotionValue(0)
  const shellY = useMotionValue(0)
  const spotlightX = useMotionValue(50)
  const spotlightY = useMotionValue(25)
  const shellSpringX = useSpring(shellX, { stiffness: 160, damping: 24, mass: 0.7 })
  const shellSpringY = useSpring(shellY, { stiffness: 160, damping: 24, mass: 0.7 })
  const shellRotateY = useTransform(shellSpringX, [-0.5, 0.5], [-2.2, 2.2])
  const shellRotateX = useTransform(shellSpringY, [-0.5, 0.5], [1.8, -1.8])
  const spotlightBg = useMotionTemplate`radial-gradient(280px circle at ${spotlightX}% ${spotlightY}%, rgba(74, 222, 168, 0.14), transparent 72%)`

  const handleAsideMouseMove = (event: MouseEvent<HTMLElement>) => {
    if (prefersReducedMotion || collapsed) return
    const rect = asideRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || rect.height === 0) return
    const px = (event.clientX - rect.left) / rect.width
    const py = (event.clientY - rect.top) / rect.height
    shellX.set(px - 0.5)
    shellY.set(py - 0.5)
    spotlightX.set(px * 100)
    spotlightY.set(py * 100)
  }

  const handleAsideMouseLeave = () => {
    shellX.set(0)
    shellY.set(0)
  }

  useEffect(() => {
    if (!activePopover) return
    const onDown = (e: MouseEvent | globalThis.MouseEvent) => {
      if (footerRef.current && !footerRef.current.contains(e.target as Node)) {
        setActivePopover(null)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActivePopover(null)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [activePopover])

  useEffect(() => {
    if (activePopover === 'search') {
      const timer = window.setTimeout(() => searchInputRef.current?.focus(), 40)
      return () => window.clearTimeout(timer)
    }
  }, [activePopover])

  useEffect(() => {
    if (authStatus !== 'authenticated' || !user) {
      setNotifications([])
      setUnreadCount(0)
      return
    }
    let active = true
    listNotifications({ offset: 0, limit: 8 })
      .then((res) => {
        if (active) {
          setNotifications(res.items)
          setUnreadCount(res.unread_count)
        }
      })
      .catch(() => {
        // Ignore transient notification fetch failures in sidebar chrome.
      })
    return () => {
      active = false
    }
  }, [authStatus, user, pathname, activePopover])

  const quickSearchItems = useMemo(() => {
    const allItems = [...navigation, ...ACCOUNT_NAV]
    const term = searchQuery.trim().toLowerCase()
    if (!term) return allItems
    return allItems.filter((item) => {
      const label = !isClient && item.freelancerLabel ? item.freelancerLabel : item.label
      return label.toLowerCase().includes(term) || item.href.toLowerCase().includes(term)
    })
  }, [navigation, searchQuery, isClient])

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
    setActivePopover(null)
    onCloseMobile()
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

  async function handleLogout() {
    if (signingOut) return
    setSigningOut(true)
    setLogoutError(null)
    try {
      await signOut()
      setActivePopover(null)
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
        <Sidebar3DItem depth={16} moveRange={6} tiltRange={8}>
          <Link
            href={item.href}
            onClick={onCloseMobile}
            aria-current={active ? 'page' : undefined}
            title={collapsed ? label : undefined}
            className={cn(
              'group relative flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[13.5px] transition-colors',
              active
                ? 'font-semibold text-[#08352a]'
                : 'font-medium text-[#e4f4ed]/90 hover:bg-white/10 hover:text-white',
              collapsed && 'lg:justify-center lg:px-0',
            )}
          >
            {active && (
              <motion.span
                layoutId="sidebar-active-pill"
                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                className="absolute inset-0 rounded-xl bg-[#c6ede0] shadow-[0_8px_20px_-6px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.85),inset_0_-2px_0_rgba(11,93,69,0.2)]"
              />
            )}
            <Icon
              className={cn(
                'relative z-10 size-[17px] shrink-0 transition-transform duration-200 group-hover:scale-110',
                active ? 'text-[#08352a]' : 'text-[#b7e2d1]',
              )}
              aria-hidden="true"
            />
            <span className={cn('relative z-10 flex-1 truncate', collapsed && 'lg:sr-only')}>{label}</span>
            {item.count && (
              <span
                className={cn(
                  'relative z-10 flex size-5 items-center justify-center rounded-full text-[11px] font-semibold',
                  active ? 'bg-[#08352a]/12 text-[#08352a]' : 'bg-white/15 text-white',
                  collapsed && 'lg:hidden',
                )}
              >
                {counts[item.count]}
              </span>
            )}
          </Link>
        </Sidebar3DItem>
      </li>
    )
  }

  return (
    <>
      <div
        className={cn('fixed inset-0 z-40 bg-foreground/35 backdrop-blur-[2px] lg:hidden', mobileOpen ? 'block' : 'hidden')}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <div style={{ perspective: 1300 }} className="relative z-50 shrink-0">
        <motion.aside
          ref={asideRef}
          onMouseMove={handleAsideMouseMove}
          onMouseLeave={handleAsideMouseLeave}
          style={
            !prefersReducedMotion && !collapsed
              ? { rotateX: shellRotateX, rotateY: shellRotateY, transformStyle: 'preserve-3d' }
              : undefined
          }
          className={cn(
            'fixed inset-y-0 left-0 z-50 flex w-[248px] flex-col overflow-visible border border-emerald-200/15 bg-gradient-to-b from-[#0b4034] via-[#09362b] to-[#062920] text-white shadow-[0_22px_48px_-14px_rgba(5,32,25,0.58),inset_0_1px_0_rgba(255,255,255,0.16)] transition-[width,transform] duration-200 lg:sticky lg:top-3 lg:my-3 lg:ml-3 lg:h-[calc(100dvh-24px)] lg:w-[244px] lg:translate-x-0 lg:rounded-[22px]',
            mobileOpen ? 'translate-x-0' : '-translate-x-full',
            collapsed && 'lg:w-[76px]',
          )}
          aria-label="Workspace navigation"
        >
          {/* Ambient cursor-following emerald spotlight */}
          {!prefersReducedMotion && (
            <motion.div
              aria-hidden="true"
              style={{ background: spotlightBg }}
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
            />
          )}

          {/* Brand Header */}
          <div className="relative z-10 flex items-center justify-between gap-2 px-4 pt-5 pb-4">
            <Sidebar3DItem depth={14} moveRange={4} tiltRange={6} className={cn(collapsed && 'lg:hidden')}>
              <Link href="/" aria-label="BriefReady home" className="block rounded-xl px-1 py-0.5">
                <Logo tone="dark" />
              </Link>
            </Sidebar3DItem>

            {collapsed && (
              <Sidebar3DItem depth={14} moveRange={4} tiltRange={6} className="hidden lg:mx-auto lg:block">
                <Link href="/" aria-label="BriefReady home" className="block rounded-xl p-1">
                  <LogoMark tone="dark" />
                </Link>
              </Sidebar3DItem>
            )}

            <Sidebar3DItem depth={12} moveRange={3} tiltRange={6} className={cn('hidden lg:block', collapsed && 'lg:hidden')}>
              <button
                type="button"
                onClick={onToggleCollapse}
                className="rounded-xl p-1.5 text-white/70 transition-colors hover:bg-white/12 hover:text-white"
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose className="size-4.5" />
              </button>
            </Sidebar3DItem>

            <button
              type="button"
              onClick={onCloseMobile}
              className="rounded-xl p-1.5 text-white/75 hover:bg-white/12 hover:text-white lg:hidden"
              aria-label="Close menu"
            >
              <X className="size-5" />
            </button>
          </div>

          {/* Navigation Lists */}
          <nav className="relative z-10 min-h-0 flex-1 overflow-y-auto px-3 py-2" aria-label="Main">
            <p className={cn('mb-2 px-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#a7d8c6]/70', collapsed && 'lg:sr-only')}>
              {role === 'ADMIN' ? 'Admin menu' : isClient ? 'Client menu' : 'Freelancer menu'}
            </p>
            <ul className="flex flex-col gap-1">{navigation.map(renderItem)}</ul>

            <p className={cn('mt-6 mb-2 px-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#a7d8c6]/70', collapsed && 'lg:sr-only')}>
              Account
            </p>
            <ul className="flex flex-col gap-1">{ACCOUNT_NAV.map(renderItem)}</ul>
          </nav>

          {/* Bottom Utility Bar matching reference: Search, Notifications, Account Avatar */}
          <div ref={footerRef} className="relative z-20 mt-auto shrink-0 border-t border-white/15 px-3.5 py-3.5">
            <AnimatePresence>
              {activePopover === 'search' && (
                <motion.div
                  initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.97 }}
                  transition={{ duration: 0.18, ease: EASE_OUT }}
                  className="br-account-glass br-account-popover absolute bottom-full left-3 right-3 z-[var(--z-popover)] mb-2.5 !w-auto min-w-[230px]"
                >
                  <label className="relative block">
                    <span className="sr-only">Quick jump navigation</span>
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <input
                      ref={searchInputRef}
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Jump to workspace page…"
                      className="h-9 w-full rounded-lg border border-primary/15 bg-white/90 pr-2.5 pl-8 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </label>
                  <ul className="mt-2 flex max-h-52 flex-col gap-1 overflow-y-auto">
                    {quickSearchItems.map((item) => {
                      const Icon = item.icon
                      const label = !isClient && item.freelancerLabel ? item.freelancerLabel : item.label
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            onClick={() => {
                              setActivePopover(null)
                              setSearchQuery('')
                              onCloseMobile()
                            }}
                            className="br-account-menu-item group !min-h-[36px] text-xs"
                          >
                            <Icon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                            <span className="truncate">{label}</span>
                          </Link>
                        </li>
                      )
                    })}
                    {quickSearchItems.length === 0 && (
                      <li className="px-3 py-2 text-xs text-muted-foreground">No matching pages found.</li>
                    )}
                  </ul>
                </motion.div>
              )}

              {activePopover === 'notifications' && (
                <motion.div
                  initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.97 }}
                  transition={{ duration: 0.18, ease: EASE_OUT }}
                  className="br-account-glass br-account-popover absolute bottom-full left-3 z-[var(--z-popover)] mb-2.5 !w-[272px]"
                >
                  <div className="flex items-center justify-between border-b border-primary/10 px-2 pb-2 pt-0.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Notifications</p>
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
                  <ul className="mt-1.5 flex max-h-64 flex-col gap-1 overflow-y-auto">
                    {notifications.map((n) => (
                      <li key={n.id}>
                        <button
                          type="button"
                          onClick={() => void handleNotificationClick(n)}
                          className={cn(
                            'flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-white/80',
                            !n.is_read && 'bg-emerald-50/75',
                          )}
                        >
                          <span
                            className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.is_read ? 'bg-transparent' : 'bg-[#cf4e27]')}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block font-semibold text-foreground">{n.title}</span>
                            <span className="mt-0.5 block line-clamp-2 text-muted-foreground">{n.message}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                    {notifications.length === 0 && (
                      <li className="px-2.5 py-3 text-xs text-muted-foreground">You&apos;re all caught up.</li>
                    )}
                  </ul>
                </motion.div>
              )}

              {activePopover === 'account' && (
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
                    'br-account-glass br-account-popover absolute bottom-full z-[var(--z-popover)] mb-2.5 max-h-[calc(100dvh-140px)] overflow-y-auto',
                    collapsed ? 'lg:left-2.5 lg:right-auto lg:w-[248px]' : 'left-2.5 right-2.5 !w-auto',
                  )}
                >
                  <div className="flex items-center gap-2.5 border-b border-primary/10 px-1.5 pb-2.5 pt-1">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] font-bold text-brand-foreground shadow-xs">
                      {initials(displayName)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold leading-tight text-foreground">{displayName}</p>
                      {user?.email && <p className="mt-0.5 truncate text-[11px] leading-tight text-muted-foreground">{user.email}</p>}
                      <p className="mt-0.5 truncate text-[10px] font-semibold uppercase tracking-wider text-primary">{shortRole}</p>
                    </div>
                  </div>
                  <div className="mt-2 rounded-[10px] border border-primary/12 bg-secondary/60 px-2.5 py-2">
                    <p className="text-[11px] font-semibold text-primary">
                      {role === 'ADMIN' ? 'Admin View Active' : isClient ? 'Client View Active' : 'Freelancer View Active'}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                      {role === 'ADMIN'
                        ? 'Inspect all projects, legacy records, and authorization state.'
                        : isClient
                          ? 'Define scope, assign freelancers, and manage briefs.'
                          : 'Review assigned projects, feasibility reports, and PRDs.'}
                    </p>
                  </div>
                  <ul className="mt-2 flex flex-col gap-1.5" role="menu" aria-label="Account actions">
                    <li role="none">
                      <Link
                        href={profileHref}
                        role="menuitem"
                        onClick={() => {
                          setActivePopover(null)
                          onCloseMobile()
                        }}
                        className="br-account-menu-item group"
                      >
                        <User className="size-4 shrink-0 text-primary transition-colors group-hover:text-[var(--br-emerald)]" aria-hidden="true" />
                        <span>My Profile</span>
                      </Link>
                    </li>
                    <li role="none">
                      <Link
                        href="/dashboard/settings"
                        role="menuitem"
                        onClick={() => {
                          setActivePopover(null)
                          onCloseMobile()
                        }}
                        className="br-account-menu-item group"
                      >
                        <Settings className="size-4 shrink-0 text-primary transition-colors group-hover:text-[var(--br-emerald)]" aria-hidden="true" />
                        <span>Account Settings</span>
                      </Link>
                    </li>
                    <li role="none">
                      <Link
                        href="/dashboard/help"
                        role="menuitem"
                        onClick={() => {
                          setActivePopover(null)
                          onCloseMobile()
                        }}
                        className="br-account-menu-item group"
                      >
                        <HelpCircle className="size-4 shrink-0 text-primary transition-colors group-hover:text-[var(--br-emerald)]" aria-hidden="true" />
                        <span>Help &amp; Support</span>
                      </Link>
                    </li>
                    <li role="none" className="mt-1 border-t border-primary/10 pt-2">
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
                        className="br-account-menu-item br-account-menu-item--destructive w-full text-left disabled:opacity-60"
                      >
                        <LogOut className="size-4 shrink-0" aria-hidden="true" />
                        <span>{signingOut ? 'Logging out...' : 'Log out'}</span>
                      </button>
                    </li>
                  </ul>
                </motion.div>
              )}
            </AnimatePresence>

            <div className={cn('flex items-center gap-2.5', collapsed && 'lg:flex-col lg:gap-2')}>
              <Sidebar3DItem depth={16} moveRange={5} tiltRange={10} className={cn(collapsed && 'lg:hidden')}>
                <button
                  type="button"
                  onClick={() => setActivePopover((p) => (p === 'search' ? null : 'search'))}
                  aria-expanded={activePopover === 'search'}
                  aria-label="Quick navigation search"
                  className="flex size-10 items-center justify-center rounded-full bg-white text-[#08352a] shadow-[0_6px_16px_rgba(0,0,0,0.32),inset_0_-2px_0_rgba(11,93,69,0.16)] transition-colors hover:bg-[#eaf9f3]"
                >
                  <Search className="size-4" aria-hidden="true" />
                </button>
              </Sidebar3DItem>

              <Sidebar3DItem depth={16} moveRange={5} tiltRange={10} className={cn(collapsed && 'lg:hidden')}>
                <button
                  type="button"
                  onClick={() => setActivePopover((p) => (p === 'notifications' ? null : 'notifications'))}
                  aria-expanded={activePopover === 'notifications'}
                  aria-label={`Sidebar notifications, ${unreadCount} unread`}
                  className="relative flex size-10 items-center justify-center rounded-full bg-white text-[#08352a] shadow-[0_6px_16px_rgba(0,0,0,0.32),inset_0_-2px_0_rgba(11,93,69,0.16)] transition-colors hover:bg-[#eaf9f3]"
                >
                  <Bell className="size-4" aria-hidden="true" />
                  <span
                    className={cn(
                      'absolute top-2 right-2 size-2 rounded-full ring-2 ring-white',
                      unreadCount > 0 ? 'bg-[#cf4e27]' : 'bg-[#16a673]/80',
                    )}
                    aria-hidden="true"
                  />
                </button>
              </Sidebar3DItem>

              <Sidebar3DItem depth={16} moveRange={5} tiltRange={9} className={cn('flex-1', collapsed && 'lg:flex-none')}>
                <button
                  type="button"
                  onClick={() => setActivePopover((p) => (p === 'account' ? null : 'account'))}
                  aria-expanded={activePopover === 'account'}
                  aria-haspopup="menu"
                  aria-label={`${displayName}, ${displayRole} — Account menu`}
                  title={collapsed ? `${displayName} — Account menu` : undefined}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-full px-2.5 py-1.5 text-left transition-colors hover:bg-white/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8fd3b5]',
                    activePopover === 'account' && 'bg-white/14',
                    collapsed && 'lg:justify-center lg:px-1',
                  )}
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/18 text-xs font-bold text-white ring-1 ring-white/25">
                    {initials(displayName)}
                  </span>
                  <span className={cn('min-w-0 flex-1', collapsed && 'lg:sr-only')}>
                    <span className="block truncate text-[12.5px] font-semibold leading-tight text-white">
                      {displayName.split(' ')[0]}
                    </span>
                    <span className="block truncate text-[10px] leading-tight text-[#b7e2d1]/80">{shortRole}</span>
                  </span>
                </button>
              </Sidebar3DItem>
            </div>
          </div>
        </motion.aside>
      </div>
    </>
  )
}
