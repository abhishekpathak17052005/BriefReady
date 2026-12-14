import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowLeft,
  ArrowRight,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Loader2,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  UserRound,
  Users,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { EASE_OUT } from '@/components/motion/primitives'
import { ProjectWorkflowProgress } from '@/components/app/project-workflow'
import { RequestMeetingsPanel } from '@/components/app/request-meetings-panel'
import { defaultMarketplaceFilters, MarketplaceFilterFields, marketplaceDirectoryOptions, type MarketplaceFilters } from '@/components/app/marketplace-filter-fields'
import {
  ApiRequestError,
  acceptProjectRequest,
  createOrResumeProposalDraft,
  decideProjectRequestOffer,
  freelancerRatingLabel,
  getClarificationSession,
  getFreelancerRecommendations,
  getProjectAssignments,
  listFreelancers,
  listProjectRequestMessages,
  listSessionProjectRequests,
  sendProjectRequest,
  sendProjectRequestMessage,
  submitProjectRequestOffer,
  updateProjectAssignments,
  withdrawProjectRequest,
  type FreelancerDirectoryResponse,
  type FreelancerRecommendationResult,
  type ProjectAssignmentsResponse,
  type ProjectRequestMessage,
  type ProjectRequestSummary,
} from '@/lib/clarification-api'
import { getClientProposalResumeTarget } from '@/lib/proposal-resume'
import { cameFromMyProjects, clearMyProjectsReturn, projectBackHref } from '@/lib/project-navigation'

const PAGE_SIZE = 12

type DirectoryFilters = MarketplaceFilters & {
  search: string
  domain: string
  skills: string
  technologies: string
  minExperience: string
  maxExperience: string
}

const defaultDirectoryFilters: DirectoryFilters = {
  search: '', domain: '', skills: '', technologies: '', minExperience: '', maxExperience: '',
  ...defaultMarketplaceFilters,
}

function requestError(cause: unknown): string {
  if (cause instanceof ApiRequestError) {
    if (cause.status === 401) return 'Your session expired. Sign in again to manage project access.'
    if (cause.status === 403) return 'You do not have permission to manage freelancers for this project.'
    if (cause.status === 404) return 'This project is not available to your account.'
    if (cause.status === 409) {
      if (/locked to its assigned freelancer|remove the existing project assignments/i.test(cause.message)) {
        return cause.message
      }
      return 'The assignment list changed elsewhere. Reload the project and try again.'
    }
    if (cause.status === 422) return cause.message || 'Check the selected freelancers and try again.'
  }
  return 'The freelancer directory or project assignments could not be loaded. Please try again.'
}

function memberTenure(joinedAt?: string | null): { tenure: string; date: string } {
  if (!joinedAt) return { tenure: 'Join date unavailable', date: 'Not provided' }
  const joined = new Date(joinedAt)
  if (Number.isNaN(joined.getTime())) return { tenure: 'Join date unavailable', date: 'Not provided' }
  const now = new Date()
  let months = (now.getUTCFullYear() - joined.getUTCFullYear()) * 12
    + now.getUTCMonth() - joined.getUTCMonth()
  if (now.getUTCDate() < joined.getUTCDate()) months -= 1
  if (months < 0) return { tenure: 'Join date unavailable', date: 'Not provided' }
  const years = Math.floor(months / 12)
  const remainingMonths = months % 12
  const tenure = months === 0
    ? 'Joined this month'
    : years > 0
      ? `${years} yr${years === 1 ? '' : 's'}${remainingMonths ? ` ${remainingMonths} mo` : ''}`
      : `${months} month${months === 1 ? '' : 's'}`
  return {
    tenure,
    date: joined.toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' }),
  }
}

function initials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'F'
}

export function FreelancerAssignmentPage({ sessionId }: { sessionId: string }) {
  const navigate = useNavigate()
  const location = useLocation()
  const reuseRequestId = new URLSearchParams(location.search).get('reuse_request_id')?.trim() || null
  const [projectSummary, setProjectSummary] = useState('')
  const [assignments, setAssignments] = useState<ProjectAssignmentsResponse | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [expandedFreelancerId, setExpandedFreelancerId] = useState<string | null>(null)
  const [contextLoading, setContextLoading] = useState(true)
  const [projectError, setProjectError] = useState('')
  const [directory, setDirectory] = useState<FreelancerDirectoryResponse | null>(null)
  const [directoryLoading, setDirectoryLoading] = useState(true)
  const [directoryError, setDirectoryError] = useState('')
  const [draftFilters, setDraftFilters] = useState(defaultDirectoryFilters)
  const [filters, setFilters] = useState<DirectoryFilters>(draftFilters)
  const [offset, setOffset] = useState(0)
  const [reloadDirectory, setReloadDirectory] = useState(0)
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState('')
  const [filterError, setFilterError] = useState('')
  const [sentRequests, setSentRequests] = useState<ProjectRequestSummary[]>([])
  const [reqBudget, setReqBudget] = useState('')
  const [reqCurrency, setReqCurrency] = useState('INR')
  const [reqDuration, setReqDuration] = useState('')
  const [reqDurationUnit, setReqDurationUnit] = useState<'days' | 'weeks' | 'months'>('days')
  const [reqCategory, setReqCategory] = useState('')
  const [reqMessage, setReqMessage] = useState('')
  const [reqPaymentType, setReqPaymentType] = useState<'FIXED' | 'MILESTONE' | 'HOURLY' | 'RETAINER'>('MILESTONE')
  const [reqAdvanceTerms, setReqAdvanceTerms] = useState('')
  const [reqRevisionRounds, setReqRevisionRounds] = useState('2')
  const [reqConditionsNote, setReqConditionsNote] = useState('')
  const [fullRequestText, setFullRequestText] = useState('')
  const [aiRecommendations, setAiRecommendations] = useState<FreelancerRecommendationResult[]>([])
  const [aiRecLoading, setAiRecLoading] = useState(false)
  const [aiRecError, setAiRecError] = useState('')
  const [recommendationsLoaded, setRecommendationsLoaded] = useState(false)
  const recommendationRequest = useRef<AbortController | null>(null)
  const [activeMeetingRequestId, setActiveMeetingRequestId] = useState<string | null>(null)
  const [requestBusyId, setRequestBusyId] = useState<string | null>(null)
  const [activeChatRequestId, setActiveChatRequestId] = useState<string | null>(null)
  const [chatMessages, setChatMessages] = useState<ProjectRequestMessage[]>([])
  const [chatDraft, setChatDraft] = useState('')
  const [counterRequestId, setCounterRequestId] = useState<string | null>(null)
  const [counterBudget, setCounterBudget] = useState('')
  const [counterDuration, setCounterDuration] = useState('')
  const [counterMessage, setCounterMessage] = useState('')

  async function refreshProjectRequests() {
    try {
      const res = await listSessionProjectRequests(sessionId)
      setSentRequests(res.items)
    } catch {
      // Keep current list on transient fetch errors
    }
  }

  useEffect(() => {
    let active = true
    setContextLoading(true)
    setProjectError('')
    setFullRequestText('')
    setAiRecommendations([])
    setAiRecLoading(false)
    setAiRecError('')
    setRecommendationsLoaded(false)
    Promise.all([
      getClarificationSession(sessionId),
      getProjectAssignments(sessionId),
      listSessionProjectRequests(sessionId).catch(() => ({ session_id: sessionId, items: [], total: 0 })),
    ])
      .then(([session, nextAssignments, reqList]) => {
        if (!active) return
        const firstLine = session.original_request.trim().split(/\r?\n/)[0]
        setProjectSummary(firstLine.length > 110 ? `${firstLine.slice(0, 107)}…` : firstLine)
        const confirmedScope = (session.requirements ?? [])
          .filter((item) => item.status === 'confirmed' && item.active !== false)
          .map((item) => item.client_answer ? `${item.requirement} — ${item.client_answer}` : item.requirement)
        setFullRequestText([
          session.original_request.trim(),
          confirmedScope.length ? `Confirmed scope:\n${confirmedScope.join('\n')}` : '',
        ].filter(Boolean).join('\n\n').slice(0, 5000))
        setAssignments(nextAssignments)
        setSelectedIds(nextAssignments.assigned_freelancers.map((item) => item.id))
        setSentRequests(reqList.items)
      })
      .catch((cause) => { if (active) setProjectError(requestError(cause)) })
      .finally(() => { if (active) setContextLoading(false) })
    return () => {
      active = false
      recommendationRequest.current?.abort()
    }
  }, [sessionId])

  useEffect(() => {
    let active = true
    setDirectoryLoading(true)
    setDirectoryError('')
    listFreelancers({
      offset,
      limit: PAGE_SIZE,
      search: filters.search || undefined,
      domain: filters.domain || undefined,
      skills: filters.skills || undefined,
      technologies: filters.technologies || undefined,
      min_experience: filters.minExperience ? Number(filters.minExperience) : undefined,
      max_experience: filters.maxExperience ? Number(filters.maxExperience) : undefined,
      ...marketplaceDirectoryOptions(filters),
    }).then((result) => {
      if (active) setDirectory(result)
    }).catch((cause) => {
      if (active) setDirectoryError(requestError(cause))
    }).finally(() => { if (active) setDirectoryLoading(false) })
    return () => { active = false }
  }, [offset, filters, reloadDirectory])

  const assignedIds = useMemo(
    () => assignments?.assigned_freelancers.map((freelancer) => freelancer.id) ?? [],
    [assignments],
  )
  const changed = selectedIds.length !== assignedIds.length
    || selectedIds.some((id) => !assignedIds.includes(id))
  const invalidSelectionCount = selectedIds.length > 1 && changed

  function toggleFreelancer(id: string) {
    setSaveError('')
    setSaveSuccess('')
    setConfirming(false)
    if (
      !selectedIds.includes(id)
      && !assignedIds.includes(id)
      && (assignedIds.length > 0 || selectedIds.length > 0)
    ) {
      setSaveError('This project is locked to its current freelancer. Revoke and save that assignment before selecting another.')
      return
    }
    setSelectedIds((current) => {
      if (current.includes(id)) return current.filter((selectedId) => selectedId !== id)
      if (assignedIds.includes(id)) return [...current, id]
      if (assignedIds.length > 0 || current.length > 0) return current
      return [id]
    })
  }

  function applyFilters(event: FormEvent) {
    event.preventDefault()
    setFilterError('')
    const min = draftFilters.minExperience ? Number(draftFilters.minExperience) : undefined
    const max = draftFilters.maxExperience ? Number(draftFilters.maxExperience) : undefined
    if (min !== undefined && max !== undefined && min > max) {
      setFilterError('Minimum experience cannot be greater than maximum experience.')
      return
    }
    setOffset(0)
    setFilters({ ...draftFilters, search: draftFilters.search.trim(), domain: draftFilters.domain.trim() })
  }

  async function recommendFreelancers() {
    if (fullRequestText.length < 20 || aiRecLoading) return
    const controller = new AbortController()
    recommendationRequest.current = controller
    setAiRecLoading(true)
    setAiRecError('')
    setAiRecommendations([])
    setRecommendationsLoaded(false)
    try {
      const response = await getFreelancerRecommendations(fullRequestText, controller.signal)
      if (controller.signal.aborted) return
      setAiRecommendations(response.recommendations)
      setRecommendationsLoaded(true)
    } catch (cause) {
      if (!controller.signal.aborted) setAiRecError(requestError(cause))
    } finally {
      if (!controller.signal.aborted) setAiRecLoading(false)
    }
  }

  async function startUnifiedProposal() {
    if (selectedIds.length !== 1 || saving) return
    setSaving(true)
    setSaveError('')
    setSaveSuccess('')
    try {
      const detail = await createOrResumeProposalDraft(sessionId, {
        freelancer_id: selectedIds[0],
        reuse_from_request_id: reuseRequestId,
      })
      const target = getClientProposalResumeTarget(detail)
      navigate(target.path)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Unable to start proposal workspace.')
    } finally {
      setSaving(false)
    }
  }

  async function saveAssignments() {
    if (!changed || invalidSelectionCount || saving) return
    setSaving(true)
    setSaveError('')
    setSaveSuccess('')
    try {
      const isRevoking = assignedIds.length > 0 && selectedIds.length === 0
      if (isRevoking) {
        await updateProjectAssignments(sessionId, [])
        const refreshed = await getProjectAssignments(sessionId)
        setAssignments(refreshed)
        setSelectedIds(refreshed.assigned_freelancers.map((item) => item.id))
        setConfirming(false)
        setSaveSuccess('Project access removed from the previously assigned freelancer.')
      } else if (selectedIds.length === 1) {
        const freelancerId = selectedIds[0]
        const parsedBudget = Number(reqBudget)
        const parsedDuration = Number(reqDuration)
        await sendProjectRequest(sessionId, {
          freelancer_id: freelancerId,
          client_budget:
            Number.isFinite(parsedBudget) && parsedBudget > 0
              ? { amount: parsedBudget, currency: reqCurrency.trim().toUpperCase() || 'INR' }
              : null,
          client_target_timeline:
            Number.isFinite(parsedDuration) && parsedDuration >= 1
              ? { duration: Math.round(parsedDuration), unit: reqDurationUnit }
              : null,
          conditions: {
            payment_type: reqPaymentType,
            advance_terms: reqAdvanceTerms.trim() || null,
            revision_rounds: Number(reqRevisionRounds) >= 0 ? Number(reqRevisionRounds) : null,
            other_conditions: reqConditionsNote.trim() || null,
          },
          project_category: reqCategory.trim() || null,
          message: reqMessage.trim() || null,
        })
        await refreshProjectRequests()
        setSelectedIds(assignedIds)
        setConfirming(false)
        setReqMessage('')
        setSaveSuccess('Project request sent successfully. Waiting for freelancer response.')
      }
    } catch (cause) {
      setSaveError(requestError(cause))
    } finally {
      setSaving(false)
    }
  }

  async function handleWithdraw(requestId: string) {
    if (requestBusyId) return
    setRequestBusyId(requestId)
    setSaveError('')
    setSaveSuccess('')
    try {
      await withdrawProjectRequest(requestId)
      await refreshProjectRequests()
      setSaveSuccess('Project request withdrawn.')
    } catch (cause) {
      setSaveError(requestError(cause))
    } finally {
      setRequestBusyId(null)
    }
  }

  async function handleOpenRequestChat(requestId: string) {
    if (activeChatRequestId === requestId) {
      setActiveChatRequestId(null)
      return
    }
    setActiveChatRequestId(requestId)
    try {
      const res = await listProjectRequestMessages(requestId)
      setChatMessages(res.items)
    } catch {
      setChatMessages([])
    }
  }

  async function handleSendClientChat(requestId: string) {
    const trimmed = chatDraft.trim()
    if (!trimmed) return
    try {
      const msg = await sendProjectRequestMessage(requestId, trimmed)
      setChatMessages((prev) => [...prev, msg])
      setChatDraft('')
    } catch (cause) {
      setSaveError(requestError(cause))
    }
  }

  async function handleClientOfferDecision(requestId: string, offerId: string, decision: 'ACCEPTED' | 'REJECTED') {
    if (requestBusyId) return
    setRequestBusyId(requestId)
    setSaveError('')
    setSaveSuccess('')
    try {
      await decideProjectRequestOffer(requestId, offerId, decision)
      await refreshProjectRequests()
      setSaveSuccess(`Counter-offer ${decision.toLowerCase()}.`)
    } catch (cause) {
      setSaveError(requestError(cause))
    } finally {
      setRequestBusyId(null)
    }
  }

  async function handleConfirmEngagement(requestId: string) {
    if (requestBusyId) return
    setRequestBusyId(requestId)
    setSaveError('')
    setSaveSuccess('')
    try {
      await acceptProjectRequest(requestId)
      const refreshed = await getProjectAssignments(sessionId)
      setAssignments(refreshed)
      setSelectedIds(refreshed.assigned_freelancers.map((item) => item.id))
      await refreshProjectRequests()
      setSaveSuccess('Engagement confirmed! The freelancer now has Assigned Projects access.')
    } catch (cause) {
      setSaveError(requestError(cause))
    } finally {
      setRequestBusyId(null)
    }
  }

  async function handleSubmitClientCounter(requestId: string) {
    const b = Number(counterBudget)
    const d = Number(counterDuration)
    if (!Number.isFinite(b) || b <= 0 || !Number.isFinite(d) || d < 1 || !counterMessage.trim()) {
      setSaveError('Enter a valid counter-offer budget, duration, and message.')
      return
    }
    setRequestBusyId(requestId)
    setSaveError('')
    try {
      await submitProjectRequestOffer(requestId, {
        proposed_budget: b,
        currency: 'INR',
        proposed_duration: Math.round(d),
        proposed_duration_unit: 'days',
        message: counterMessage.trim(),
      })
      setCounterRequestId(null)
      setCounterBudget('')
      setCounterDuration('')
      setCounterMessage('')
      await refreshProjectRequests()
      setSaveSuccess('Client counter-offer sent to freelancer.')
    } catch (cause) {
      setSaveError(requestError(cause))
    } finally {
      setRequestBusyId(null)
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 pb-28">
      <Link
        href={projectBackHref(sessionId, `/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/feasibility`)}
        onClick={clearMyProjectsReturn}
        className="inline-flex w-fit items-center gap-2 rounded-lg px-1 py-1 text-sm font-semibold text-muted-foreground transition hover:text-primary"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> {cameFromMyProjects(sessionId) ? 'My Projects' : 'Back to feasibility report'}
      </Link>

      <ProjectWorkflowProgress activeStep={5} />

      <header className="workflow-step-header px-5 py-4 md:px-7 md:py-5">
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div className="max-w-3xl">
            <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-100">
              <Sparkles className="size-3.5" aria-hidden="true" /> Project team
            </p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight md:text-3xl">Find a freelancer or development team</h1>
              <p className="mt-1.5 max-w-2xl text-sm leading-snug text-emerald-50/90">
                Compare real profile expertise and portfolio work. Sending a project request invites the freelancer to review scope, feasibility, and commercial terms before assignment.
            </p>
            {projectSummary && <p className="mt-2 line-clamp-1 max-w-2xl rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs text-white/90">{projectSummary}</p>}
          </div>
          <Link
            href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/cost-estimate`}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-sm font-semibold text-white shadow-sm backdrop-blur transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:w-auto"
          >
            <CircleDollarSign className="size-4 shrink-0 text-emerald-200" aria-hidden="true" />
            Check cost estimate
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </header>

      {(contextLoading || projectError) ? (
        <section className="glass-panel rounded-2xl border p-6">
          {contextLoading ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />Loading project assignment details…</p>
          ) : (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
              <span>{projectError}</span>
              <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}`} className="font-semibold underline">Return to project</Link>
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="glass-panel rounded-2xl border p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
                  <Sparkles className="size-4 text-brand" aria-hidden="true" />
                  Project recommendations
                </h2>
                <p className="text-xs text-muted-foreground">
                  Rank active builders against your confirmed project scope and skills. Selection always remains yours.
                </p>
              </div>
              <button
                type="button"
                disabled={aiRecLoading || fullRequestText.length < 20}
                onClick={() => void recommendFreelancers()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-brand-foreground transition hover:opacity-90 disabled:opacity-50"
              >
                {aiRecLoading ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="size-3.5" aria-hidden="true" />}
                {aiRecLoading ? 'Finding matches…' : 'Find project matches'}
              </button>
            </div>
            {aiRecError ? <p role="alert" className="mt-2 text-xs text-destructive">{aiRecError}</p> : null}
            {recommendationsLoaded && aiRecommendations.length === 0 && <p role="status" className="mt-3 text-sm text-muted-foreground">No available profiles matched this project. Browse the directory below to compare providers.</p>}
            {aiRecommendations.length > 0 && (
              <div className="mt-3 grid gap-2.5 md:grid-cols-3">
                {aiRecommendations.map((rec) => (
                  <div key={rec.freelancer.id} className="rounded-xl border border-brand/25 bg-white/85 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <Link href={`/dashboard/freelancers/${encodeURIComponent(rec.freelancer.id)}`} className="font-bold text-foreground hover:underline">{rec.freelancer.team?.name ?? rec.freelancer.full_name}</Link>
                    </div>
                    {rec.freelancer.team && <p className="mt-1 text-muted-foreground">Team of {rec.freelancer.team.size} · Led by {rec.freelancer.full_name}</p>}
                    <p className="mt-1 text-muted-foreground">{freelancerRatingLabel(rec.freelancer)}{rec.freelancer.team && !!rec.freelancer.rating_count ? ' for the team lead' : ''}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {rec.reasons.join(' · ') || 'Matches project requirements'}
                    </p>
                    <button
                      type="button"
                      aria-pressed={selectedIds.includes(rec.freelancer.id)}
                      disabled={!selectedIds.includes(rec.freelancer.id) && (assignedIds.length > 0 || selectedIds.length > 0)}
                      onClick={() => toggleFreelancer(rec.freelancer.id)}
                      className="mt-2.5 rounded-lg border border-brand/30 bg-brand/[0.06] px-2.5 py-1 text-[11px] font-semibold text-brand hover:bg-brand/10"
                    >
                      {selectedIds.includes(rec.freelancer.id) ? 'Selected' : 'Select for Proposal'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="glass-panel rounded-2xl border p-4 md:p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">Freelancer directory</p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight">Explore active professionals</h2>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Narrow the list by expertise, skills, tools, or experience. Open a profile for the full portfolio.</p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/75 px-3 py-1.5 text-xs font-semibold text-emerald-900">
                <ShieldCheck className="size-3.5" aria-hidden="true" /> Active profiles only
              </span>
            </div>
            <form onSubmit={applyFilters} className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              <label className="relative md:col-span-2 xl:col-span-3">
                <span className="sr-only">Search by freelancer or team name</span>
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <input value={draftFilters.search} onChange={(event) => setDraftFilters((old) => ({ ...old, search: event.target.value }))} maxLength={120} placeholder="Search by freelancer or team name" className="h-10 w-full rounded-xl border border-white/80 bg-white/75 pl-10 pr-3 text-sm shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-xs font-semibold text-foreground">Area of expertise
                <input value={draftFilters.domain} onChange={(event) => setDraftFilters((old) => ({ ...old, domain: event.target.value }))} maxLength={100} placeholder="e.g. Healthcare" className="mt-1.5 h-10 w-full rounded-xl border bg-white/75 px-3 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-xs font-semibold text-foreground">Skills
                <input value={draftFilters.skills} onChange={(event) => setDraftFilters((old) => ({ ...old, skills: event.target.value }))} maxLength={500} placeholder="React, API design" className="mt-1.5 h-10 w-full rounded-xl border bg-white/75 px-3 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-xs font-semibold text-foreground">Technologies
                <input value={draftFilters.technologies} onChange={(event) => setDraftFilters((old) => ({ ...old, technologies: event.target.value }))} maxLength={500} placeholder="Python, PostgreSQL" className="mt-1.5 h-10 w-full rounded-xl border bg-white/75 px-3 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-xs font-semibold text-foreground">Minimum experience
                <input type="number" min="0" max="60" value={draftFilters.minExperience} onChange={(event) => setDraftFilters((old) => ({ ...old, minExperience: event.target.value }))} placeholder="Any" className="mt-1.5 h-10 w-full rounded-xl border bg-white/75 px-3 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-xs font-semibold text-foreground">Maximum experience
                <input type="number" min="0" max="60" value={draftFilters.maxExperience} onChange={(event) => setDraftFilters((old) => ({ ...old, maxExperience: event.target.value }))} placeholder="Any" className="mt-1.5 h-10 w-full rounded-xl border bg-white/75 px-3 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <MarketplaceFilterFields filters={draftFilters} onChange={(changes) => setDraftFilters((current) => ({ ...current, ...changes }))} />
              <button type="submit" className="inline-flex h-10 items-center justify-center gap-2 self-end rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <Search className="size-4" aria-hidden="true" /> Apply filters
              </button>
            </form>
            {filterError && <p role="alert" className="mt-3 text-sm text-destructive">{filterError}</p>}
            <p className="mt-3 text-xs text-muted-foreground">A project can be shared with one freelancer at a time. To switch freelancers, revoke and save the current assignment first.</p>
          </section>

          {!!assignments?.assigned_freelancers.length && (
            <section className="glass-panel rounded-2xl border p-5 md:p-6" aria-labelledby="current-project-team">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">Project team</p><h2 id="current-project-team" className="mt-1 text-lg font-semibold">Currently assigned <span className="text-muted-foreground">({selectedIds.length} selected)</span></h2></div>
                <p className="text-xs text-muted-foreground">The assigned freelancer is locked to this project while access is active. Revoke and save before choosing a replacement.</p>
              </div>
              <ul className="mt-4 flex flex-wrap gap-2">
                {assignments.assigned_freelancers.map((freelancer) => {
                  const selected = selectedIds.includes(freelancer.id)
                  return (
                    <li key={freelancer.id} className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${selected ? 'border-emerald-200 bg-emerald-50/75 text-emerald-950' : 'border-slate-200 bg-white/70 text-slate-500'}`}>
                      <UserRound className="size-4" aria-hidden="true" />
                      <span className="font-medium">{freelancer.full_name}</span>
                      {!freelancer.active && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold uppercase">Inactive</span>}
                      <button type="button" onClick={() => toggleFreelancer(freelancer.id)} disabled={saving} className="ml-1 text-xs font-semibold underline underline-offset-2 disabled:opacity-50">
                        {selected ? 'Remove' : 'Restore'}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          {directoryError ? (
            <section className="glass-panel rounded-2xl border p-6" role="alert">
              <p className="text-sm text-destructive">{directoryError}</p>
              <button type="button" onClick={() => setReloadDirectory((value) => value + 1)} className="mt-3 rounded-lg border bg-white/80 px-3 py-2 text-sm font-semibold">Try again</button>
            </section>
          ) : directoryLoading ? (
            <section className="grid gap-5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 19rem), 1fr))' }} aria-label="Loading freelancer cards" aria-busy="true">
              {Array.from({ length: 6 }, (_, index) => <div key={index} className="glass-panel h-80 animate-pulse rounded-3xl border bg-white/50" />)}
            </section>
          ) : directory?.items.length ? (
            <>
              <section className="grid items-stretch gap-5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 19rem), 1fr))' }} aria-label="Available freelancers">
                {directory.items.map((freelancer, index) => {
                  const selected = selectedIds.includes(freelancer.id)
                  const isAssigned = assignedIds.includes(freelancer.id)
                  const canAdd = selected || (assignedIds.length === 0 && selectedIds.length === 0)
                  const domains = [...(freelancer.primary_domains ?? []), ...(freelancer.secondary_domains ?? [])]
                  const skills = freelancer.skills ?? []
                  const technologies = freelancer.technologies_and_tools ?? []
                  const membership = memberTenure(freelancer.joined_at)
                  const portfolio = freelancer.portfolio_preview ?? []
                  const expanded = expandedFreelancerId === freelancer.id
                  return (
                    <motion.article
                      key={freelancer.id}
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest('button, input, a')) return
                        setExpandedFreelancerId(expanded ? null : freelancer.id)
                      }}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      whileHover={{ y: -3 }}
                      transition={{ duration: 0.3, delay: Math.min(index * 0.045, 0.24), ease: EASE_OUT }}
                      className={`glass-panel flex cursor-pointer flex-col overflow-hidden rounded-2xl border shadow-sm transition-shadow duration-200 hover:shadow-lg ${selected ? 'border-emerald-300 ring-1 ring-emerald-200/80' : 'border-white/80'}`}
                    >
                      <div className="h-1 bg-gradient-to-r from-emerald-700 via-teal-500 to-cyan-400" />
                      <div className="p-4">
                        <div className="flex items-center gap-3">
                          <input
                            aria-label={`${selected ? 'Remove' : 'Assign'} ${freelancer.full_name}`}
                            type="checkbox"
                            checked={selected}
                            disabled={saving || (!canAdd && !selected)}
                            onChange={() => toggleFreelancer(freelancer.id)}
                            className="size-4 shrink-0 rounded accent-emerald-700"
                          />
                          <button
                            type="button"
                            aria-expanded={expanded}
                            aria-controls={`freelancer-details-${freelancer.id}`}
                            onClick={() => setExpandedFreelancerId(expanded ? null : freelancer.id)}
                            className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {freelancer.photo_url ? <img src={freelancer.photo_url} alt="" className="size-11 shrink-0 rounded-xl object-cover ring-2 ring-white shadow-sm" /> : <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-100 to-teal-100 text-sm font-bold text-emerald-950 ring-2 ring-white shadow-sm" aria-hidden="true">{initials(freelancer.full_name)}</span>}
                            <span className="min-w-0 flex-1">
                              <span className="block break-words text-sm font-semibold tracking-tight text-foreground">{freelancer.team?.name ?? freelancer.full_name}</span>
                              <span className="mt-0.5 block text-xs text-muted-foreground">{freelancer.team ? `Team of ${freelancer.team.size} · Led by ${freelancer.full_name}` : freelancer.headline || 'BriefReady freelancer'}</span>
                            </span>
                          </button>
                          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${selected ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-600'}`}>
                            {selected ? isAssigned ? 'Assigned · locked' : 'Selected' : assignedIds.length ? 'Locked to current freelancer' : selectedIds.length ? 'Select one freelancer' : 'Available'}
                          </span>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs">
                            <Star className="size-4 text-amber-500" aria-hidden="true" />
                            <span className="text-muted-foreground">{freelancerRatingLabel(freelancer)}{freelancer.team && !!freelancer.rating_count ? ' for the team lead' : ''}</span>
                          </div>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>{freelancer.years_of_experience != null ? `${freelancer.years_of_experience} yrs experience` : 'Experience not listed'}</span>
                          </div>
                        </div>

                        <div className="mt-3">
                          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Areas of expertise</p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {domains.slice(0, 3).map((domain) => <span key={domain} className="rounded-full border border-teal-100 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-900">{domain}</span>)}
                            {domains.length > 3 && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-600">+{domains.length - 3}</span>}
                            {!domains.length && <span className="text-xs text-muted-foreground">Not listed</span>}
                          </div>
                        </div>

                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-controls={`freelancer-details-${freelancer.id}`}
                          onClick={() => setExpandedFreelancerId(expanded ? null : freelancer.id)}
                          className="mt-3 flex w-full items-center justify-between border-t border-slate-200/70 pt-3 text-xs font-semibold text-emerald-900 hover:text-emerald-700"
                        >
                          {expanded ? 'Hide profile details' : 'View profile details'}
                          <ChevronDown className={`size-4 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                        </button>

                        <AnimatePresence initial={false}>
                          {expanded && <motion.div
                            id={`freelancer-details-${freelancer.id}`}
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.24, ease: EASE_OUT }}
                            className="overflow-hidden"
                          >
                            <div className="space-y-3 border-t border-slate-200/70 pt-3">
                              <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))' }}>
                                <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-3">
                                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-950"><CalendarDays className="size-3.5" aria-hidden="true" /> Platform tenure</p>
                                  <p className="mt-1 text-sm font-bold text-emerald-950">{membership.tenure}</p>
                                  <p className="mt-0.5 text-[11px] text-emerald-900/70">Member since {membership.date}</p>
                                </div>
                                <div className="rounded-xl border border-amber-100 bg-amber-50/65 p-3">
                                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-950"><Star className="size-3.5 fill-amber-400 text-amber-500" aria-hidden="true" /> Project rating</p>
                                  <p className="mt-1 text-sm font-bold text-amber-950">{freelancerRatingLabel(freelancer)}</p>
                                </div>
                              </div>

                              <section className="rounded-xl border border-white bg-white/65 p-3">
                                <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-600">Areas of expertise</h4>
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {domains.map((domain) => <span key={domain} className="rounded-full border border-teal-100 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-900">{domain}</span>)}
                                  {!domains.length && <span className="text-xs text-muted-foreground">Expertise not listed on this profile</span>}
                                </div>
                              </section>

                              <section className="rounded-xl border border-white bg-white/65 p-3">
                                <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-600">Skills &amp; tools</h4>
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {[...skills, ...technologies].map((item) => <span key={item} className="rounded-lg border border-slate-200/80 bg-white px-2 py-1 text-[11px] font-medium text-slate-700">{item}</span>)}
                                  {!skills.length && !technologies.length && <span className="text-xs text-muted-foreground">Not listed on this profile</span>}
                                </div>
                                <p className="mt-2 text-xs text-muted-foreground">{freelancer.years_of_experience == null ? 'Years of experience not provided' : `${freelancer.years_of_experience} years of professional experience`}</p>
                              </section>

                              {freelancer.preferred_project_types?.length ? <section className="rounded-xl border border-white bg-white/65 p-3">
                                <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-600">Project interests</h4>
                                <div className="mt-2 flex flex-wrap gap-1.5">{freelancer.preferred_project_types.map((type) => <span key={type} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-700">{type}</span>)}</div>
                              </section> : null}

                              {!!portfolio.length && <section className="rounded-xl border border-white bg-white/65 p-3">
                                <h4 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-600"><BriefcaseBusiness className="size-3.5" aria-hidden="true" /> Portfolio</h4>
                                <div className="mt-2 space-y-2">
                                  {portfolio.slice(0, 3).map((project) => <article key={`${project.title}-${project.domain}`} className="rounded-lg border border-slate-200/70 bg-white/80 p-2.5">
                                    <p className="text-xs font-semibold text-slate-800">{project.title}</p>
                                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">{project.description}</p>
                                    <p className="mt-1 text-[10px] text-teal-900">{[project.domain, ...project.technologies.slice(0, 3)].filter(Boolean).join(' · ')}</p>
                                  </article>)}
                                </div>
                              </section>}
                            </div>
                          </motion.div>}
                        </AnimatePresence>
                      </div>
                    </motion.article>
                  )
                })}
              </section>

              {directory.total > PAGE_SIZE && <nav aria-label="Freelancer directory pages" className="glass-panel flex items-center justify-between rounded-xl border px-4 py-3">
                <button type="button" disabled={offset === 0 || directoryLoading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} className="inline-flex items-center gap-1 rounded-lg border bg-white/80 px-3 py-2 text-sm font-semibold disabled:opacity-40"><ChevronLeft className="size-4" aria-hidden="true" /> Previous</button>
                <span className="text-xs text-muted-foreground">{offset + 1}–{Math.min(offset + PAGE_SIZE, directory.total)} of {directory.total}</span>
                <button type="button" disabled={offset + PAGE_SIZE >= directory.total || directoryLoading} onClick={() => setOffset(offset + PAGE_SIZE)} className="inline-flex items-center gap-1 rounded-lg border bg-white/80 px-3 py-2 text-sm font-semibold disabled:opacity-40">Next <ChevronRight className="size-4" aria-hidden="true" /></button>
              </nav>}
            </>
          ) : (
            <section className="glass-panel rounded-2xl border border-dashed p-10 text-center">
              <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-900"><Users className="size-6" aria-hidden="true" /></span>
              <h2 className="mt-4 text-lg font-semibold">No freelancers match these filters</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">Try a broader domain, remove a skill filter, or clear your search to see more active profiles.</p>
              <button type="button" onClick={() => { setDraftFilters(defaultDirectoryFilters); setFilters(defaultDirectoryFilters); setOffset(0); setFilterError('') }} className="mt-4 rounded-lg border bg-white/80 px-3.5 py-2 text-sm font-semibold">Clear filters</button>
            </section>
          )}

          {saveError && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{saveError}</p>}
          {saveSuccess && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{saveSuccess}</p>}

          {sentRequests.length > 0 && (
            <section className="glass-panel rounded-2xl border p-5 space-y-3" aria-label="Sent project requests">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-foreground">Sent Project Requests ({sentRequests.length})</h2>
                <span className="text-xs text-muted-foreground">Pending invitations do not grant project access until accepted</span>
              </div>
              {sentRequests.map((req) => {
                const isActive = req.status === 'PENDING' || req.status === 'NEGOTIATING'
                const latestOffer = req.latest_offer
                const canAcceptFreelancerOffer =
                  isActive && latestOffer && latestOffer.sender_id === req.freelancer_id && latestOffer.decision_status === 'PENDING'
                const canConfirmEngagement =
                  isActive && latestOffer && latestOffer.decision_status === 'ACCEPTED'
                return (
                  <div key={req.request_id} className="rounded-xl border border-border/70 bg-white/80 p-4 text-xs space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-foreground">{req.freelancer_name || 'Freelancer'}</span>
                        <span className="ml-2 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-900">
                          {req.status === 'PENDING' ? 'Awaiting response' : req.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Link
                          href={getClientProposalResumeTarget({
                            request_id: req.request_id,
                            session_id: req.session_id,
                            status: req.status,
                            offers: req.latest_offer ? [req.latest_offer] : [],
                          } as Parameters<typeof getClientProposalResumeTarget>[0]).path}
                          className="rounded-lg bg-emerald-800 px-3 py-1 font-semibold text-white hover:bg-emerald-900"
                        >
                          Open Proposal Workspace →
                        </Link>
                        <button
                          type="button"
                          onClick={() => void handleOpenRequestChat(req.request_id)}
                          className="rounded-lg border px-2.5 py-1 font-semibold hover:bg-secondary"
                        >
                          {activeChatRequestId === req.request_id ? 'Hide Request Chat' : 'Request Chat'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveMeetingRequestId(activeMeetingRequestId === req.request_id ? null : req.request_id)}
                          className="rounded-lg border px-2.5 py-1 font-semibold hover:bg-secondary"
                        >
                          {activeMeetingRequestId === req.request_id ? 'Hide Meetings' : 'Meetings'}
                        </button>
                        {req.status === 'READY_FOR_AGREEMENT' && (
                          <Link
                            href={`/dashboard/project-requests/${encodeURIComponent(req.request_id)}/agreement`}
                            className="rounded-lg bg-emerald-700 px-3 py-1 font-semibold text-white hover:bg-emerald-800"
                          >
                            Generate Project Agreement →
                          </Link>
                        )}
                        {isActive && (
                          <button
                            type="button"
                            onClick={() => setCounterRequestId(counterRequestId === req.request_id ? null : req.request_id)}
                            className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 font-semibold text-sky-900 hover:bg-sky-100"
                          >
                            Counter-Offer
                          </button>
                        )}
                        {isActive && (
                          <button
                            type="button"
                            disabled={requestBusyId === req.request_id}
                            onClick={() => void handleWithdraw(req.request_id)}
                            className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 font-semibold text-rose-900 hover:bg-rose-100"
                          >
                            Withdraw Request
                          </button>
                        )}
                      </div>
                    </div>

                    {latestOffer && (
                      <div className="rounded-lg border border-sky-200/70 bg-sky-50/50 p-3 space-y-1.5">
                        <p className="font-semibold text-foreground">
                          Latest Offer v{latestOffer.version} ({latestOffer.decision_status}) · {latestOffer.currency} {latestOffer.proposed_budget.toLocaleString()} · {latestOffer.proposed_duration} {latestOffer.proposed_duration_unit}
                        </p>
                        <p className="text-muted-foreground">{latestOffer.message}</p>
                        {canAcceptFreelancerOffer && (
                          <div className="flex gap-2 pt-1">
                            <button
                              type="button"
                              disabled={requestBusyId === req.request_id}
                              onClick={() => void handleClientOfferDecision(req.request_id, latestOffer.offer_id, 'REJECTED')}
                              className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 font-semibold text-rose-900"
                            >
                              Reject Offer
                            </button>
                            <button
                              type="button"
                              disabled={requestBusyId === req.request_id}
                              onClick={() => void handleClientOfferDecision(req.request_id, latestOffer.offer_id, 'ACCEPTED')}
                              className="rounded-lg bg-brand px-3 py-1 font-semibold text-brand-foreground"
                            >
                              Accept Offer
                            </button>
                          </div>
                        )}
                        {canConfirmEngagement && (
                          <button
                            type="button"
                            disabled={requestBusyId === req.request_id}
                            onClick={() => void handleConfirmEngagement(req.request_id)}
                            className="mt-1 rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800"
                          >
                            Confirm Engagement &amp; Grant Project Access
                          </button>
                        )}
                      </div>
                    )}

                    {counterRequestId === req.request_id && (
                      <div className="grid gap-2 rounded-lg border bg-white p-3 md:grid-cols-4">
                        <input
                          type="number"
                          min={1}
                          value={counterBudget}
                          onChange={(e) => setCounterBudget(e.target.value)}
                          placeholder="Budget (INR)"
                          className="h-8 rounded-lg border px-2.5 text-xs"
                        />
                        <input
                          type="number"
                          min={1}
                          value={counterDuration}
                          onChange={(e) => setCounterDuration(e.target.value)}
                          placeholder="Days"
                          className="h-8 rounded-lg border px-2.5 text-xs"
                        />
                        <input
                          type="text"
                          value={counterMessage}
                          onChange={(e) => setCounterMessage(e.target.value)}
                          placeholder="Offer message"
                          className="h-8 rounded-lg border px-2.5 text-xs md:col-span-2"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSubmitClientCounter(req.request_id)}
                          className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-brand-foreground md:col-span-4"
                        >
                          Send Client Counter-Offer
                        </button>
                      </div>
                    )}

                    {activeChatRequestId === req.request_id && (
                      <div className="space-y-2 rounded-lg border bg-slate-50/70 p-3">
                        <div className="max-h-40 space-y-1.5 overflow-y-auto">
                          {chatMessages.length === 0 ? (
                            <p className="text-[11px] text-muted-foreground">No request messages yet.</p>
                          ) : (
                            chatMessages.map((m) => (
                              <p key={m.id} className="text-[11px]">
                                <strong>{m.sender_name}:</strong> {m.content}
                              </p>
                            ))
                          )}
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={chatDraft}
                            onChange={(e) => setChatDraft(e.target.value)}
                            placeholder="Reply to freelancer..."
                            className="h-8 flex-1 rounded-lg border bg-white px-2.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSendClientChat(req.request_id)}
                            className="rounded-lg bg-brand px-3 text-xs font-semibold text-brand-foreground"
                          >
                            Send
                          </button>
                        </div>
                      </div>
                    )}

                    {activeMeetingRequestId === req.request_id && (
                      <div className="pt-2">
                        <RequestMeetingsPanel requestId={req.request_id} />
                      </div>
                    )}
                  </div>
                )
              })}
            </section>
          )}

          {confirming && <section role="region" aria-label="Confirm project request" className="glass-panel space-y-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-4">
              <div>
                <p className="font-semibold text-amber-950">
                  {assignedIds.length > 0 && selectedIds.length === 0 ? 'Confirm project access removal' : 'Send Project Request'}
                </p>
                <p className="mt-1 text-sm text-amber-950/80">
                  {assignedIds.length > 0 && selectedIds.length === 0
                    ? 'The removed freelancer will lose assigned project access immediately.'
                    : 'This sends a project request to the selected freelancer. They will only receive Assigned Projects access after accepting.'}
                </p>
              </div>
              {!(assignedIds.length > 0 && selectedIds.length === 0) && (
                <div className="grid gap-2.5 md:grid-cols-4">
                  <input
                    type="number"
                    min={1}
                    value={reqBudget}
                    onChange={(e) => setReqBudget(e.target.value)}
                    placeholder="Stated budget (optional)"
                    className="h-9 rounded-lg border bg-white px-3 text-xs"
                  />
                  <input
                    type="text"
                    maxLength={8}
                    value={reqCurrency}
                    onChange={(e) => setReqCurrency(e.target.value)}
                    placeholder="Currency (INR)"
                    className="h-9 rounded-lg border bg-white px-3 text-xs uppercase"
                  />
                  <input
                    type="number"
                    min={1}
                    value={reqDuration}
                    onChange={(e) => setReqDuration(e.target.value)}
                    placeholder="Target duration (optional)"
                    className="h-9 rounded-lg border bg-white px-3 text-xs"
                  />
                  <select
                    value={reqDurationUnit}
                    onChange={(e) => setReqDurationUnit(e.target.value as 'days' | 'weeks' | 'months')}
                    className="h-9 rounded-lg border bg-white px-2.5 text-xs"
                  >
                    <option value="days">days</option>
                    <option value="weeks">weeks</option>
                    <option value="months">months</option>
                  </select>
                  <input
                    type="text"
                    value={reqCategory}
                    onChange={(e) => setReqCategory(e.target.value)}
                    placeholder="Category (e.g., E-Commerce)"
                    className="h-9 rounded-lg border bg-white px-3 text-xs md:col-span-2"
                  />
                  <input
                    type="text"
                    value={reqMessage}
                    onChange={(e) => setReqMessage(e.target.value)}
                    placeholder="Message to freelancer..."
                    className="h-9 rounded-lg border bg-white px-3 text-xs md:col-span-2"
                  />
                  <select
                    value={reqPaymentType}
                    onChange={(e) => setReqPaymentType(e.target.value as 'FIXED' | 'MILESTONE' | 'HOURLY' | 'RETAINER')}
                    className="h-9 rounded-lg border bg-white px-2.5 text-xs"
                  >
                    <option value="MILESTONE">Milestone payment</option>
                    <option value="FIXED">Fixed price</option>
                    <option value="HOURLY">Hourly</option>
                    <option value="RETAINER">Retainer</option>
                  </select>
                  <input
                    type="text"
                    value={reqAdvanceTerms}
                    onChange={(e) => setReqAdvanceTerms(e.target.value)}
                    placeholder="Advance terms (e.g., 40% upfront)"
                    className="h-9 rounded-lg border bg-white px-3 text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={reqRevisionRounds}
                    onChange={(e) => setReqRevisionRounds(e.target.value)}
                    placeholder="Revision rounds"
                    className="h-9 rounded-lg border bg-white px-3 text-xs"
                  />
                  <input
                    type="text"
                    value={reqConditionsNote}
                    onChange={(e) => setReqConditionsNote(e.target.value)}
                    placeholder="Communication, IP, or working conditions..."
                    className="h-9 rounded-lg border bg-white px-3 text-xs"
                  />
                </div>
              )}
            <div className="flex items-center justify-end gap-2">
              <button type="button" disabled={saving} onClick={() => setConfirming(false)} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-950 disabled:opacity-50">Cancel</button>
              <button type="button" disabled={saving} onClick={() => void saveAssignments()} className="inline-flex items-center gap-2 rounded-lg bg-amber-900 px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}{saving ? 'Sending…' : assignedIds.length > 0 && selectedIds.length === 0 ? 'Confirm removal' : 'Submit Project Proposal'}</button>
            </div>
          </section>}

          <footer className="sticky bottom-2 z-10 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/80 bg-white/95 p-3 shadow-xl backdrop-blur-xl sm:bottom-3 sm:gap-3 sm:p-4">
            <div><p className="text-sm font-semibold">{selectedIds.length > 1 ? `${selectedIds.length} existing freelancers selected` : `${selectedIds.length} of 1 freelancer selected`}</p><p className="mt-0.5 text-xs text-muted-foreground">{assignedIds.length > 0 && selectedIds.length === 0 ? 'Confirm to revoke current freelancer access.' : 'Sending a work proposal invites the freelancer without granting immediate project access.'}</p></div>
            <button
              type="button"
              disabled={contextLoading || !assignments || saving || !changed || invalidSelectionCount}
              onClick={() => {
                if (assignedIds.length > 0 && selectedIds.length === 0) {
                  setConfirming(true)
                  setSaveError('')
                  setSaveSuccess('')
                } else {
                  void startUnifiedProposal()
                }
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:-translate-y-0.5 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}
              {assignedIds.length > 0 && selectedIds.length === 0 ? 'Review removal' : 'Send Work Proposal'}
            </button>
          </footer>
        </>
      )}

    </main>
  )
}
