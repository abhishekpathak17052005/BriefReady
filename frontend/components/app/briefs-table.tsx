'use client'

import { Link } from '@/components/navigation/link'
import { useMemo, useState } from 'react'
import { ArrowRight, FolderOpen, Search, Trash2 } from 'lucide-react'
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

      <div className="flex flex-col gap-3 rounded-xl border bg-card p-3 lg:flex-row lg:items-center lg:justify-between lg:p-3.5">
        <label className="relative w-full lg:max-w-sm">
          <span className="sr-only">Search briefs</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search briefs by title, ID, or keywords..."
            className="h-9 w-full rounded-lg border bg-background/60 pr-3 pl-8 text-xs outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <nav aria-label="Filter briefs" className="flex gap-1 overflow-x-auto rounded-lg border bg-muted/60 p-1">
          {TABS.map((tab) => (
            <Link
              key={tab.key}
              href={tab.href}
              aria-current={tab.key === filter ? 'page' : undefined}
              className={cn(
                'shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                tab.key === filter ? 'bg-card text-primary shadow-sm' : 'text-foreground/75 hover:text-foreground',
              )}
            >
              {tab.label}
            </Link>
          ))}
        </nav>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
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
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[660px] text-left">
              <thead className="border-b bg-muted/40 text-xs text-foreground/75">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">Brief Title</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Created By</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Date Created</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Requirements</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Status</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((b) => (
                  <tr key={b.id} className="transition-colors hover:bg-muted/30">
                    <td className="max-w-xs px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Link href={`/dashboard/briefs/${b.id}`} className="text-sm font-semibold hover:text-primary">
                          {b.title}
                        </Link>
                        <BriefId id={b.id} />
                      </div>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">{b.description}</p>
                    </td>
                    <td className="px-3 py-3"><RoleBadge role={b.createdBy} /></td>
                    <td className="px-3 py-3 text-xs whitespace-nowrap text-foreground/80">{dateFmt.format(new Date(b.createdAt))}</td>
                    <td className="px-3 py-3 text-xs whitespace-nowrap">{b.requirements.length} requirements</td>
                    <td className="px-3 py-3"><StatusBadge status={b.status} /></td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <Link
                          href={`/dashboard/briefs/${b.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border bg-card px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap hover:border-brand/50 hover:bg-secondary"
                        >
                          Open &amp; Edit <ArrowRight className="size-3.5" aria-hidden="true" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Delete ${b.title}?`)) actions.deleteBrief(b.id)
                          }}
                          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-destructive"
                          aria-label={`Delete ${b.title}`}
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
