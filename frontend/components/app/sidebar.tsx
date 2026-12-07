'use client'

import { motion } from 'framer-motion'
import { useLocation } from 'react-router-dom'
import { Link } from '@/components/navigation/link'
import { PanelLeftClose, X } from 'lucide-react'
import { Logo, LogoMark } from '@/components/brand/logo'
import { openClarifications, useAppState } from '@/lib/store'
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

function useCounts(): Record<CountKey, number> {
  const { briefs } = useAppState()
  return {
    all: briefs.length,
    pending: briefs.filter((b) => b.status === 'draft').length,
    clarifications: briefs.reduce((n, b) => n + openClarifications(b), 0),
    approved: briefs.filter((b) => b.status === 'approved').length,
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
  const { user } = useAuth()
  const counts = useCounts()
  const pathname = useLocation().pathname
  const role = user?.role ?? 'CLIENT'
  const isClient = role === 'CLIENT'
  const navigation = ROLE_NAV[role]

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
            'relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors',
            active ? 'font-semibold text-primary' : 'text-foreground/85 hover:bg-white/60',
            collapsed && 'lg:justify-center lg:px-0',
          )}
        >
          {active && (
            <motion.span
              layoutId="sidebar-active-pill"
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              className="absolute inset-0 rounded-lg border border-brand/20 bg-sidebar-accent/90 shadow-xs"
            />
          )}
          <Icon className="relative z-10 size-4 shrink-0" aria-hidden="true" />
          <span className={cn('relative z-10 flex-1 truncate', collapsed && 'lg:sr-only')}>{label}</span>
          {item.count && (
            <span
              className={cn(
                'relative z-10 flex size-5 items-center justify-center rounded-full bg-white/80 text-[11px] font-semibold text-foreground/80',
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
        className={cn(
          'glass-chrome fixed inset-y-0 left-0 z-50 flex w-[240px] flex-col border-r border-white/75 shadow-[4px_0_24px_rgba(11,93,69,0.04)] transition-transform lg:sticky lg:top-0 lg:w-[238px] lg:h-dvh lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
          collapsed && 'lg:w-[68px]',
        )}
        aria-label="Workspace navigation"
      >
        <div className="flex h-[58px] items-center justify-between gap-2 border-b border-sidebar-border px-4">
          <Link href="/" aria-label="BriefReady home" className={cn(collapsed && 'lg:hidden')}>
            <Logo />
          </Link>
          {collapsed && (
            <Link href="/" aria-label="BriefReady home" className="hidden lg:mx-auto lg:block">
              <LogoMark />
            </Link>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            className={cn('hidden rounded-lg p-2 text-muted-foreground hover:bg-muted lg:block', collapsed && 'lg:hidden')}
            aria-label="Collapse sidebar"
          >
            <PanelLeftClose className="size-5" />
          </button>
          <button type="button" onClick={onCloseMobile} className="rounded-lg p-2 text-muted-foreground hover:bg-muted lg:hidden" aria-label="Close menu">
            <X className="size-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3.5" aria-label="Main">
          <p className={cn('mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground', collapsed && 'lg:sr-only')}>
            {role === 'ADMIN' ? 'Admin menu' : isClient ? 'Client menu' : 'Freelancer menu'}
          </p>
          <ul className="flex flex-col gap-1">{navigation.map(renderItem)}</ul>
          <p className={cn('mb-1.5 mt-5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground', collapsed && 'lg:sr-only')}>
            Account
          </p>
          <ul className="flex flex-col gap-1">{ACCOUNT_NAV.map(renderItem)}</ul>
        </nav>

        <div className="border-t border-sidebar-border p-2">
          <div className={cn('rounded-lg border border-border bg-muted/60 p-2.5', collapsed && 'lg:hidden')}>
            <p className="text-[11px] font-semibold text-primary">
              {role === 'ADMIN' ? 'Admin View Active' : isClient ? 'Client View Active' : 'Freelancer View Active'}
            </p>
            <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">
              {role === 'ADMIN'
                ? 'Inspect all projects, legacy records, and authorization state.'
                : isClient
                  ? 'Define scope, assign freelancers, and manage briefs.'
                  : 'Review assigned projects, feasibility reports, and PRDs.'}
            </p>
          </div>
          <div className={cn('mt-2 flex items-center gap-2 px-0.5', collapsed && 'lg:justify-center')}>
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-[10px] font-bold text-brand-foreground">
              {initials(user?.full_name || profile.name)}
            </span>
            <span className={cn('min-w-0', collapsed && 'lg:sr-only')}>
              <span className="block truncate text-[11px] font-semibold">{user?.full_name || profile.name}</span>
              <span className="block truncate text-[10px] text-muted-foreground">{role === 'ADMIN' ? 'Platform Administrator' : isClient ? 'Client / Project Owner' : 'Freelancer / Builder'}</span>
            </span>
          </div>
        </div>
      </aside>
    </>
  )
}
