'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  CircleDollarSign,
  Inbox,
  Loader2,
  MapPin,
  MessageSquareText,
  Search,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import {
  ApiRequestError,
  acceptProjectRequest,
  listFreelancerProjectRequests,
  notifyProjectRequestsUpdated,
  rejectProjectRequest,
  type ProjectRequestStatus,
  type ProjectRequestSummary,
} from '@/lib/clarification-api'
import { cn } from '@/lib/utils'

const STATUS_FILTERS: { id: 'ALL' | ProjectRequestStatus; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'PENDING', label: 'Pending' },
  { id: 'NEGOTIATING', label: 'Negotiating' },
  { id: 'READY_FOR_AGREEMENT', label: 'Ready for Agreement' },
  { id: 'REJECTED', label: 'Rejected' },
  { id: 'WITHDRAWN', label: 'Withdrawn' },
]

export function requestStatusBadge(status: ProjectRequestStatus): { label: string; className: string } {
  switch (status) {
    case 'DRAFT':
      return { label: 'Draft', className: 'border-slate-200 bg-slate-100 text-slate-700' }
    case 'PENDING':
      return { label: 'Pending Response', className: 'border-amber-200 bg-amber-50 text-amber-900' }
    case 'NEGOTIATING':
      return { label: 'Negotiating', className: 'border-sky-200 bg-sky-50 text-sky-900' }
    case 'COUNTER_LIMIT_REACHED':
      return { label: 'Negotiation Limit Reached', className: 'border-amber-200 bg-amber-50 text-amber-900' }
    case 'READY_FOR_AGREEMENT':
      return { label: 'Ready for Agreement', className: 'border-emerald-200 bg-emerald-50 text-emerald-900' }
    case 'ACCEPTED':
      return { label: 'Accepted', className: 'border-emerald-200 bg-emerald-50 text-emerald-900' }
    case 'REJECTED':
      return { label: 'Rejected', className: 'border-rose-200 bg-rose-50 text-rose-900' }
    case 'WITHDRAWN':
    case 'WITHDRAWN_BY_CLIENT':
      return { label: 'Withdrawn', className: 'border-slate-200 bg-slate-100 text-slate-700' }
    case 'FREELANCER_CHANGED':
      return { label: 'Freelancer Changed', className: 'border-slate-200 bg-slate-100 text-slate-700' }
    case 'EXPIRED':
      return { label: 'Expired', className: 'border-slate-200 bg-slate-100 text-slate-600' }
  }
}

function formatDate(iso?: string | null): string {
  if (!iso) return 'Not specified'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Not specified'
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function formatBudget(amount?: number | null, currency?: string | null): string {
  if (amount == null) return 'Not specified'
  return `${currency || 'INR'} ${amount.toLocaleString()}`
}

export function ProjectRequestsPage() {
  const [items, setItems] = useState<ProjectRequestSummary[]>([])
  const [pendingCount, setPendingCount] = useState(0)
  const [negotiatingCount, setNegotiatingCount] = useState(0)
  const [statusFilter, setStatusFilter] = useState<'ALL' | ProjectRequestStatus>('ALL')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')
  const [actionError, setActionError] = useState('')
  const [confirmAction, setConfirmAction] = useState<{
    type: 'accept' | 'reject'
    request: ProjectRequestSummary
  } | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [submittingId, setSubmittingId] = useState<string | null>(null)

  const loadRequests = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await listFreelancerProjectRequests()
      setItems(res.items)
      setPendingCount(res.pending_count)
      setNegotiatingCount(res.negotiating_count)
    } catch (cause) {
      setError(
        cause instanceof ApiRequestError
          ? cause.message
          : 'Unable to load incoming project requests right now.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadRequests()
  }, [loadRequests])

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false
      if (!q) return true
      const haystack = [
        item.project_title,
        item.short_description,
        item.project_category ?? '',
        item.client.full_name,
        item.client.organization_name ?? '',
        ...item.technologies,
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })
  }, [items, search, statusFilter])

  async function handleConfirmAction() {
    if (!confirmAction || submittingId) return
    const target = confirmAction.request
    setSubmittingId(target.request_id)
    setActionError('')
    setActionSuccess('')
    try {
      if (confirmAction.type === 'accept') {
        await acceptProjectRequest(target.request_id)
        setActionSuccess(
          `Accepted "${target.project_title}". The project is now available in Assigned Projects.`,
        )
      } else {
        await rejectProjectRequest(target.request_id, rejectReason)
        setActionSuccess(`Declined "${target.project_title}".`)
      }
      setConfirmAction(null)
      setRejectReason('')
      notifyProjectRequestsUpdated()
      await loadRequests()
    } catch (cause) {
      setActionError(
        cause instanceof ApiRequestError
          ? cause.message
          : 'Could not update the project request. Please try again.',
      )
    } finally {
      setSubmittingId(null)
    }
  }

  return (
    <div className="flex w-full flex-col gap-5 pb-6">
      <section className="glass-panel rounded-2xl border p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand">
              INCOMING OPPORTUNITIES
            </p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-foreground">
              Project Requests
            </h1>
            <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-muted-foreground">
              Review project opportunities sent to you by clients. Explore the scope, evaluate feasibility, discuss terms and decide whether to accept or negotiate.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-xl border border-brand/25 bg-brand/[0.06] px-3 py-2 text-xs font-semibold tabular-nums text-brand">
              {pendingCount} pending
            </span>
            <span className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold tabular-nums text-sky-900">
              {negotiatingCount} negotiating
            </span>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter project requests">
            {STATUS_FILTERS.map((filter) => {
              const active = statusFilter === filter.id
              return (
                <button
                  key={filter.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(filter.id)}
                  className={cn(
                    'min-h-10 rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:min-h-0',
                    active
                      ? 'border-brand bg-brand text-brand-foreground'
                      : 'border-border/80 bg-white/80 text-foreground hover:bg-secondary',
                  )}
                >
                  {filter.label}
                </button>
              )
            })}
          </div>

          <div className="relative w-full md:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, client, tech..."
              aria-label="Search project requests"
              className="h-11 w-full rounded-lg border border-border/80 bg-white/90 pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:h-9"
            />
          </div>
        </div>
      </section>

      {actionSuccess ? (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          {actionSuccess}
        </div>
      ) : null}

      {actionError ? (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-900">
          {actionError}
        </div>
      ) : null}

      {loading ? (
        <div role="status" className="glass-panel flex items-center justify-center gap-2 rounded-2xl border p-10 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-brand" aria-hidden="true" />
          Loading incoming project requests…
        </div>
      ) : error ? (
        <div role="alert" className="glass-panel rounded-2xl border p-8 text-center">
          <p className="text-sm font-medium text-foreground">{error}</p>
          <button
            type="button"
            onClick={() => void loadRequests()}
            className="mt-4 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-foreground transition hover:opacity-90"
          >
            Retry
          </button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="glass-panel rounded-2xl border p-10 text-center">
          <Inbox className="mx-auto size-8 text-muted-foreground/70" aria-hidden="true" />
          <h2 className="mt-3 text-sm font-semibold text-foreground">No matching project requests</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {items.length === 0
              ? 'When a client invites you to scope and deliver a project, it will appear here for review before assignment.'
              : 'Try clearing your search or switching status filters.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4">
          {filteredItems.map((req) => {
            const badge = requestStatusBadge(req.status)
            const feas = req.feasibility_summary
            const canRespond = req.status === 'PENDING'
            const canNegotiate = req.status === 'PENDING' || req.status === 'NEGOTIATING'
            return (
              <article
                key={req.request_id}
                className="glass-panel rounded-2xl border p-5 transition hover:border-brand/35"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn('rounded-full border px-2.5 py-0.5 text-[11px] font-semibold', badge.className)}>
                        {badge.label}
                      </span>
                      {req.project_category ? (
                        <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {req.project_category}
                        </span>
                      ) : null}
                      <span className="text-[11px] text-muted-foreground">
                        Requested {formatDate(req.requested_at)}
                      </span>
                      {req.unread_messages_count > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-semibold text-brand">
                          <MessageSquareText className="size-3" aria-hidden="true" />
                          {req.unread_messages_count} unread
                        </span>
                      ) : null}
                    </div>
                    <h2 className="mt-2 text-base font-bold text-foreground">
                      <Link
                        href={`/dashboard/project-requests/${encodeURIComponent(req.request_id)}`}
                        className="hover:text-brand focus-visible:outline-none focus-visible:underline"
                      >
                        {req.project_title}
                      </Link>
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {req.short_description}
                    </p>
                  </div>
                </div>

                {req.technologies.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {req.technologies.slice(0, 8).map((tech) => (
                      <span
                        key={tech}
                        className="rounded-md border border-border/70 bg-white/80 px-2 py-0.5 text-[11px] font-medium text-foreground"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                ) : null}

                <div className="mt-4 grid gap-3 border-t border-border/60 pt-4 md:grid-cols-2">
                  {/* Client Information */}
                  <div className="rounded-xl border border-border/60 bg-white/70 p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      Client Information
                    </p>
                    <div className="mt-2 flex items-start justify-between gap-2">
                      <div>
                        <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <UserRound className="size-3.5 text-brand" aria-hidden="true" />
                          {req.client.full_name}
                        </p>
                        {req.client.organization_name ? (
                          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <Building2 className="size-3" aria-hidden="true" />
                            {req.client.organization_name}
                          </p>
                        ) : null}
                        {req.project_location || req.client.location ? (
                          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <MapPin className="size-3" aria-hidden="true" />
                            {req.project_location || req.client.location}
                          </p>
                        ) : null}
                      </div>
                      <Link
                        href={`/dashboard/clients/${encodeURIComponent(req.client_id)}`}
                        className="rounded-lg border border-border/80 bg-white px-2.5 py-1 text-[11px] font-semibold text-foreground transition hover:border-brand/40 hover:text-brand"
                      >
                        Client profile
                      </Link>
                    </div>
                  </div>

                  {/* Project Feasibility */}
                  <div className="rounded-xl border border-border/60 bg-white/70 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                        Project Feasibility (AI Estimate)
                      </p>
                      {feas?.overall_verdict ? (
                        <span className="rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-semibold text-brand">
                          {feas.overall_verdict}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 text-foreground">
                        <CircleDollarSign className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
                        <span>
                          {feas?.budget_estimate ||
                            formatBudget(req.client_budget?.amount, req.client_budget?.currency)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-foreground">
                        <CalendarDays className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
                        <span>{feas?.estimated_duration || 'Duration not estimated'}</span>
                      </div>
                    </div>
                    {feas?.technical_feasibility ? (
                      <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <Sparkles className="size-3 shrink-0 text-brand" aria-hidden="true" />
                        Technical: {feas.technical_feasibility}
                      </p>
                    ) : null}
                    {feas?.risks?.length ? (
                      <p className="mt-1 flex items-start gap-1.5 text-[11px] text-amber-800">
                        <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                        <span>{feas.risks[0]}</span>
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                  <Link
                    href={`/dashboard/project-requests/${encodeURIComponent(req.request_id)}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-white px-3.5 py-2 text-xs font-semibold text-foreground transition hover:border-brand/40 hover:text-brand"
                  >
                    View Proposal
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>

                  <div className="flex flex-wrap items-center gap-2">
                    {canRespond ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ type: 'reject', request: req })}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-900 transition hover:bg-rose-100"
                        >
                          <X className="size-3.5" aria-hidden="true" />
                          Reject Proposal
                        </button>
                        <Link
                          href={`/dashboard/project-requests/${encodeURIComponent(req.request_id)}#negotiate`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900 transition hover:bg-sky-100"
                        >
                          Negotiate
                        </Link>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ type: 'accept', request: req })}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-brand-foreground transition hover:opacity-90"
                        >
                          <Check className="size-3.5" aria-hidden="true" />
                          Accept Proposal
                        </button>
                      </>
                    ) : canNegotiate ? (
                      <Link
                        href={`/dashboard/project-requests/${encodeURIComponent(req.request_id)}#negotiate`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-brand-foreground transition hover:opacity-90"
                      >
                        Continue Negotiation
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    ) : req.status === 'ACCEPTED' ? (
                      <Link
                        href={`/dashboard/clarification-sessions/${encodeURIComponent(req.session_id)}`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-brand-foreground transition hover:opacity-90"
                      >
                        Open Assigned Project
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    ) : null}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {confirmAction ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-request-dialog-title"
          className="fixed inset-0 z-50 grid place-items-center overflow-y-auto overscroll-contain bg-foreground/40 p-3"
        >
          <div className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-2xl border bg-white p-4 shadow-xl sm:p-6">
            <h2 id="confirm-request-dialog-title" className="text-base font-bold text-foreground">
              {confirmAction.type === 'accept' ? 'Accept Project Request?' : 'Reject Project Request?'}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {confirmAction.type === 'accept'
                ? `Accepting "${confirmAction.request.project_title}" grants you Assigned Projects access. Cost proposals, Project Services Agreement acceptance, and implementation planning still remain separate steps before delivery starts.`
                : `Declining "${confirmAction.request.project_title}" closes this invitation and notifies ${confirmAction.request.client.full_name}.`}
            </p>
            {confirmAction.type === 'reject' ? (
              <div className="mt-3">
                <label htmlFor="reject-reason-input" className="text-xs font-medium text-foreground">
                  Optional reason for the client
                </label>
                <textarea
                  id="reject-reason-input"
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Share why this project isn't a fit right now..."
                  className="mt-1.5 w-full rounded-lg border border-border p-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                />
              </div>
            ) : null}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(submittingId)}
                onClick={() => {
                  setConfirmAction(null)
                  setRejectReason('')
                }}
                className="rounded-lg border border-border px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(submittingId)}
                onClick={() => void handleConfirmAction()}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white transition',
                  confirmAction.type === 'accept'
                    ? 'bg-brand hover:opacity-90'
                    : 'bg-rose-600 hover:bg-rose-700',
                )}
              >
                {submittingId ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
                {confirmAction.type === 'accept' ? 'Confirm Acceptance' : 'Confirm Rejection'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
