'use client'

import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Link } from '@/components/navigation/link'
import { ArrowRight, FolderOpen, Search, Trash2 } from 'lucide-react'
import { EASE_OUT, staggerContainer, staggerItem } from '@/components/motion/primitives'
import { actions, openClarifications, useAppState } from '@/lib/store'
import type { Brief } from '@/lib/types'
import { cn } from '@/lib/utils'
import { BriefId, RoleBadge, StatusBadge } from './badges'

export type BriefFilter = 'all' | 'pending' | 'clarifications' | 'approved'

const TABS: { key: BriefFilter; label: string; href: string }[] = [
  { key: 'all', label: 'All', href: '/dashboard/briefs' },
  { key: 'pending', label: 'Pending Approval', href: '/dashboard/pending' },
  { key: 'clarifications', label: 'Clarifications', href: '/dashboard/clarifications' },
  { key: 'approved', label: 'Approved', href: '/dashboard/approved' },
]

export const matchesFilter = (b: Brief, filter: BriefFilter) => {
  if (filter === 'pending') return b.status === 'draft'
  if (filter === 'clarifications') return openClarifications(b) > 0
  if (filter === 'approved') return b.status === 'approved'
  return true
}

const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export function BriefsTable({ filter, intro }: { filter: BriefFilter; intro: string }) {
  const { briefs } = useAppState()
  const [query, setQuery] = useState('')

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return briefs
      .filter((b) => matchesFilter(b, filter))
      .filter((b) => !q || `${b.title} ${b.id} ${b.description}`.toLowerCase().includes(q))
  }, [briefs, filter, query])

  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-muted-foreground">{intro}</p>

      <div className="glass-panel flex flex-col gap-3 rounded-2xl border p-3 lg:flex-row lg:items-center lg:justify-between lg:p-3.5">
        <label className="relative w-full lg:max-w-sm">
          <span className="sr-only">Search briefs</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search briefs by title, ID, or keywords..."
            className="h-9 w-full rounded-lg border bg-white/75 pr-3 pl-8 text-xs outline-none backdrop-blur-xs placeholder:text-muted-foreground focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <nav aria-label="Filter briefs" className="flex flex-wrap gap-1 rounded-xl border border-white/70 bg-muted/70 p-1 backdrop-blur-xs">
          {TABS.map((tab) => {
            const isActive = tab.key === filter
            return (
              <Link
                key={tab.key}
                href={tab.href}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'relative inline-flex min-h-10 items-center rounded-lg px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-0',
                  isActive ? 'text-primary' : 'text-foreground/75 hover:text-foreground',
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="brief-filter-pill"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-white shadow-xs"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </Link>
            )
          })}
        </nav>
      </div>

      <div className="glass-panel overflow-hidden rounded-2xl border">
        {rows.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            className="flex flex-col items-center gap-3 px-6 py-14 text-center"
          >
            <span className="flex size-12 items-center justify-center rounded-xl bg-secondary text-primary">
              <FolderOpen className="size-6" aria-hidden="true" />
            </span>
            <p className="font-semibold">No briefs here yet</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {query ? 'Try a different search term.' : 'Create a brief from a client request to see it listed.'}
            </p>
            <Link href="/dashboard/new" className="mt-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
              New Project Brief
            </Link>
          </motion.div>
        ) : (
          <div className="responsive-table">
            <table role="table" className="w-full text-left">
              <thead role="rowgroup" className="border-b bg-white/45 text-xs text-foreground/75">
                <tr role="row">
                  <th role="columnheader" scope="col" className="px-4 py-3 font-semibold">Brief Title</th>
                  <th role="columnheader" scope="col" className="px-3 py-3 font-semibold">Created By</th>
                  <th role="columnheader" scope="col" className="px-3 py-3 font-semibold">Date Created</th>
                  <th role="columnheader" scope="col" className="px-3 py-3 font-semibold">Requirements</th>
                  <th role="columnheader" scope="col" className="px-3 py-3 font-semibold">Status</th>
                  <th role="columnheader" scope="col" className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <motion.tbody role="rowgroup"
                variants={staggerContainer}
                initial="hidden"
                animate="visible"
                className="divide-y"
              >
                <AnimatePresence>
                  {rows.map((b) => (
                    <motion.tr role="row"
                      key={b.id}
                      variants={staggerItem}
                      exit={{ opacity: 0, x: -12, transition: { duration: 0.18, ease: EASE_OUT } }}
                      className="transition-colors hover:bg-white/60"
                    >
                      <td role="cell" className="max-w-xs px-4 py-3">
                        <div className="flex items-center gap-2">
                          <Link href={`/dashboard/briefs/${b.id}`} className="text-sm font-semibold hover:text-primary">
                            {b.title}
                          </Link>
                          <BriefId id={b.id} />
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">{b.description}</p>
                      </td>
                      <td role="cell" data-label="Created by" className="px-3 py-3"><RoleBadge role={b.createdBy} /></td>
                      <td role="cell" data-label="Date created" className="px-3 py-3 text-xs whitespace-nowrap text-foreground/80">{dateFmt.format(new Date(b.createdAt))}</td>
                      <td role="cell" data-label="Requirements" className="px-3 py-3 text-xs whitespace-nowrap">{b.requirements.length} requirements</td>
                      <td role="cell" data-label="Status" className="px-3 py-3"><StatusBadge status={b.status} /></td>
                      <td role="cell" data-label="Actions" className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <Link
                            href={`/dashboard/briefs/${b.id}`}
                            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[9px] border bg-white/80 px-3 text-xs font-semibold leading-none whitespace-nowrap transition hover:border-brand/50 hover:bg-secondary"
                          >
                            Open &amp; Edit <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`Delete ${b.title}?`)) actions.deleteBrief(b.id)
                            }}
                            className="inline-flex size-8 items-center justify-center rounded-[9px] text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
                            aria-label={`Delete ${b.title}`}
                          >
                            <Trash2 className="size-3.5 shrink-0" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </motion.tr>
                  ))}
                </AnimatePresence>
              </motion.tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
