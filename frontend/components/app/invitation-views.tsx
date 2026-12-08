'use client'

import { useEffect, useState, type FormEvent } from 'react'
import * as ReactRouterDom from 'react-router-dom'
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock3,
  Loader2,
  MailCheck,
  Search,
  Send,
  UserCheck,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { useAuth } from '@/components/auth/auth-provider'
import {
  acceptInvitation,
  ApiRequestError,
  cancelInvitation,
  createInvitation,
  createSessionInvitation,
  declineInvitation,
  getClientPublicProfile,
  getInvitationDetail,
  getMyProfile,
  listClarificationSessions,
  listFreelancers,
  listInvitations,
  listSessionInvitations,
  type AvailabilityStatus,
  type ClientProfile,
  type FreelancerOption,
  type InvitationStatus,
  type ProjectInvitation,
  type ProjectListItem,
} from '@/lib/clarification-api'
import { cn } from '@/lib/utils'

function invitationErrorMessage(cause: unknown, fallback: string): string {
  if (cause instanceof ApiRequestError) {
    if (cause.status === 401) return 'Your session expired. Sign in again to continue.'
    if (cause.status === 403) return cause.message || 'You do not have permission for this action.'
    if (cause.status === 404) return cause.message || 'This invitation or project could not be found.'
    return cause.message || fallback
  }
  return cause instanceof Error ? cause.message : fallback
}

const STATUS_META: Record<
  InvitationStatus,
  { label: string; className: string; Icon: typeof Clock3 }
> = {
  PENDING: {
    label: 'Pending',
    className: 'border-amber-200 bg-amber-50 text-amber-900',
    Icon: Clock3,
  },
  ACCEPTED: {
    label: 'Accepted',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    Icon: CheckCircle2,
  },
  DECLINED: {
    label: 'Declined',
    className: 'border-slate-200 bg-slate-100 text-slate-700',
    Icon: XCircle,
  },
  CANCELLED: {
    label: 'Cancelled',
    className: 'border-rose-200 bg-rose-50 text-rose-800',
    Icon: X,
  },
}

export function InvitationStatusBadge({ status }: { status: InvitationStatus }) {
  const meta = STATUS_META[status] ?? STATUS_META.PENDING
  const Icon = meta.Icon
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        meta.className,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {meta.label}
    </span>
  )
}

export function InviteFreelancerDialog({
  open,
  onClose,
  onCreated,
  sessionId,
  projectTitle,
  freelancerId,
  freelancerName,
}: {
  open: boolean
  onClose: () => void
  onCreated: (invitation: ProjectInvitation) => void
  sessionId?: string
  projectTitle?: string
  freelancerId?: string
  freelancerName?: string
}) {
  const [selectedSessionId, setSelectedSessionId] = useState(sessionId ?? '')
  const [selectedFreelancerId, setSelectedFreelancerId] = useState(freelancerId ?? '')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [projects, setProjects] = useState<ProjectListItem[]>([])
  const [freelancers, setFreelancers] = useState<FreelancerOption[]>([])
  const [loadingOptions, setLoadingOptions] = useState(false)
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setSelectedSessionId(sessionId ?? '')
    setSelectedFreelancerId(freelancerId ?? '')
    setMessage('')
    setError('')
    setSearchInput('')
    setSearch('')
  }, [open, sessionId, freelancerId])

  useEffect(() => {
    if (!open || freelancerId) return
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 200)
    return () => window.clearTimeout(timer)
  }, [open, freelancerId, searchInput])

  useEffect(() => {
    if (!open) return
    let active = true
    setLoadingOptions(true)
    Promise.all([
      sessionId ? Promise.resolve(null) : listClarificationSessions({ offset: 0, limit: 50 }),
      freelancerId ? Promise.resolve(null) : listFreelancers({ offset: 0, limit: 25, search }),
    ])
      .then(([projectRes, freelancerRes]) => {
        if (!active) return
        if (projectRes) {
          setProjects(projectRes.items)
          if (!sessionId && projectRes.items.length > 0) {
            setSelectedSessionId((prev) => prev || projectRes.items[0].session_id)
          }
        }
        if (freelancerRes) {
          setFreelancers(freelancerRes.items)
        }
      })
      .catch((cause) => {
        if (active) setError(invitationErrorMessage(cause, 'Could not load invitation options.'))
      })
      .finally(() => {
        if (active) setLoadingOptions(false)
      })
    return () => {
      active = false
    }
  }, [open, sessionId, freelancerId, search])

  if (!open) return null

  const targetSession = sessionId || selectedSessionId
  const targetFreelancer = freelancerId || selectedFreelancerId

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!targetSession) {
      setError('Select a project before sending an invitation.')
      return
    }
    if (!targetFreelancer) {
      setError('Select an active freelancer to invite.')
      return
    }
    if (!message.trim()) {
      setError('Include a short invitation message explaining the collaboration.')
      return
    }

    setSubmitting(true)
    setError('')
    try {
      const created = sessionId
        ? await createSessionInvitation(targetSession, {
            freelancer_id: targetFreelancer,
            message: message.trim(),
          })
        : await createInvitation({
            session_id: targetSession,
            freelancer_id: targetFreelancer,
            message: message.trim(),
          })
      onCreated(created)
      onClose()
    } catch (cause) {
      setError(invitationErrorMessage(cause, 'Invitation could not be sent.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-dialog-title"
    >
      <div className="glass-panel w-full max-w-lg rounded-2xl border bg-white/95 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
              Collaborator invitation
            </p>
            <h2 id="invite-dialog-title" className="mt-1 text-lg font-bold text-foreground">
              Invite Freelancer to Project
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invitation dialog"
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          {projectTitle ? (
            <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/50 px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-primary">Project:</span>{' '}
              <span className="text-foreground">{projectTitle}</span>
            </div>
          ) : (
            <div>
              <label htmlFor="invite-project-select" className="block text-xs font-semibold text-foreground">
                Select project
              </label>
              <select
                id="invite-project-select"
                value={selectedSessionId}
                disabled={loadingOptions || submitting}
                onChange={(e) => setSelectedSessionId(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-xl border bg-white px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {projects.length === 0 && <option value="">No projects available</option>}
                {projects.map((proj) => (
                  <option key={proj.session_id} value={proj.session_id}>
                    {proj.original_request.slice(0, 72)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {freelancerName ? (
            <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/50 px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-primary">Freelancer:</span>{' '}
              <span className="text-foreground">{freelancerName}</span>
            </div>
          ) : (
            <div className="space-y-2">
              <label htmlFor="invite-freelancer-search" className="block text-xs font-semibold text-foreground">
                Choose an active freelancer
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
                <input
                  id="invite-freelancer-search"
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Filter active freelancers by name…"
                  className="h-9 w-full rounded-lg border bg-white pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
              <div className="max-h-40 divide-y overflow-y-auto rounded-xl border bg-white">
                {loadingOptions ? (
                  <p className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
                    Loading active freelancers…
                  </p>
                ) : freelancers.length === 0 ? (
                  <p className="p-3 text-xs text-muted-foreground">
                    No active freelancers matched your search.
                  </p>
                ) : (
                  freelancers.map((item) => (
                    <label
                      key={item.id}
                      className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm hover:bg-emerald-50/40"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="invite-freelancer-choice"
                          value={item.id}
                          checked={selectedFreelancerId === item.id}
                          onChange={() => setSelectedFreelancerId(item.id)}
                          className="accent-emerald-700"
                        />
                        <span className="font-medium text-foreground">{item.full_name}</span>
                      </span>
                      <Link
                        href={`/dashboard/freelancers/${encodeURIComponent(item.id)}`}
                        className="text-xs font-semibold text-primary underline"
                      >
                        Profile
                      </Link>
                    </label>
                  ))
                )}
              </div>
            </div>
          )}

          <div>
            <label htmlFor="invite-message-input" className="block text-xs font-semibold text-foreground">
              Invitation message
            </label>
            <textarea
              id="invite-message-input"
              rows={4}
              maxLength={2000}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Share what you need help building, key deliverables, and expected cadence…"
              className="mt-1.5 w-full rounded-xl border bg-white px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <p className="mt-1 text-right text-[11px] text-muted-foreground">{message.length}/2000</p>
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-lg border bg-white px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !targetSession || !targetFreelancer}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-xs transition hover:bg-primary/90 disabled:opacity-50"
            >
              {submitting ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Send className="size-3.5" aria-hidden="true" />}
              {submitting ? 'Sending…' : 'Send invitation'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export function ProjectInvitationsPanel({
  sessionId,
  projectTitle,
}: {
  sessionId: string
  projectTitle?: string
}) {
  const [items, setItems] = useState<ProjectInvitation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [busyId, setBusyId] = useState('')

  async function loadInvitations() {
    setLoading(true)
    setError('')
    try {
      const res = await listSessionInvitations(sessionId, { offset: 0, limit: 50 })
      setItems(res.items)
    } catch (cause) {
      setError(invitationErrorMessage(cause, 'Project invitations could not be loaded.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadInvitations()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  async function handleCancel(invitationId: string) {
    setBusyId(invitationId)
    setError('')
    setSuccess('')
    try {
      const updated = await cancelInvitation(invitationId)
      setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
      setSuccess(`Cancelled pending invitation for ${updated.freelancer_name}.`)
    } catch (cause) {
      setError(invitationErrorMessage(cause, 'Invitation could not be cancelled.'))
    } finally {
      setBusyId('')
    }
  }

  return (
    <section className="glass-panel space-y-4 rounded-2xl border p-5" aria-label="Project invitations">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Collaboration invitations
          </p>
          <h2 className="mt-1 flex items-center gap-2 text-lg font-semibold">
            <MailCheck className="size-4 text-primary" aria-hidden="true" />
            Invite &amp; Track Freelancers
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Send project invitations with context before assignment. Freelancers are automatically assigned when they accept.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setSuccess('')
            setDialogOpen(true)
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-xs transition hover:bg-primary/90"
        >
          <UserPlus className="size-3.5" aria-hidden="true" />
          Invite Freelancer
        </button>
      </header>

      {error && (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => void loadInvitations()}
            className="mt-1 font-semibold underline"
          >
            Retry
          </button>
        </div>
      )}
      {success && (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-900">
          {success}
        </p>
      )}

      {loading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
          Loading project invitations…
        </p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-white/60 p-5 text-center text-sm text-muted-foreground">
          No invitations have been sent for this project yet.
        </div>
      ) : (
        <ul className="divide-y rounded-xl border bg-white/80">
          {items.map((inv) => (
            <li key={inv.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/dashboard/freelancers/${encodeURIComponent(inv.freelancer_id)}`}
                    className="text-sm font-semibold text-foreground hover:text-primary hover:underline"
                  >
                    {inv.freelancer_name}
                  </Link>
                  <InvitationStatusBadge status={inv.status} />
                  <span className="text-[11px] text-muted-foreground">
                    Sent {new Date(inv.created_at).toLocaleDateString()}
                  </span>
                </div>
                <p className="line-clamp-2 text-xs text-muted-foreground">{inv.message}</p>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href={`/dashboard/invitations/${encodeURIComponent(inv.id)}`}
                  className="rounded-md border bg-white px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  Details
                </Link>
                {inv.status === 'PENDING' && (
                  <button
                    type="button"
                    disabled={busyId === inv.id}
                    onClick={() => void handleCancel(inv.id)}
                    className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                  >
                    {busyId === inv.id ? 'Cancelling…' : 'Cancel'}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <InviteFreelancerDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onCreated={(created) => {
          setItems((prev) => [created, ...prev])
          setSuccess(`Invitation sent to ${created.freelancer_name}.`)
        }}
        sessionId={sessionId}
        projectTitle={projectTitle}
      />
    </section>
  )
}

export function InvitationDetailCard({
  invitation,
  viewerRole,
  clientProfile,
  availability,
  busyAction,
  error,
  success,
  onAccept,
  onDecline,
  onCancel,
}: {
  invitation: ProjectInvitation
  viewerRole: 'FREELANCER' | 'CLIENT' | 'ADMIN'
  clientProfile?: ClientProfile | null
  availability?: AvailabilityStatus | null
  busyAction?: 'accept' | 'decline' | 'cancel' | ''
  error?: string
  success?: string
  onAccept?: () => void
  onDecline?: () => void
  onCancel?: () => void
}) {
  const isFreelancer = viewerRole === 'FREELANCER'
  const isPending = invitation.status === 'PENDING'
  const inactiveBlocked = isFreelancer && availability === 'INACTIVE'

  return (
    <article className="glass-panel space-y-5 rounded-2xl border p-6" aria-label={`Invitation for ${invitation.project_title}`}>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border/70 pb-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <InvitationStatusBadge status={invitation.status} />
            <span className="text-xs text-muted-foreground">
              Invited {new Date(invitation.created_at).toLocaleString()}
            </span>
          </div>
          <h2 className="text-xl font-bold text-foreground">{invitation.project_title}</h2>
          <p className="text-xs text-muted-foreground">
            {isFreelancer
              ? `From ${invitation.client_name}`
              : `Sent to ${invitation.freelancer_name}`}
            {invitation.responded_at
              ? ` · Responded ${new Date(invitation.responded_at).toLocaleString()}`
              : invitation.cancelled_at
                ? ` · Cancelled ${new Date(invitation.cancelled_at).toLocaleString()}`
                : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isFreelancer ? (
            <Link
              href={`/dashboard/clients/${encodeURIComponent(invitation.client_id)}`}
              className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              View client profile
            </Link>
          ) : (
            <Link
              href={`/dashboard/freelancers/${encodeURIComponent(invitation.freelancer_id)}`}
              className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              View freelancer profile
            </Link>
          )}
          {(!isFreelancer || invitation.status === 'ACCEPTED') && (
            <Link
              href={`/dashboard/clarification-sessions/${encodeURIComponent(invitation.session_id)}`}
              className="rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Open project
            </Link>
          )}
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-xl border bg-white/75 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-primary">Invitation message</h3>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
            {invitation.message}
          </p>
        </section>

        <section className="rounded-xl border bg-white/75 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-primary">Project summary</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {invitation.project_summary || 'Project scope details are available once accepted.'}
          </p>
        </section>
      </div>

      {isFreelancer && clientProfile && (
        <section className="rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
              <Building2 className="size-3.5" aria-hidden="true" />
              About the client
            </div>
            <Link
              href={`/dashboard/clients/${encodeURIComponent(clientProfile.user_id)}`}
              className="text-xs font-semibold text-primary underline"
            >
              Full client profile
            </Link>
          </div>
          <p className="mt-1.5 text-sm font-semibold text-foreground">
            {clientProfile.full_name}
            {clientProfile.organization_name ? ` · ${clientProfile.organization_name}` : ''}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {clientProfile.headline || clientProfile.about || 'Verified client on BriefReady.'}
          </p>
        </section>
      )}

      {inactiveBlocked && isPending && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            Your availability is currently set to <strong>Inactive</strong>. Switch availability to{' '}
            <Link href="/dashboard/availability" className="font-semibold underline">
              Active
            </Link>{' '}
            before accepting this invitation, or decline it below.
          </span>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-sm font-medium text-emerald-900">
          {success}
        </p>
      )}

      {isPending && (
        <footer className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border/70 pt-4">
          {isFreelancer ? (
            <>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={onDecline}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {busyAction === 'decline' ? 'Declining…' : 'Decline'}
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction) || inactiveBlocked}
                onClick={onAccept}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-xs hover:bg-primary/90 disabled:opacity-50"
              >
                {busyAction === 'accept' ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <UserCheck className="size-4" aria-hidden="true" />
                )}
                {busyAction === 'accept' ? 'Accepting & joining…' : 'Accept & join project'}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={onCancel}
              className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
            >
              {busyAction === 'cancel' ? 'Cancelling…' : 'Cancel pending invitation'}
            </button>
          )}
        </footer>
      )}
    </article>
  )
}

export function InvitationsPage() {
  const { user } = useAuth()
  const routerMod = ReactRouterDom as unknown as Record<string, unknown>
  const routerDefault = routerMod['default'] as Record<string, unknown> | undefined
  const useRouterSearchParams = (
    ReactRouterDom.useSearchParams
    ?? routerDefault?.['useSearchParams']
  ) as typeof ReactRouterDom.useSearchParams
  const [searchParams] = useRouterSearchParams()
  const focusedId = searchParams.get('invitationId') ?? ''
  const role = user?.role ?? 'FREELANCER'
  const [statusFilter, setStatusFilter] = useState<'ALL' | InvitationStatus>(
    role === 'FREELANCER' ? 'PENDING' : 'ALL',
  )
  const [items, setItems] = useState<ProjectInvitation[]>([])
  const [selected, setSelected] = useState<ProjectInvitation | null>(null)
  const [clientProfile, setClientProfile] = useState<ClientProfile | null>(null)
  const [availability, setAvailability] = useState<AvailabilityStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')
  const [busyAction, setBusyAction] = useState<'accept' | 'decline' | 'cancel' | ''>('')

  async function loadPage() {
    setLoading(true)
    setError('')
    try {
      const [invRes, profileRes] = await Promise.all([
        listInvitations({
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          offset: 0,
          limit: 50,
        }),
        role === 'FREELANCER' ? getMyProfile().catch(() => null) : Promise.resolve(null),
      ])
      setItems(invRes.items)
      if (profileRes?.freelancer_profile) {
        setAvailability(profileRes.freelancer_profile.availability_status)
      }
      if (focusedId) {
        const match = invRes.items.find((item) => item.id === focusedId)
        if (match) {
          setSelected(match)
        } else {
          const fetched = await getInvitationDetail(focusedId).catch(() => null)
          if (fetched) setSelected(fetched)
        }
      } else if (invRes.items.length > 0) {
        setSelected((prev) => invRes.items.find((i) => i.id === prev?.id) ?? invRes.items[0])
      } else {
        setSelected(null)
      }
    } catch (cause) {
      setError(invitationErrorMessage(cause, 'Invitations could not be loaded.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadPage()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, statusFilter, focusedId])

  useEffect(() => {
    if (!selected || role !== 'FREELANCER') {
      setClientProfile(null)
      return
    }
    let active = true
    getClientPublicProfile(selected.client_id)
      .then((profile) => {
        if (active) setClientProfile(profile)
      })
      .catch(() => {
        if (active) setClientProfile(null)
      })
    return () => {
      active = false
    }
  }, [selected, role])

  async function runAction(kind: 'accept' | 'decline' | 'cancel', invitation: ProjectInvitation) {
    setBusyAction(kind)
    setActionError('')
    setActionSuccess('')
    try {
      const updated =
        kind === 'accept'
          ? await acceptInvitation(invitation.id)
          : kind === 'decline'
            ? await declineInvitation(invitation.id)
            : await cancelInvitation(invitation.id)
      setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
      setSelected(updated)
      setActionSuccess(
        kind === 'accept'
          ? `Invitation accepted. You are now assigned to "${updated.project_title}".`
          : kind === 'decline'
            ? `Invitation declined for "${updated.project_title}".`
            : `Cancelled invitation for ${updated.freelancer_name}.`,
      )
    } catch (cause) {
      setActionError(invitationErrorMessage(cause, 'Could not update invitation status.'))
    } finally {
      setBusyAction('')
    }
  }

  const filters: ('ALL' | InvitationStatus)[] = ['ALL', 'PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED']

  return (
    <div className="flex w-full flex-col gap-5">
      <header className="glass-panel flex flex-wrap items-end justify-between gap-4 rounded-2xl border p-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            {role === 'FREELANCER' ? 'Collaboration requests' : 'Outreach tracker'}
          </p>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-foreground">
            {role === 'FREELANCER' ? 'Project Invitations' : 'Sent Project Invitations'}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {role === 'FREELANCER'
              ? 'Review client project invitations, inspect scope and client profiles, and accept or decline collaboration requests.'
              : 'Monitor pending invitations, freelancer responses, and project onboarding status.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter invitations by status">
          {filters.map((filter) => (
            <button
              key={filter}
              type="button"
              onClick={() => {
                setActionError('')
                setActionSuccess('')
                setStatusFilter(filter)
              }}
              className={cn(
                'rounded-lg border px-3 py-1.5 text-xs font-semibold transition',
                statusFilter === filter
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'bg-white/80 text-foreground hover:bg-white',
              )}
            >
              {filter === 'ALL' ? 'All' : STATUS_META[filter].label}
            </button>
          ))}
        </div>
      </header>

      {error && (
        <div role="alert" className="glass-panel rounded-xl border border-destructive/30 p-4 text-sm text-destructive">
          <p>{error}</p>
          <button type="button" onClick={() => void loadPage()} className="mt-2 font-semibold underline">
            Try again
          </button>
        </div>
      )}

      {loading ? (
        <div role="status" className="glass-panel flex items-center justify-center gap-2 rounded-2xl border p-10 text-sm text-muted-foreground">
          <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
          Loading invitations…
        </div>
      ) : items.length === 0 ? (
        <div className="glass-panel rounded-2xl border border-dashed p-10 text-center">
          <MailCheck className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-foreground">No invitations found</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {role === 'FREELANCER'
              ? 'When a client invites you to collaborate on a project, it will appear here.'
              : 'Open any project workspace to invite an active freelancer.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(280px,360px)_1fr]">
          <ul className="space-y-2.5" aria-label="Invitations list">
            {items.map((inv) => {
              const active = selected?.id === inv.id
              return (
                <li key={inv.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setActionError('')
                      setActionSuccess('')
                      setSelected(inv)
                    }}
                    className={cn(
                      'glass-panel w-full rounded-xl border p-4 text-left transition',
                      active
                        ? 'border-primary ring-2 ring-primary/20'
                        : 'hover:border-primary/40',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <InvitationStatusBadge status={inv.status} />
                      <span className="text-[11px] text-muted-foreground">
                        {new Date(inv.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <h3 className="mt-2 line-clamp-1 text-sm font-semibold text-foreground">
                      {inv.project_title}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {role === 'FREELANCER' ? `From ${inv.client_name}` : `To ${inv.freelancer_name}`}
                    </p>
                  </button>
                </li>
              )
            })}
          </ul>

          <div>
            {selected && (
              <InvitationDetailCard
                invitation={selected}
                viewerRole={role}
                clientProfile={clientProfile}
                availability={availability}
                busyAction={busyAction}
                error={actionError}
                success={actionSuccess}
                onAccept={() => void runAction('accept', selected)}
                onDecline={() => void runAction('decline', selected)}
                onCancel={() => void runAction('cancel', selected)}
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function InvitationDetailRoutePage() {
  const { user } = useAuth()
  const routerMod = ReactRouterDom as unknown as Record<string, unknown>
  const routerDefault = routerMod['default'] as Record<string, unknown> | undefined
  const useRouterParams = (
    ReactRouterDom.useParams
    ?? routerDefault?.['useParams']
  ) as typeof ReactRouterDom.useParams
  const params = useRouterParams()
  const invitationId = params.invitationId ?? ''
  const role = user?.role ?? 'FREELANCER'
  const [invitation, setInvitation] = useState<ProjectInvitation | null>(null)
  const [clientProfile, setClientProfile] = useState<ClientProfile | null>(null)
  const [availability, setAvailability] = useState<AvailabilityStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')
  const [busyAction, setBusyAction] = useState<'accept' | 'decline' | 'cancel' | ''>('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    Promise.all([
      getInvitationDetail(invitationId),
      role === 'FREELANCER' ? getMyProfile().catch(() => null) : Promise.resolve(null),
    ])
      .then(async ([inv, profile]) => {
        if (!active) return
        setInvitation(inv)
        if (profile?.freelancer_profile) {
          setAvailability(profile.freelancer_profile.availability_status)
        }
        if (role === 'FREELANCER') {
          const cp = await getClientPublicProfile(inv.client_id).catch(() => null)
          if (active) setClientProfile(cp)
        }
      })
      .catch((cause) => {
        if (active) setError(invitationErrorMessage(cause, 'Invitation could not be loaded.'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [invitationId, role])

  async function runAction(kind: 'accept' | 'decline' | 'cancel') {
    if (!invitation) return
    setBusyAction(kind)
    setActionError('')
    setActionSuccess('')
    try {
      const updated =
        kind === 'accept'
          ? await acceptInvitation(invitation.id)
          : kind === 'decline'
            ? await declineInvitation(invitation.id)
            : await cancelInvitation(invitation.id)
      setInvitation(updated)
      setActionSuccess(
        kind === 'accept'
          ? `Invitation accepted. You are now assigned to "${updated.project_title}".`
          : kind === 'decline'
            ? 'Invitation declined.'
            : 'Pending invitation cancelled.',
      )
    } catch (cause) {
      setActionError(invitationErrorMessage(cause, 'Could not update invitation status.'))
    } finally {
      setBusyAction('')
    }
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <Link
        href="/dashboard/invitations"
        className="inline-flex w-fit items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        Back to invitations
      </Link>

      {loading ? (
        <div role="status" className="glass-panel flex items-center justify-center gap-2 rounded-2xl border p-10 text-sm text-muted-foreground">
          <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
          Loading invitation…
        </div>
      ) : error ? (
        <div role="alert" className="glass-panel rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          {error}
        </div>
      ) : invitation ? (
        <InvitationDetailCard
          invitation={invitation}
          viewerRole={role}
          clientProfile={clientProfile}
          availability={availability}
          busyAction={busyAction}
          error={actionError}
          success={actionSuccess}
          onAccept={() => void runAction('accept')}
          onDecline={() => void runAction('decline')}
          onCancel={() => void runAction('cancel')}
        />
      ) : null}
    </div>
  )
}
