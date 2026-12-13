'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  LayoutGrid,
  List,
  MoreHorizontal,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { LegacyOwnerAdoptionControl } from '@/components/app/admin-console'
import { EASE_OUT, staggerContainer, staggerItem } from '@/components/motion/primitives'
import {
  getClarificationSession,
  type AdminUserItem,
  type ClarificationSession,
  type ProjectListItem,
} from '@/lib/clarification-api'
import { cn } from '@/lib/utils'

type StatusFilter = '' | 'in_progress' | 'complete'
type SortOrder = 'newest' | 'oldest' | 'progress'
type ViewMode = 'split' | 'grid'

interface ProjectsWorkspaceProps {
  items: ProjectListItem[]
  total: number
  statusFilter: StatusFilter
  onStatusFilterChange: (next: StatusFilter) => void
  clientLabel?: string
  showAdminScope?: boolean
  adminScope?: 'all' | 'legacy' | 'owned'
  onAdminScopeChange?: (next: 'all' | 'legacy' | 'owned') => void
  showLegacyAdoption?: boolean
  activeClients?: AdminUserItem[]
  onAdopted?: () => void
  offset: number
  pageSize: number
  emptyState?: {
    title: string
    message: string
    action?: string | null
  }
}

const shortDateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const longDateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

function deriveProjectTitle(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim()
  if (!cleaned) return 'Untitled Project'
  const firstSentence = cleaned.split(/[.!?\n]/)[0]?.trim() || cleaned
  return firstSentence.length > 56 ? `${firstSentence.slice(0, 53)}…` : firstSentence
}

function deriveProjectTag(project: ProjectListItem): string {
  const datePart = shortDateFmt.format(new Date(project.updated_at))
  const kind = project.has_brief ? 'Brief Ready' : 'Scoping'
  return `${kind} · ${datePart}`
}

export function ProjectsWorkspace({
  items,
  total,
  statusFilter,
  onStatusFilterChange,
  clientLabel = 'Workspace',
  showAdminScope = false,
  adminScope = 'all',
  onAdminScopeChange,
  showLegacyAdoption = false,
  activeClients = [],
  onAdopted,
  offset,
  pageSize,
  emptyState,
}: ProjectsWorkspaceProps) {
  const prefersReducedMotion = useReducedMotion()
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest')
  const [viewMode, setViewMode] = useState<ViewMode>('split')
  const [selectedSessionId, setSelectedSessionId] = useState<string>('')
  const [sessionCache, setSessionCache] = useState<Record<string, ClarificationSession>>({})
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const moreMenuRef = useRef<HTMLDivElement>(null)

  const sortedItems = useMemo(() => {
    const copy = [...items]
    if (sortOrder === 'oldest') {
      copy.sort((a, b) => +new Date(a.updated_at) - +new Date(b.updated_at))
    } else if (sortOrder === 'progress') {
      copy.sort((a, b) => {
        const ra = a.progress.total_questions ? a.progress.answered_questions / a.progress.total_questions : 0
        const rb = b.progress.total_questions ? b.progress.answered_questions / b.progress.total_questions : 0
        return rb - ra
      })
    } else {
      copy.sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at))
    }
    return copy
  }, [items, sortOrder])

  useEffect(() => {
    if (!sortedItems.some((item) => item.session_id === selectedSessionId)) {
      setSelectedSessionId(sortedItems[0]?.session_id ?? '')
    }
  }, [sortedItems, selectedSessionId])

  const selectedProject = sortedItems.find((item) => item.session_id === selectedSessionId) ?? sortedItems[0]
  const activeDetail = selectedProject ? sessionCache[selectedProject.session_id] : undefined

  useEffect(() => {
    if (!selectedProject || sessionCache[selectedProject.session_id]) return
    let active = true
    setLoadingDetail(true)
    getClarificationSession(selectedProject.session_id)
      .then((detail) => {
        if (active) {
          setSessionCache((prev) => ({ ...prev, [selectedProject.session_id]: detail }))
        }
      })
      .catch(() => {
        // Detail panel degrades gracefully to summary fields if session details fail to load.
      })
      .finally(() => {
        if (active) setLoadingDetail(false)
      })
    return () => {
      active = false
    }
  }, [selectedProject, sessionCache])

  useEffect(() => {
    if (!moreMenuOpen) return
    const onDown = (event: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
        setMoreMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [moreMenuOpen])

  const inProgressCount = items.filter((i) => i.status === 'in_progress').length
  const completeCount = items.filter((i) => i.status === 'complete').length

  const filterTabs: Array<{ key: StatusFilter; label: string; count: number }> = [
    { key: '', label: 'All Projects', count: statusFilter === '' ? total : items.length },
    { key: 'in_progress', label: 'In Progress', count: inProgressCount },
    { key: 'complete', label: 'Complete', count: completeCount },
  ]

  const requirements = useMemo(() => {
    const list = activeDetail?.requirements?.filter((r) => r.active !== false) ?? []
    return list.slice(0, 5)
  }, [activeDetail])

  return (
    <div className="flex flex-col gap-4">
      {/* Top Filter & View Switcher Pill Bar (matching Image 2) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#dce6e1] bg-white px-3.5 py-2.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter projects by status">
          {filterTabs.map((tab) => {
            const active = statusFilter === tab.key
            return (
              <button
                key={tab.key || 'all'}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onStatusFilterChange(tab.key)}
                className={cn(
                  'inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all',
                  active
                    ? 'bg-[#0b3e33] text-white shadow-xs'
                    : 'text-[#324a41] hover:bg-[#f1f6f3]',
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums',
                    active ? 'bg-white/18 text-white' : 'bg-[#eef4f1] text-[#355046]',
                  )}
                >
                  {tab.count}
                </span>
              </button>
            )
          })}

          {showAdminScope && onAdminScopeChange && (
            <label className="ml-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#526860]">
              <span className="sr-only">Project scope</span>
              <select
                value={adminScope}
                onChange={(e) => onAdminScopeChange(e.target.value as 'all' | 'legacy' | 'owned')}
                className="h-8 rounded-full border border-[#dce6e1] bg-[#f7faf8] px-3 text-xs font-semibold text-[#173028] outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="all">All scopes</option>
                <option value="owned">Owned projects</option>
                <option value="legacy">Legacy without owner</option>
              </select>
            </label>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setViewMode('split')}
            aria-label="Split workspace view"
            aria-pressed={viewMode === 'split'}
            className={cn(
              'flex size-8 items-center justify-center rounded-full transition-colors',
              viewMode === 'split'
                ? 'bg-[#c6ede0] text-[#09362c]'
                : 'text-[#61756d] hover:bg-[#f1f6f3]',
            )}
          >
            <List className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            aria-label="Card grid view"
            aria-pressed={viewMode === 'grid'}
            className={cn(
              'flex size-8 items-center justify-center rounded-full transition-colors',
              viewMode === 'grid'
                ? 'bg-[#c6ede0] text-[#09362c]'
                : 'text-[#61756d] hover:bg-[#f1f6f3]',
            )}
          >
            <LayoutGrid className="size-4" />
          </button>
        </div>
      </div>

      {sortedItems.length === 0 ? (
        <div className="glass-panel rounded-[22px] border p-8 text-center">
          <h2 className="font-semibold text-[#0d221b]">{emptyState?.title ?? 'No matching projects'}</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {statusFilter
              ? 'No projects match this status filter yet. Switch back to All Projects to view everything.'
              : (emptyState?.message ?? 'Create a project to start building your evidence-backed brief.')}
          </p>
          {statusFilter ? (
            <button
              type="button"
              onClick={() => onStatusFilterChange('')}
              className="mt-4 inline-flex rounded-lg bg-[#0b3e33] px-4 py-2 text-sm font-semibold text-white"
            >
              Show all projects
            </button>
          ) : (
            emptyState?.action && (
              <Link href="/dashboard/new" className="mt-4 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
                {emptyState.action}
              </Link>
            )
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <motion.div
          variants={staggerContainer}
          initial="hidden"
          animate="visible"
          className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
        >
          {sortedItems.map((project) => (
            <motion.article
              key={project.session_id}
              variants={staggerItem}
              whileHover={{ y: -2, transition: { duration: 0.18, ease: EASE_OUT } }}
              className="glass-panel rounded-2xl border p-5 transition-shadow hover:shadow-sm"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-muted-foreground">
                  Updated {shortDateFmt.format(new Date(project.updated_at))}
                </span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold',
                    project.status === 'complete'
                      ? 'bg-[#dcf5e8] text-[#0b5d45]'
                      : 'bg-[#fbe7e0] text-[#b4411e]',
                  )}
                >
                  <span
                    className={cn(
                      'size-1.5 rounded-full',
                      project.status === 'complete' ? 'bg-[#0b5d45]' : 'bg-[#cf4e27]',
                    )}
                    aria-hidden="true"
                  />
                  {project.status === 'complete' ? 'Complete' : 'In Progress'}
                </span>
              </div>
              <h2 className="mt-3 line-clamp-3 font-semibold text-[#0d221b]">{project.original_request}</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {project.progress.answered_questions} of {project.progress.total_questions} clarifications answered
                {project.has_brief ? ' · Brief available' : ''}
              </p>
              <Link
                href={`/dashboard/clarification-sessions/${encodeURIComponent(project.session_id)}`}
                className="mt-4 inline-flex rounded-lg bg-[#0b3e33] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#093229]"
              >
                {project.has_brief ? 'Review project brief' : 'Open project details'}
              </Link>
              {showLegacyAdoption && onAdopted && (
                <LegacyOwnerAdoptionControl
                  sessionId={project.session_id}
                  activeClients={activeClients}
                  onAdopted={onAdopted}
                />
              )}
            </motion.article>
          ))}
        </motion.div>
      ) : (
        /* Split Master-Detail Workspace (matching Image 2) */
        <div className="grid gap-5 lg:grid-cols-[360px_1fr] xl:grid-cols-[390px_1fr]">
          {/* Left Dark Forest Green Recent Projects List */}
          <motion.section
            aria-label="Recent projects selector"
            initial={prefersReducedMotion ? undefined : { opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.3, ease: EASE_OUT }}
            className="flex min-h-[420px] flex-col rounded-[22px] bg-gradient-to-b from-[#0b3e33] via-[#09352b] to-[#072a22] p-4 text-white shadow-[0_18px_38px_-14px_rgba(6,41,32,0.5)] md:p-5"
          >
            <div className="flex items-center justify-between gap-2 pb-3.5">
              <h2 className="text-base font-bold tracking-tight text-white">Recent Projects</h2>
              <label className="relative inline-flex items-center gap-1 text-xs text-white/75">
                <span className="sr-only">Sort projects</span>
                <span className="text-[11px] text-white/65">Sort by:</span>
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                  style={{ appearance: 'none', WebkitAppearance: 'none' }}
                  className="cursor-pointer appearance-none bg-transparent pr-5 text-[11.5px] font-semibold text-white outline-none"
                >
                  <option value="newest" className="text-foreground">Newest</option>
                  <option value="oldest" className="text-foreground">Oldest</option>
                  <option value="progress" className="text-foreground">Progress</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-0 size-3.5 text-white/70" aria-hidden="true" />
              </label>
            </div>

            <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto pr-0.5">
              {sortedItems.map((project) => {
                const selected = project.session_id === selectedProject?.session_id
                const isComplete = project.status === 'complete'
                return (
                  <button
                    key={project.session_id}
                    type="button"
                    onClick={() => {
                      setSelectedSessionId(project.session_id)
                      setMoreMenuOpen(false)
                    }}
                    aria-current={selected ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left transition-all',
                      selected
                        ? 'bg-[#c6ede0] text-[#08352a] shadow-[0_8px_20px_-6px_rgba(0,0,0,0.4)]'
                        : 'border border-white/8 bg-white/8 text-white hover:bg-white/14',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex size-10 shrink-0 items-center justify-center rounded-xl',
                        selected ? 'bg-white/75 text-[#08352a]' : 'bg-white/12 text-[#c6ede0]',
                      )}
                    >
                      <CalendarDays className="size-4" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-bold leading-snug">
                        {deriveProjectTitle(project.original_request)}
                      </p>
                      <p
                        className={cn(
                          'mt-0.5 truncate text-[11px]',
                          selected ? 'text-[#285447]' : 'text-white/65',
                        )}
                      >
                        {deriveProjectTag(project)}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold',
                          isComplete
                            ? 'bg-[#d8f5e7] text-[#0b5d45]'
                            : 'bg-[#fbe7e0] text-[#b4411e]',
                        )}
                      >
                        <span
                          className={cn('size-1.5 rounded-full', isComplete ? 'bg-[#0b5d45]' : 'bg-[#cf4e27]')}
                          aria-hidden="true"
                        />
                        {isComplete ? 'Complete' : 'In Progress'}
                      </span>
                      <span
                        className={cn(
                          'text-xs font-bold tabular-nums',
                          selected ? 'text-[#08352a]' : 'text-white/90',
                        )}
                      >
                        {project.progress.answered_questions}/{project.progress.total_questions}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-white/12 pt-3 text-[11px] text-white/70">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-[#3cd095]" aria-hidden="true" />
                Workspace synced
              </span>
              <span>just now</span>
            </div>
          </motion.section>

          {/* Right White Project Details Card */}
          {selectedProject && (
            <motion.section
              key={selectedProject.session_id}
              aria-label="Selected project details"
              initial={prefersReducedMotion ? undefined : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: EASE_OUT }}
              className="flex flex-col rounded-[22px] border border-[#dce6e1] bg-white p-5 shadow-[0_10px_30px_-12px_rgba(11,64,52,0.08)] md:p-6"
            >
              {/* Header Row */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#5c726a]">
                    Project details
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2.5">
                    <h2 className="text-xl font-bold tracking-tight text-[#0d221b] md:text-2xl">
                      {deriveProjectTitle(selectedProject.original_request)}
                    </h2>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                        selectedProject.status === 'complete'
                          ? 'bg-[#dcf5e8] text-[#0b5d45]'
                          : 'bg-[#fbe7e0] text-[#b4411e]',
                      )}
                    >
                      <span
                        className={cn(
                          'size-1.5 rounded-full',
                          selectedProject.status === 'complete' ? 'bg-[#0b5d45]' : 'bg-[#cf4e27]',
                        )}
                        aria-hidden="true"
                      />
                      {selectedProject.status === 'complete' ? 'Complete' : 'In Progress'}
                    </span>
                  </div>
                </div>

                <div ref={moreMenuRef} className="relative flex shrink-0 items-center gap-2">
                  <Link
                    href={`/dashboard/clarification-sessions/${encodeURIComponent(selectedProject.session_id)}`}
                    aria-label="Open project workspace"
                    title="Open project workspace"
                    className="flex size-9 items-center justify-center rounded-full bg-[#eef4f1] text-[#0d221b] transition hover:bg-[#dcebe4]"
                  >
                    <ArrowUpRight className="size-4" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => setMoreMenuOpen((open) => !open)}
                    aria-expanded={moreMenuOpen}
                    aria-label="More project links"
                    className="flex size-9 items-center justify-center rounded-full border border-[#dce6e1] bg-white text-[#344b43] transition hover:bg-[#f4f8f6]"
                  >
                    <MoreHorizontal className="size-4" />
                  </button>

                  {moreMenuOpen && (
                    <div className="br-popup-surface absolute right-0 top-full z-[var(--z-popover)] mt-2 w-52 p-1.5">
                      <Link
                        href={`/dashboard/clarification-sessions/${encodeURIComponent(selectedProject.session_id)}`}
                        className="br-account-menu-item !min-h-[36px] text-xs"
                      >
                        Clarification Session
                      </Link>
                      {selectedProject.has_brief && (
                        <Link
                          href={`/dashboard/clarification-sessions/${encodeURIComponent(selectedProject.session_id)}/brief`}
                          className="br-account-menu-item !min-h-[36px] text-xs"
                        >
                          Project Brief
                        </Link>
                      )}
                      <Link
                        href={`/dashboard/clarification-sessions/${encodeURIComponent(selectedProject.session_id)}/feasibility`}
                        className="br-account-menu-item !min-h-[36px] text-xs"
                      >
                        Feasibility &amp; Risks
                      </Link>
                      <Link
                        href={`/dashboard/clarification-sessions/${encodeURIComponent(selectedProject.session_id)}/cost-estimate`}
                        className="br-account-menu-item !min-h-[36px] text-xs"
                      >
                        Cost Estimate
                      </Link>
                      <Link
                        href={`/dashboard/clarification-sessions/${encodeURIComponent(selectedProject.session_id)}/implementation-plan`}
                        className="br-account-menu-item !min-h-[36px] text-xs"
                      >
                        Implementation Plan
                      </Link>
                    </div>
                  )}
                </div>
              </div>

              {/* 3-Column Metadata Strip */}
              <div className="mt-5 grid gap-4 border-b border-[#ebf1ee] pb-4 sm:grid-cols-3">
                <div>
                  <p className="text-[11px] font-medium text-[#6b7f77]">Client</p>
                  <p className="mt-0.5 text-sm font-bold text-[#0d221b]">{clientLabel}</p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[#6b7f77]">Updated</p>
                  <p className="mt-0.5 text-sm font-bold text-[#0d221b]">
                    {longDateFmt.format(new Date(selectedProject.updated_at))}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[#6b7f77]">Clarifications</p>
                  <p
                    className={cn(
                      'mt-0.5 text-sm font-bold tabular-nums',
                      selectedProject.status === 'complete' ? 'text-[#0b5d45]' : 'text-[#b4411e]',
                    )}
                  >
                    {selectedProject.progress.answered_questions} / {selectedProject.progress.total_questions} answered
                  </p>
                </div>
              </div>

              {/* Scope Area | Status | Evidence Table */}
              <div className="mt-4">
                <div className="grid grid-cols-[1fr_auto_auto] gap-4 border-b border-[#ebf1ee] pb-2 text-[11px] font-semibold text-[#6b7f77]">
                  <span>Scope Area</span>
                  <span className="w-24 text-center">Status</span>
                  <span className="w-24 text-right">Evidence</span>
                </div>

                {loadingDetail && !activeDetail ? (
                  <div className="space-y-2.5 py-4" role="status" aria-label="Loading scope areas">
                    <div className="h-5 w-4/5 animate-pulse rounded bg-[#eef4f1]" />
                    <div className="h-5 w-3/4 animate-pulse rounded bg-[#eef4f1]" />
                    <div className="h-5 w-2/3 animate-pulse rounded bg-[#eef4f1]" />
                  </div>
                ) : requirements.length > 0 ? (
                  <ul className="divide-y divide-[#f0f5f2]">
                    {requirements.map((req) => {
                      const confirmed = req.status === 'confirmed'
                      const evidenceText = req.source_quote
                        ? '1 quote'
                        : req.client_answer
                          ? 'client answer'
                          : confirmed
                            ? 'verified'
                            : 'open'
                      return (
                        <li
                          key={req.id}
                          className="grid grid-cols-[1fr_auto_auto] items-center gap-4 py-3 text-xs"
                        >
                          <span className="truncate font-medium text-[#172f26]" title={req.requirement}>
                            {req.requirement}
                          </span>
                          <span className="flex w-24 justify-center">
                            <span
                              className={cn(
                                'rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                                confirmed
                                  ? 'bg-[#dcf5e8] text-[#0b5d45]'
                                  : 'bg-[#fbe7e0] text-[#b4411e]',
                              )}
                            >
                              {confirmed ? 'Confirmed' : 'Needs input'}
                            </span>
                          </span>
                          <span
                            className={cn(
                              'w-24 text-right font-mono text-[11px]',
                              confirmed ? 'text-[#5b6f67]' : 'font-semibold text-[#b4411e]',
                            )}
                          >
                            {evidenceText}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="py-4 text-xs text-[#61756d]">
                    {selectedProject.original_request}
                  </p>
                )}
              </div>

              {/* Scoping Activity 4-Step Stepper Card */}
              <div className="mt-auto pt-5">
                <div className="rounded-2xl border border-[#e3ebe7] bg-[#f7faf8] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-[#0d221b]">Scoping Activity</h3>
                    <Link
                      href={`/dashboard/clarification-sessions/${encodeURIComponent(selectedProject.session_id)}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0b3e33] hover:underline"
                    >
                      Open project
                      <ArrowUpRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  </div>

                  <div className="mt-4 grid gap-3 sm:grid-cols-4">
                    {/* Step 1: Created */}
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-[#0b5d45] text-white">
                        <Check className="size-3 stroke-[2.5]" />
                      </span>
                      <div>
                        <p className="text-xs font-bold text-[#0d221b]">Created</p>
                        <p className="text-[11px] text-[#6b7f77]">
                          {shortDateFmt.format(new Date(selectedProject.created_at))}
                        </p>
                      </div>
                    </div>

                    {/* Step 2: AI Clarifying */}
                    <div className="flex items-start gap-2.5">
                      {selectedProject.status === 'complete' ? (
                        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-[#0b5d45] text-white">
                          <Check className="size-3 stroke-[2.5]" />
                        </span>
                      ) : (
                        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-[#0b5d45] bg-white">
                          <span className="size-2 rounded-full bg-[#0b5d45]" />
                        </span>
                      )}
                      <div>
                        <p className="text-xs font-bold text-[#0d221b]">AI Clarifying</p>
                        <p className="text-[11px] text-[#6b7f77]">
                          {selectedProject.progress.answered_questions} of {selectedProject.progress.total_questions} done
                        </p>
                      </div>
                    </div>

                    {/* Step 3: Review */}
                    <div className="flex items-start gap-2.5">
                      {selectedProject.status === 'complete' ? (
                        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-[#0b5d45] text-white">
                          <Check className="size-3 stroke-[2.5]" />
                        </span>
                      ) : (
                        <span className="mt-0.5 size-5 shrink-0 rounded-full border border-[#ccd8d2] bg-white" />
                      )}
                      <div>
                        <p className="text-xs font-bold text-[#2b423a]">Review</p>
                        <p className="text-[11px] text-[#6b7f77]">
                          {selectedProject.status === 'complete' ? 'Ready' : 'Pending'}
                        </p>
                      </div>
                    </div>

                    {/* Step 4: Brief Ready */}
                    <div className="flex items-start gap-2.5">
                      {selectedProject.has_brief ? (
                        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-[#0b5d45] text-white">
                          <Check className="size-3 stroke-[2.5]" />
                        </span>
                      ) : (
                        <span className="mt-0.5 size-5 shrink-0 rounded-full border border-[#ccd8d2] bg-white" />
                      )}
                      <div>
                        <p className="text-xs font-bold text-[#2b423a]">Brief Ready</p>
                        <p className="text-[11px] text-[#6b7f77]">
                          {selectedProject.has_brief ? 'Available' : '—'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {showLegacyAdoption && onAdopted && (
                  <LegacyOwnerAdoptionControl
                    sessionId={selectedProject.session_id}
                    activeClients={activeClients}
                    onAdopted={onAdopted}
                  />
                )}
              </div>
            </motion.section>
          )}
        </div>
      )}

      {/* Bottom Summary Strip (matching Image 2) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-1 text-xs text-[#647870]">
        <span>BriefReady · Evidence-backed scoping</span>
        <span>
          {total > 0
            ? `Showing ${offset + 1}–${Math.min(offset + pageSize, total)} of ${total} project${total === 1 ? '' : 's'}`
            : '0 projects'}
        </span>
        <Link href="/dashboard/new" className="inline-flex items-center gap-1 font-medium text-[#0b3e33] hover:underline">
          <span>Updated just now</span>
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  )
}
