'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from '@/components/navigation/link'
import { MilestoneProposalPanel } from '@/components/app/milestone-proposal-panel'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  CircleDollarSign,
  FileSearch,
  Loader2,
  MapPin,
  MessageSquareText,
  Plus,
  Send,
  Sparkles,
  Trash2,
  UserRound,
  X,
} from 'lucide-react'
import { useAuth } from '@/components/auth/auth-provider'
import { requestStatusBadge } from '@/components/app/project-requests-page'
import { RequestMeetingsPanel } from '@/components/app/request-meetings-panel'
import {
  ApiRequestError,
  acceptProjectRequest,
  decideProjectRequestOffer,
  getFreelancerProjectRequest,
  listProjectRequestMessages,
  markProjectRequestMessagesRead,
  notifyProjectRequestsUpdated,
  rejectProjectRequest,
  sendProjectRequestMessage,
  submitProjectRequestOffer,
  type ProjectRequestDetail as ProjectRequestDetailType,
  type ProjectRequestMessage,
  type ProjectRequestScopeSnapshot,
  type RequestMilestoneSuggestion,
} from '@/lib/clarification-api'
import { cn, parseServerDate } from '@/lib/utils'

const scopeGroups = [
  { field: 'confirmed_requirements', label: 'Confirmed', style: 'border-success/70 bg-success-soft/40 text-success' },
  { field: 'unclear_requirements', label: 'Unclear', style: 'border-warning/70 bg-warning-soft/40 text-warning-foreground' },
  { field: 'missing_requirements', label: 'Missing', style: 'border-destructive/70 bg-destructive-soft/40 text-destructive' },
] as const

function ProjectScopeRequirements({ scope }: { scope: ProjectRequestScopeSnapshot }) {
  return (
    <div className="mt-4 grid gap-4 md:grid-cols-3">
      {scopeGroups.map(({ field, label, style }) => {
        const items = scope[field].flatMap((item, index) => {
          const text = [item.requirement, item.text, item.title].find(
            (value): value is string => typeof value === 'string' && value.trim().length > 0,
          )
          return text ? [{ key: String(item.id ?? index), text: text.trim() }] : []
        })

        return (
          <div key={field} className={cn('min-w-0 rounded-xl border p-4', style)}>
            <h3 className="text-xs font-semibold">{label} ({items.length})</h3>
            {items.length ? (
              <ul className="mt-2 list-disc space-y-1.5 break-words pl-4 text-xs text-foreground">
                {items.map(({ key, text }) => <li key={key}>{text}</li>)}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">None listed</p>
            )}
          </div>
        )
      })}
    </div>
  )
}

function formatDate(iso?: string | null): string {
  if (!iso) return 'Not specified'
  const date = parseServerDate(iso)
  if (Number.isNaN(date.getTime())) return 'Not specified'
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function ProjectRequestDetailPage({ requestId }: { requestId: string }) {
  const { user } = useAuth()
  const [detail, setDetail] = useState<ProjectRequestDetailType | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showFullFeasibility, setShowFullFeasibility] = useState(false)

  // Chat state
  const [messages, setMessages] = useState<ProjectRequestMessage[]>([])
  const [chatLoading, setChatLoading] = useState(true)
  const [chatError, setChatError] = useState('')
  const [chatDraft, setChatDraft] = useState('')
  const [sendingMsg, setSendingMsg] = useState(false)

  // Negotiation state
  const [showNegotiateForm, setShowNegotiateForm] = useState(false)
  const [proposedBudget, setProposedBudget] = useState('')
  const [currency, setCurrency] = useState('INR')
  const [proposedDuration, setProposedDuration] = useState('')
  const [durationUnit, setDurationUnit] = useState<'days' | 'weeks' | 'months'>('days')
  const [completionDate, setCompletionDate] = useState('')
  const [scopeAdjustments, setScopeAdjustments] = useState('')
  const [assumptions, setAssumptions] = useState('')
  const [exclusions, setExclusions] = useState('')
  const [offerMessage, setOfferMessage] = useState('')
  const [milestones, setMilestones] = useState<RequestMilestoneSuggestion[]>([])
  const [submittingOffer, setSubmittingOffer] = useState(false)
  const [offerError, setOfferError] = useState('')
  const [offerSuccess, setOfferSuccess] = useState('')
  const [decidingOfferId, setDecidingOfferId] = useState<string | null>(null)

  // Accept/Reject confirmation
  const [confirmMode, setConfirmMode] = useState<'accept' | 'reject' | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [decisionBusy, setDecisionBusy] = useState(false)
  const [decisionError, setDecisionError] = useState('')

  const loadDetail = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await getFreelancerProjectRequest(requestId)
      setDetail(data)
      if (data.client_budget?.currency) setCurrency(data.client_budget.currency)
    } catch (cause) {
      setError(
        cause instanceof ApiRequestError
          ? cause.message
          : 'Unable to load this project request.',
      )
    } finally {
      setLoading(false)
    }
  }, [requestId])

  const loadMessages = useCallback(async (markRead = false) => {
    setChatError('')
    try {
      const res = await listProjectRequestMessages(requestId)
      setMessages(res.items)
      if (markRead && res.unread_count > 0) {
        await markProjectRequestMessagesRead(requestId)
        notifyProjectRequestsUpdated()
      }
    } catch (cause) {
      setChatError(cause instanceof ApiRequestError ? cause.message : 'Unable to load request messages.')
    } finally {
      setChatLoading(false)
    }
  }, [requestId])

  useEffect(() => {
    void loadDetail()
    void loadMessages(true)
  }, [loadDetail, loadMessages])

  useEffect(() => {
    const timer = window.setInterval(() => {
      void loadMessages(false)
    }, 8000)
    return () => window.clearInterval(timer)
  }, [loadMessages])

  async function handleSendMessage(e: FormEvent) {
    e.preventDefault()
    const trimmed = chatDraft.trim()
    if (!trimmed || sendingMsg) return
    setSendingMsg(true)
    setChatError('')
    try {
      const created = await sendProjectRequestMessage(requestId, trimmed)
      setMessages((prev) => [...prev, created])
      setChatDraft('')
    } catch (cause) {
      setChatError(cause instanceof ApiRequestError ? cause.message : 'Message could not be sent.')
    } finally {
      setSendingMsg(false)
    }
  }

  async function handleSubmitOffer(e: FormEvent) {
    e.preventDefault()
    if (submittingOffer) return
    const budgetNum = Number(proposedBudget)
    const durNum = Number(proposedDuration)
    if (!Number.isFinite(budgetNum) || budgetNum <= 0) {
      setOfferError('Enter a valid proposed budget greater than 0.')
      return
    }
    if (!Number.isFinite(durNum) || durNum < 1) {
      setOfferError('Enter a valid proposed duration of at least 1.')
      return
    }
    if (!offerMessage.trim()) {
      setOfferError('Add a message explaining your counter-offer to the client.')
      return
    }
    setSubmittingOffer(true)
    setOfferError('')
    setOfferSuccess('')
    try {
      await submitProjectRequestOffer(requestId, {
        proposed_budget: budgetNum,
        currency: currency.trim().toUpperCase() || 'INR',
        proposed_duration: Math.round(durNum),
        proposed_duration_unit: durationUnit,
        proposed_completion_date: completionDate.trim() || null,
        milestones: milestones.filter((m) => m.title.trim().length >= 2),
        scope_adjustments: scopeAdjustments.trim() || null,
        assumptions: assumptions.trim() || null,
        exclusions: exclusions.trim() || null,
        message: offerMessage.trim(),
      })
      setOfferSuccess('Counter-offer submitted. The client has been notified.')
      setShowNegotiateForm(false)
      setOfferMessage('')
      notifyProjectRequestsUpdated()
      await loadDetail()
    } catch (cause) {
      setOfferError(cause instanceof ApiRequestError ? cause.message : 'Counter-offer could not be submitted.')
    } finally {
      setSubmittingOffer(false)
    }
  }

  async function handleDecideOffer(offerId: string, decision: 'ACCEPTED' | 'REJECTED') {
    if (decidingOfferId) return
    setDecidingOfferId(offerId)
    setOfferError('')
    setOfferSuccess('')
    try {
      await decideProjectRequestOffer(requestId, offerId, decision)
      setOfferSuccess(`Offer ${decision.toLowerCase()}.`)
      notifyProjectRequestsUpdated()
      await loadDetail()
    } catch (cause) {
      setOfferError(cause instanceof ApiRequestError ? cause.message : 'Unable to update offer decision.')
    } finally {
      setDecidingOfferId(null)
    }
  }

  async function handleConfirmRequestDecision() {
    if (!confirmMode || decisionBusy) return
    setDecisionBusy(true)
    setDecisionError('')
    try {
      if (confirmMode === 'accept') {
        await acceptProjectRequest(requestId)
      } else {
        await rejectProjectRequest(requestId, rejectReason)
      }
      setConfirmMode(null)
      setRejectReason('')
      notifyProjectRequestsUpdated()
      await loadDetail()
    } catch (cause) {
      setDecisionError(cause instanceof ApiRequestError ? cause.message : 'Action failed. Please try again.')
    } finally {
      setDecisionBusy(false)
    }
  }

  if (loading) {
    return (
      <div role="status" className="glass-panel flex items-center justify-center gap-2 rounded-2xl border p-12 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin text-brand" aria-hidden="true" />
        Loading project request details…
      </div>
    )
  }

  if (error || !detail) {
    return (
      <div role="alert" className="glass-panel rounded-2xl border p-8 text-center">
        <p className="text-sm font-medium text-foreground">{error || 'Project request not found.'}</p>
        <Link
          href="/dashboard/project-requests"
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-foreground"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to Project Requests
        </Link>
      </div>
    )
  }

  const badge = requestStatusBadge(detail.status)
  const counterOfferCount = detail.counter_offer_count ?? 0
  const maxCounterOffers = detail.max_counter_offers ?? 2
  const negotiationLimitReached = Boolean(
    detail.negotiation_limit_reached ||
      detail.status === 'COUNTER_LIMIT_REACHED' ||
      counterOfferCount >= maxCounterOffers,
  )
  const canRespond =
    detail.status === 'PENDING' ||
    detail.status === 'NEGOTIATING' ||
    detail.status === 'COUNTER_LIMIT_REACHED'
  const canCounterOffer = canRespond && !negotiationLimitReached
  const feas = detail.feasibility_summary
  const latestOffer = detail.latest_offer

  return (
    <div className="flex w-full flex-col gap-5 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/dashboard/project-requests"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-card/85 px-3 py-1.5 text-xs font-semibold text-foreground transition hover:bg-secondary"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to Project Requests
        </Link>
        {detail.can_freelancer_access_full_brief ? (
          <Link
            href={`/dashboard/clarification-sessions/${encodeURIComponent(detail.session_id)}`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-1.5 text-xs font-semibold text-brand-foreground transition hover:opacity-90"
          >
            Open Assigned Project Workspace
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        ) : null}
      </div>

      {/* A. Request Overview */}
      <section className="glass-panel rounded-2xl border p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('rounded-full border px-2.5 py-0.5 text-[11px] font-semibold', badge.className)}>
                {badge.label}
              </span>
              {detail.project_category ? (
                <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                  {detail.project_category}
                </span>
              ) : null}
              <span className="text-[11px] text-muted-foreground">
                Requested {formatDate(detail.requested_at)}
              </span>
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">
              {detail.project_title}
            </h1>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
              {detail.project_description}
            </p>
          </div>

          {canRespond ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setConfirmMode('reject')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-destructive bg-destructive-soft px-3.5 py-2 text-xs font-semibold text-destructive transition hover:bg-destructive-soft"
              >
                <X className="size-3.5" aria-hidden="true" />
                Reject Request
              </button>
              <button
                type="button"
                onClick={() => setShowNegotiateForm((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-info bg-info-soft px-3.5 py-2 text-xs font-semibold text-info transition hover:bg-info-soft"
              >
                Negotiate Proposal
              </button>
              <button
                type="button"
                onClick={() => setConfirmMode('accept')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-foreground transition hover:opacity-90"
              >
                <Check className="size-3.5" aria-hidden="true" />
                Accept Request
              </button>
            </div>
          ) : null}
        </div>
        {decisionError ? (
          <p role="alert" className="mt-3 text-xs font-medium text-destructive">{decisionError}</p>
        ) : null}
        {detail.status === 'READY_FOR_AGREEMENT' ? (
          <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success bg-success-soft/90 p-3.5 text-xs text-success">
            <div>
              <p className="font-bold">Commercial Terms Agreed (READY_FOR_AGREEMENT)</p>
              <p className="mt-0.5">
                Both parties agreed on the commercial proposal. Official legal agreement signing in Phase 3 will lock the project and unlock Assigned Projects access.
              </p>
            </div>
            <Link
              href={`/dashboard/project-requests/${encodeURIComponent(detail.request_id)}/agreement`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-brand-foreground"
            >
              Generate / Open Project Agreement
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        ) : null}
      </section>

      {/* D & E. Budget & Timeline Information + F. Client Profile */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* D. Budget Information */}
        <section className="glass-panel rounded-2xl border p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <CircleDollarSign className="size-4 text-brand" aria-hidden="true" />
            Budget Information
          </h2>
          <dl className="mt-3 space-y-2.5 text-xs">
            <div className="rounded-xl border border-border/60 bg-card/75 p-3">
              <dt className="text-[11px] font-medium text-muted-foreground">Client&apos;s stated budget</dt>
              <dd className="mt-0.5 font-semibold text-foreground">
                {detail.client_budget
                  ? `${detail.client_budget.currency} ${detail.client_budget.amount.toLocaleString()}`
                  : 'Not specified'}
              </dd>
            </div>
            <div className="rounded-xl border border-border/60 bg-card/75 p-3">
              <dt className="text-[11px] font-medium text-muted-foreground">AI feasibility estimate (non-binding)</dt>
              <dd className="mt-0.5 font-semibold text-foreground">
                {feas?.budget_estimate || 'Not specified'}
              </dd>
            </div>
            <div className="rounded-xl border border-border/60 bg-card/75 p-3">
              <dt className="text-[11px] font-medium text-muted-foreground">Latest negotiated proposal</dt>
              <dd className="mt-0.5 font-semibold text-foreground">
                {latestOffer
                  ? `${latestOffer.currency} ${latestOffer.proposed_budget.toLocaleString()} (v${latestOffer.version} · ${latestOffer.decision_status})`
                  : 'Not specified'}
              </dd>
            </div>
          </dl>
        </section>

        {/* E. Timeline Information */}
        <section className="glass-panel rounded-2xl border p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <CalendarDays className="size-4 text-brand" aria-hidden="true" />
            Timeline Information
          </h2>
          <dl className="mt-3 space-y-2.5 text-xs">
            <div className="rounded-xl border border-border/60 bg-card/75 p-3">
              <dt className="text-[11px] font-medium text-muted-foreground">Client&apos;s requested deadline</dt>
              <dd className="mt-0.5 font-semibold text-foreground">
                {detail.client_target_timeline?.target_date
                  ? detail.client_target_timeline.target_date
                  : detail.client_target_timeline?.duration
                    ? `${detail.client_target_timeline.duration} ${detail.client_target_timeline.unit}`
                    : 'Not specified'}
              </dd>
            </div>
            <div className="rounded-xl border border-border/60 bg-card/75 p-3">
              <dt className="text-[11px] font-medium text-muted-foreground">Feasibility-estimated duration (AI estimate)</dt>
              <dd className="mt-0.5 font-semibold text-foreground">
                {feas?.estimated_duration || 'Not specified'}
                {feas?.estimated_hours ? ` · ${feas.estimated_hours}` : ''}
              </dd>
            </div>
            {feas?.timeline_milestones?.length ? (
              <div className="rounded-xl border border-border/60 bg-card/75 p-3">
                <dt className="text-[11px] font-medium text-muted-foreground">Suggested milestones</dt>
                <dd className="mt-1 space-y-1 text-[11px] text-foreground">
                  {feas.timeline_milestones.slice(0, 3).map((m) => (
                    <p key={m}>• {m}</p>
                  ))}
                </dd>
              </div>
            ) : null}
          </dl>
        </section>

        {/* F. Client Profile */}
        <section className="glass-panel rounded-2xl border p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <UserRound className="size-4 text-brand" aria-hidden="true" />
            Client Profile
          </h2>
          <div className="mt-3 rounded-xl border border-border/60 bg-card/75 p-4 text-xs">
            <p className="text-sm font-bold text-foreground">{detail.client.full_name}</p>
            {detail.client.organization_name ? (
              <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
                <Building2 className="size-3.5 text-brand" aria-hidden="true" />
                {detail.client.organization_name}
              </p>
            ) : null}
            {detail.client.headline ? (
              <p className="mt-1 text-muted-foreground">{detail.client.headline}</p>
            ) : null}
            {detail.project_location || detail.client.location ? (
              <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
                <MapPin className="size-3.5 text-brand" aria-hidden="true" />
                {detail.project_location || detail.client.location}
              </p>
            ) : null}
            <Link
              href={`/dashboard/clients/${encodeURIComponent(detail.client_id)}`}
              className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
            >
              View public client profile
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </section>
      </div>

      {/* B. Project Scope */}
      <section className="glass-panel rounded-2xl border p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <FileSearch className="size-4 text-brand" aria-hidden="true" />
            Project Scope
          </h2>
          {detail.can_freelancer_access_full_brief ? (
            <Link
              href={`/dashboard/clarification-sessions/${encodeURIComponent(detail.session_id)}`}
              className="text-xs font-semibold text-brand hover:underline"
            >
              Open complete project brief →
            </Link>
          ) : (
            <span className="text-[11px] text-muted-foreground">
              Full workspace access unlocks after accepting this request
            </span>
          )}
        </div>

        <ProjectScopeRequirements scope={detail.scope} />

        <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-4 text-xs">
          <div>
            <p className="font-semibold text-foreground">Deliverables</p>
            <ul className="mt-1.5 space-y-1 text-muted-foreground">
              {detail.scope.deliverables.length ? detail.scope.deliverables.map((d) => <li key={d}>• {d}</li>) : <li>Not specified</li>}
            </ul>
          </div>
          <div>
            <p className="font-semibold text-foreground">Acceptance Criteria</p>
            <ul className="mt-1.5 space-y-1 text-muted-foreground">
              {detail.scope.acceptance_criteria.length ? detail.scope.acceptance_criteria.map((c) => <li key={c}>• {c}</li>) : <li>Not specified</li>}
            </ul>
          </div>
          <div>
            <p className="font-semibold text-foreground">Scope Exclusions</p>
            <ul className="mt-1.5 space-y-1 text-muted-foreground">
              {detail.scope.scope_exclusions.length ? detail.scope.scope_exclusions.map((e) => <li key={e}>• {e}</li>) : <li>None specified</li>}
            </ul>
          </div>
          <div>
            <p className="font-semibold text-foreground">Dependencies</p>
            <ul className="mt-1.5 space-y-1 text-muted-foreground">
              {detail.scope.dependencies.length ? detail.scope.dependencies.map((d) => <li key={d}>• {d}</li>) : <li>None specified</li>}
            </ul>
          </div>
        </div>
      </section>

      {/* C. Feasibility Report (Read-Only) */}
      <section className="glass-panel rounded-2xl border p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <Sparkles className="size-4 text-brand" aria-hidden="true" />
              Feasibility Report (Read-only)
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              AI-generated feasibility estimates are informational only, not binding commitments.
            </p>
          </div>
          {feas?.full_report ? (
            <button
              type="button"
              onClick={() => setShowFullFeasibility((prev) => !prev)}
              className="rounded-lg border border-border/80 bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-secondary"
            >
              {showFullFeasibility ? 'Hide full report data' : 'View full feasibility report'}
            </button>
          ) : null}
        </div>

        {!detail.feasibility_is_current ? (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-warning bg-warning-soft p-3 text-xs text-warning-foreground">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              The client updated the project scope after this feasibility report was captured. Ask the client to refresh feasibility before locking commercial offers.
            </span>
          </div>
        ) : null}

        {feas ? (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-border/60 bg-card/75 p-4 text-xs">
              <p className="font-semibold text-foreground">Risks</p>
              <ul className="mt-1.5 space-y-1 text-muted-foreground">
                {feas.risks.length ? feas.risks.map((r) => <li key={r}>• {r}</li>) : <li>No major risks flagged.</li>}
              </ul>
            </div>
            <div className="rounded-xl border border-border/60 bg-card/75 p-4 text-xs">
              <p className="font-semibold text-foreground">AI Recommendations</p>
              <ul className="mt-1.5 space-y-1 text-muted-foreground">
                {feas.recommendations.length ? feas.recommendations.map((r) => <li key={r}>• {r}</li>) : <li>None listed.</li>}
              </ul>
            </div>
          </div>
        ) : null}

        {showFullFeasibility && feas?.full_report ? (
          <pre className="mt-4 max-h-80 overflow-auto rounded-xl border bg-navy p-4 text-[11px] text-muted-foreground">
            {JSON.stringify(feas.full_report, null, 2)}
          </pre>
        ) : null}
      </section>

      {/* G2. Mutual Milestone Structure Negotiation */}
      <MilestoneProposalPanel
        requestId={detail.request_id}
        defaultTotal={detail.latest_offer?.proposed_budget ?? detail.client_budget?.amount ?? null}
        defaultCurrency={detail.latest_offer?.currency ?? detail.client_budget?.currency ?? 'INR'}
        onUpdated={() => void loadDetail()}
      />

      {/* H. Negotiation & Offer History */}
      <section id="negotiate" className="glass-panel rounded-2xl border p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-foreground">Negotiation &amp; Counter-Offers</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Propose revised budget, timeline, milestones, or scope assumptions. Counter-offers used: {counterOfferCount} of {maxCounterOffers}.
            </p>
          </div>
          {canCounterOffer ? (
            <button
              type="button"
              onClick={() => setShowNegotiateForm((prev) => !prev)}
              className="rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-brand-foreground transition hover:opacity-90"
            >
              {showNegotiateForm ? 'Close Counter-Offer Form' : 'Negotiate Proposal'}
            </button>
          ) : negotiationLimitReached ? (
            <span className="inline-flex items-center rounded-full bg-warning-soft px-3 py-1 text-xs font-semibold text-warning-foreground">
              Counter-offer limit ({counterOfferCount}/{maxCounterOffers}) reached
            </span>
          ) : null}
        </div>

        {offerError ? <p role="alert" className="mt-3 text-xs font-medium text-destructive">{offerError}</p> : null}
        {offerSuccess ? <p role="status" className="mt-3 text-xs font-medium text-success">{offerSuccess}</p> : null}

        {showNegotiateForm && canCounterOffer ? (
          <form onSubmit={handleSubmitOffer} className="mt-4 space-y-4 rounded-xl border border-border bg-card/85 p-4">
            <div className="grid gap-3 md:grid-cols-4">
              <div>
                <label className="text-[11px] font-semibold text-foreground">Proposed Budget</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={proposedBudget}
                  onChange={(e) => setProposedBudget(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border px-3 text-xs"
                  placeholder="60000"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-foreground">Currency</label>
                <input
                  type="text"
                  maxLength={8}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border px-3 text-xs uppercase"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-foreground">Duration</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={proposedDuration}
                  onChange={(e) => setProposedDuration(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border px-3 text-xs"
                  placeholder="30"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-foreground">Unit</label>
                <select
                  value={durationUnit}
                  onChange={(e) => setDurationUnit(e.target.value as 'days' | 'weeks' | 'months')}
                  className="mt-1 h-9 w-full rounded-lg border bg-card px-2.5 text-xs"
                >
                  <option value="days">days</option>
                  <option value="weeks">weeks</option>
                  <option value="months">months</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="text-[11px] font-semibold text-foreground">Proposed Completion Date (optional)</label>
                <input
                  type="date"
                  value={completionDate}
                  onChange={(e) => setCompletionDate(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border px-3 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-foreground">Scope Adjustments (optional)</label>
                <input
                  type="text"
                  value={scopeAdjustments}
                  onChange={(e) => setScopeAdjustments(e.target.value)}
                  placeholder="e.g., Includes payment gateway & staging setup"
                  className="mt-1 h-9 w-full rounded-lg border px-3 text-xs"
                />
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="text-[11px] font-semibold text-foreground">Assumptions (optional)</label>
                <textarea
                  rows={2}
                  value={assumptions}
                  onChange={(e) => setAssumptions(e.target.value)}
                  placeholder="Client provides brand assets and API keys before sprint 1"
                  className="mt-1 w-full rounded-lg border p-2.5 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-foreground">Exclusions (optional)</label>
                <textarea
                  rows={2}
                  value={exclusions}
                  onChange={(e) => setExclusions(e.target.value)}
                  placeholder="Cloud hosting fees and paid third-party subscriptions"
                  className="mt-1 w-full rounded-lg border p-2.5 text-xs"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-semibold text-foreground">Milestone Suggestions</label>
                <button
                  type="button"
                  onClick={() => setMilestones((prev) => [...prev, { title: '', duration_days: 10, amount: undefined }])}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand hover:underline"
                >
                  <Plus className="size-3" aria-hidden="true" />
                  Add milestone
                </button>
              </div>
              {milestones.map((m, idx) => (
                <div key={idx} className="mt-2 grid gap-2 md:grid-cols-[2fr_1fr_1fr_auto]">
                  <input
                    type="text"
                    value={m.title}
                    onChange={(e) =>
                      setMilestones((prev) => prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item)))
                    }
                    placeholder="Milestone title"
                    className="h-8 rounded-lg border px-2.5 text-xs"
                  />
                  <input
                    type="number"
                    min={1}
                    value={m.duration_days ?? ''}
                    onChange={(e) =>
                      setMilestones((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, duration_days: Number(e.target.value) || undefined } : item)),
                      )
                    }
                    placeholder="Days"
                    className="h-8 rounded-lg border px-2.5 text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    value={m.amount ?? ''}
                    onChange={(e) =>
                      setMilestones((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, amount: Number(e.target.value) || undefined } : item)),
                      )
                    }
                    placeholder="Amount"
                    className="h-8 rounded-lg border px-2.5 text-xs"
                  />
                  <button
                    type="button"
                    aria-label="Remove milestone"
                    onClick={() => setMilestones((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded-lg border px-2 text-destructive hover:bg-destructive-soft"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>

            <div>
              <label className="text-[11px] font-semibold text-foreground">Message to Client</label>
              <textarea
                rows={3}
                required
                value={offerMessage}
                onChange={(e) => setOfferMessage(e.target.value)}
                placeholder="Explain why your proposed pricing or timeline fits the scope..."
                className="mt-1 w-full rounded-lg border p-2.5 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNegotiateForm(false)}
                className="rounded-lg border px-3.5 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingOffer}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-foreground"
              >
                {submittingOffer ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
                Submit Counter-Offer
              </button>
            </div>
          </form>
        ) : null}

        <div className="mt-4 space-y-3">
          {detail.offers.length === 0 ? (
            <p className="text-xs text-muted-foreground">No counter-offers submitted yet.</p>
          ) : (
            detail.offers.map((offer) => {
              const isIncoming = offer.sender_id !== user?.id
              const canDecideOffer = canRespond && isIncoming && offer.decision_status === 'PENDING'
              return (
                <div key={offer.offer_id} className="rounded-xl border border-border/70 bg-card/80 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-foreground">Offer v{offer.version}</span>
                      <span className="text-muted-foreground">
                        by {offer.sender_name} ({offer.sender_role})
                      </span>
                      <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold text-foreground">
                        {offer.decision_status}
                      </span>
                    </div>
                    <span className="text-[11px] text-muted-foreground">{formatDate(offer.created_at)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-4 font-semibold text-foreground">
                    <span>Budget: {offer.currency} {offer.proposed_budget.toLocaleString()}</span>
                    <span>Duration: {offer.proposed_duration} {offer.proposed_duration_unit}</span>
                    {offer.proposed_completion_date ? <span>Target: {offer.proposed_completion_date}</span> : null}
                  </div>
                  <p className="mt-2 text-muted-foreground">{offer.message}</p>
                  {offer.scope_adjustments ? (
                    <p className="mt-1 text-[11px] text-foreground"><strong>Scope adjustments:</strong> {offer.scope_adjustments}</p>
                  ) : null}
                  {canDecideOffer ? (
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        disabled={Boolean(decidingOfferId)}
                        onClick={() => void handleDecideOffer(offer.offer_id, 'REJECTED')}
                        className="rounded-lg border border-destructive bg-destructive-soft px-3 py-1.5 text-[11px] font-semibold text-destructive hover:bg-destructive-soft"
                      >
                        Reject Offer
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(decidingOfferId)}
                        onClick={() => void handleDecideOffer(offer.offer_id, 'ACCEPTED')}
                        className="rounded-lg bg-brand px-3 py-1.5 text-[11px] font-semibold text-brand-foreground hover:opacity-90"
                      >
                        Accept Offer
                      </button>
                    </div>
                  ) : null}
                </div>
              )
            })
          )}
        </div>
      </section>

      {/* G. Request Chat */}
      <section className="glass-panel rounded-2xl border p-6">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <MessageSquareText className="size-4 text-brand" aria-hidden="true" />
              Request Discussion Chat
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Private pre-acceptance conversation with {detail.client.full_name}.
            </p>
          </div>
        </div>

        <div className="mt-4 max-h-80 space-y-2.5 overflow-y-auto rounded-xl border border-border/70 bg-card/75 p-4">
          {chatLoading ? (
            <p className="text-xs text-muted-foreground">Loading messages…</p>
          ) : messages.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No messages yet. Ask clarifying questions about scope, timeline, or terms before accepting.
            </p>
          ) : (
            messages.map((msg) => {
              const mine = msg.sender_id === user?.id
              return (
                <div
                  key={msg.id}
                  className={cn(
                    'rounded-xl border p-3 text-xs',
                    mine ? 'ml-8 border-brand/25 bg-brand/[0.06]' : 'mr-8 border-border/70 bg-card',
                  )}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span className="font-semibold text-foreground">{msg.sender_name}</span>
                    <span>{formatDate(msg.created_at)}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-foreground">{msg.content}</p>
                </div>
              )
            })
          )}
        </div>

        {chatError ? <p role="alert" className="mt-2 text-xs text-destructive">{chatError}</p> : null}

        <form onSubmit={handleSendMessage} className="mt-3 flex gap-2">
          <input
            type="text"
            value={chatDraft}
            onChange={(e) => setChatDraft(e.target.value)}
            placeholder="Write a message to the client..."
            aria-label="Request chat message"
            className="h-10 flex-1 rounded-xl border border-border/80 bg-card px-3.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          />
          <button
            type="submit"
            disabled={sendingMsg || !chatDraft.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-4 text-xs font-semibold text-brand-foreground transition hover:opacity-90 disabled:opacity-50"
          >
            {sendingMsg ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Send className="size-3.5" aria-hidden="true" />}
            Send
          </button>
        </form>
      </section>

      <RequestMeetingsPanel requestId={requestId} />

      {confirmMode ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="detail-confirm-title"
          className="fixed inset-0 z-50 grid place-items-center overflow-y-auto overscroll-contain bg-foreground/40 p-3"
        >
          <div className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-2xl border bg-card p-4 shadow-xl sm:p-6">
            <h2 id="detail-confirm-title" className="text-base font-bold text-foreground">
              {confirmMode === 'accept' ? 'Accept Project Request?' : 'Reject Project Request?'}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {confirmMode === 'accept'
                ? 'Accepting grants you Assigned Projects access. Cost proposals, Project Services Agreement signing, and implementation plans remain separate steps.'
                : 'Declining closes this project invitation and notifies the client.'}
            </p>
            {confirmMode === 'reject' ? (
              <textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Optional reason for the client..."
                className="mt-3 w-full rounded-lg border p-2.5 text-xs"
              />
            ) : null}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmMode(null)}
                className="rounded-lg border px-3.5 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={decisionBusy}
                onClick={() => void handleConfirmRequestDecision()}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white',
                  confirmMode === 'accept' ? 'bg-brand' : 'bg-destructive-soft',
                )}
              >
                {decisionBusy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
                {confirmMode === 'accept' ? 'Confirm Acceptance' : 'Confirm Rejection'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
