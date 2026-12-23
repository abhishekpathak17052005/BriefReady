import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Info,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  UserCheck,
  XCircle,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { MilestoneProposalPanel } from '@/components/app/milestone-proposal-panel'
import { RequestMeetingsPanel } from '@/components/app/request-meetings-panel'
import { parseServerDate } from '@/lib/utils'
import {
  changeFreelancerForRequest,
  decideProjectRequestOffer,
  getFreelancerPublicProfile,
  getProjectRequest,
  getProposalResumeState,
  listProjectRequestMessages,
  markProjectRequestMessagesRead,
  notifyProjectRequestsUpdated,
  saveProposalDraft,
  sendProjectRequestMessage,
  submitProjectRequestOffer,
  submitProposalDraft,
  updateProposalWorkflowState,
  withdrawProjectRequest,
  type FreelancerProfile,
  type ProjectRequestDetail,
  type ProjectRequestMessage,
  type ProjectRequestOffer,
  type ProposalDraftPayload,
  type ProposalSectionStep,
  type ProposalWorkflowStateResponse,
  type ProposalWorkflowStep,
} from '@/lib/clarification-api'
import {
  formatWorkflowStatusBadge,
  getAllowedStepsForStatus,
  getClientProposalResumeTarget,
} from '@/lib/proposal-resume'
import { cameFromMyProjects, clearMyProjectsReturn, projectBackHref } from '@/lib/project-navigation'

type SaveIndicator = 'idle' | 'saving' | 'saved' | 'error'
type SecondaryTab = 'chat' | 'meetings' | 'context'
type ContextSubTab = 'brief' | 'feasibility' | 'freelancer' | 'history'

const WORKFLOW_STEPS: Array<{ key: ProposalWorkflowStep; label: string; short: string }> = [
  { key: 'proposal_details', label: 'Proposal Details', short: 'Details' },
  { key: 'review_proposal', label: 'Review Proposal', short: 'Review' },
  { key: 'freelancer_response', label: 'Freelancer Response', short: 'Response' },
  { key: 'negotiation', label: 'Negotiation', short: 'Negotiate' },
  { key: 'final_terms', label: 'Final Terms', short: 'Final Terms' },
]

const PROPOSAL_SECTIONS: Array<{ key: ProposalSectionStep; label: string; required: boolean }> = [
  { key: 'scope', label: '1. Project Scope', required: true },
  { key: 'budget', label: '2. Budget & Payment', required: true },
  { key: 'timeline', label: '3. Timeline', required: true },
  { key: 'conditions', label: '4. Additional Conditions', required: false },
]

function formatCurrency(amount: number | null | undefined, currency?: string | null) {
  if (typeof amount !== 'number' || Number.isNaN(amount)) return 'Not specified'
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: currency || 'INR',
      maximumFractionDigits: 0,
    }).format(amount)
  } catch {
    return `${currency || 'INR'} ${amount.toLocaleString()}`
  }
}

function formatDateTime(value?: string | null) {
  if (!value) return 'Just now'
  const date = parseServerDate(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function ClientProposalWorkspace() {
  const { sessionId = '', proposalId = '' } = useParams<{
    sessionId: string
    proposalId: string
  }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()

  const [detail, setDetail] = useState<ProjectRequestDetail | null>(null)
  const [workflow, setWorkflow] = useState<ProposalWorkflowStateResponse | null>(null)
  const [freelancerProfile, setFreelancerProfile] = useState<FreelancerProfile | null>(null)
  const [messages, setMessages] = useState<ProjectRequestMessage[]>([])
  const [unreadCount, setUnreadCount] = useState(0)

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [welcomeBackVisible, setWelcomeBackVisible] = useState(false)

  // Draft form state (authoritatively hydrated from backend proposal_draft)
  const [draft, setDraft] = useState<ProposalDraftPayload>({
    currency: 'INR',
    payment_type: 'FIXED',
    duration_unit: 'days',
    scope_reviewed: false,
  })
  const [draftVersion, setDraftVersion] = useState<number>(1)
  const [isDirty, setIsDirty] = useState(false)
  const [saveState, setSaveState] = useState<SaveIndicator>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [submittingProposal, setSubmittingProposal] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)

  // Secondary panel & negotiation state
  const [secondaryTab, setSecondaryTab] = useState<SecondaryTab>('chat')
  const [contextTab, setContextTab] = useState<ContextSubTab>('brief')
  const [chatInput, setChatInput] = useState('')
  const [sendingChat, setSendingChat] = useState(false)

  const [showCounterForm, setShowCounterForm] = useState(false)
  const [counterBudget, setCounterBudget] = useState('')
  const [counterCurrency, setCounterCurrency] = useState('INR')
  const [counterDuration, setCounterDuration] = useState('')
  const [counterUnit, setCounterUnit] = useState<'days' | 'weeks' | 'months'>('days')
  const [counterCompletionDate, setCounterCompletionDate] = useState('')
  const [counterMessage, setCounterMessage] = useState('')
  const [decidingOffer, setDecidingOffer] = useState(false)
  const [confirmWithdraw, setConfirmWithdraw] = useState(false)
  const [withdrawReason, setWithdrawReason] = useState('')

  const autosaveTimerRef = useRef<number | null>(null)
  const latestDraftRef = useRef<ProposalDraftPayload>(draft)
  const latestVersionRef = useRef<number>(draftVersion)
  latestDraftRef.current = draft
  latestVersionRef.current = draftVersion

  const activeStepParam = searchParams.get('step') as ProposalWorkflowStep | null
  const activeSectionParam = searchParams.get('section') as ProposalSectionStep | null

  const loadWorkspace = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!proposalId) return
      if (!options?.silent) setLoading(true)
      setLoadError(null)
      try {
        // Fetch authoritative workflow + request detail in parallel
        const [wfState, reqDetail, msgList] = await Promise.all([
          getProposalResumeState(proposalId),
          getProjectRequest(proposalId),
          listProjectRequestMessages(proposalId).catch(() => ({
            request_id: proposalId,
            items: [] as ProjectRequestMessage[],
            unread_count: 0,
          })),
        ])

        setWorkflow(wfState)
        setDetail(reqDetail)
        setDraftVersion(wfState.version)
        setMessages(msgList.items)
        setUnreadCount(msgList.unread_count)

        const hydratedDraft: ProposalDraftPayload = {
          currency: 'INR',
          payment_type: 'FIXED',
          duration_unit: 'days',
          scope_reviewed: false,
          ...(reqDetail.proposal_draft ?? {}),
          ...(wfState.proposal_draft ?? {}),
        }
        setDraft(hydratedDraft)
        setIsDirty(false)

        const isTerminalOrExecuted = ['WITHDRAWN', 'REJECTED', 'EXPIRED', 'ACCEPTED'].includes(reqDetail.status)
        if (!isTerminalOrExecuted && (reqDetail.last_saved_at || reqDetail.status !== 'DRAFT')) {
          setWelcomeBackVisible(true)
        } else {
          setWelcomeBackVisible(false)
        }

        // Pre-fill counter form from latest offer if negotiating
        const latestOffer = reqDetail.offers?.[0]
        if (latestOffer) {
          setCounterBudget(String(latestOffer.proposed_budget))
          setCounterCurrency(latestOffer.currency)
          setCounterDuration(String(latestOffer.proposed_duration))
          setCounterUnit(latestOffer.proposed_duration_unit)
          setCounterCompletionDate(latestOffer.proposed_completion_date || '')
        }

        // Resolve canonical step from backend if URL has no step or invalid step
        const resume = getClientProposalResumeTarget(wfState)
        if (
          wfState.status === 'ACCEPTED' &&
          wfState.agreement_id &&
          !searchParams.get('stay')
        ) {
          // Terminal accepted with agreement: keep user on final_terms or let them click through
        }

        const allowed = getAllowedStepsForStatus(reqDetail.status)
        const requestedStep = searchParams.get('step') as ProposalWorkflowStep | null
        if (!requestedStep || !allowed.includes(requestedStep)) {
          const nextParams = new URLSearchParams(searchParams)
          nextParams.set('step', resume.step === 'agreement' ? 'final_terms' : resume.step)
          if (resume.section && resume.step === 'proposal_details') {
            nextParams.set('section', resume.section)
          } else {
            nextParams.delete('section')
          }
          setSearchParams(nextParams, { replace: true })
        } else if (
          requestedStep === 'proposal_details' &&
          !searchParams.get('section') &&
          resume.section
        ) {
          const nextParams = new URLSearchParams(searchParams)
          nextParams.set('section', resume.section)
          setSearchParams(nextParams, { replace: true })
        }

        // Load freelancer profile in background for contextual header/card
        getFreelancerPublicProfile(reqDetail.freelancer_id)
          .then((prof) => setFreelancerProfile(prof))
          .catch(() => {})
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Unable to load proposal workspace.')
      } finally {
        setLoading(false)
      }
    },
    [proposalId, searchParams, setSearchParams],
  )

  useEffect(() => {
    void loadWorkspace()
  }, [proposalId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Warn about unsaved changes only when unsaved changes actually exist
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty && detail?.status === 'DRAFT') {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [isDirty, detail?.status])

  const persistDraftNow = useCallback(
    async (overrideDraft?: ProposalDraftPayload) => {
      if (!proposalId || detail?.status !== 'DRAFT') return null
      setSaveState('saving')
      setSaveError(null)
      try {
        const payload: ProposalDraftPayload = {
          ...(overrideDraft ?? latestDraftRef.current),
          expected_version: latestVersionRef.current,
        }
        const updatedWf = await saveProposalDraft(proposalId, payload)
        setWorkflow(updatedWf)
        setDraftVersion(updatedWf.version)
        latestVersionRef.current = updatedWf.version
        setIsDirty(false)
        setSaveState('saved')
        notifyProjectRequestsUpdated()
        return updatedWf
      } catch (err) {
        setSaveState('error')
        setSaveError(err instanceof Error ? err.message : 'Could not save draft.')
        return null
      }
    },
    [detail?.status, proposalId],
  )

  const scheduleAutosave = useCallback(
    (nextDraft: ProposalDraftPayload) => {
      setDraft(nextDraft)
      setIsDirty(true)
      setSaveState('idle')
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current)
      }
      autosaveTimerRef.current = window.setTimeout(() => {
        void persistDraftNow(nextDraft)
      }, 650)
    },
    [persistDraftNow],
  )

  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current)
      }
    }
  }, [])

  const currentStep: ProposalWorkflowStep = useMemo(() => {
    if (activeStepParam) return activeStepParam
    return workflow?.current_step || 'proposal_details'
  }, [activeStepParam, workflow?.current_step])

  const currentSection: ProposalSectionStep = useMemo(() => {
    if (activeSectionParam && ['scope', 'budget', 'timeline', 'conditions'].includes(activeSectionParam)) {
      return activeSectionParam
    }
    if (workflow?.active_section && ['scope', 'budget', 'timeline', 'conditions'].includes(workflow.active_section)) {
      return workflow.active_section
    }
    return workflow?.first_incomplete_section || 'scope'
  }, [activeSectionParam, workflow?.active_section, workflow?.first_incomplete_section])

  const navigateStep = async (step: ProposalWorkflowStep, section?: ProposalSectionStep) => {
    setActionError(null)
    if (detail?.status === 'DRAFT' && isDirty) {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current)
      await persistDraftNow()
    }
    try {
      const updatedWf = await updateProposalWorkflowState(proposalId, {
        current_step: step,
        active_section: section ?? (step === 'review_proposal' ? 'review' : undefined),
        mark_visited: true,
      })
      setWorkflow(updatedWf)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Complete required fields before advancing.')
      return
    }
    const next = new URLSearchParams(searchParams)
    next.set('step', step)
    if (step === 'proposal_details' && section) {
      next.set('section', section)
    } else {
      next.delete('section')
    }
    setSearchParams(next, { replace: false })
  }

  const navigateSection = async (section: ProposalSectionStep) => {
    setActionError(null)
    const nextDraft = {
      ...latestDraftRef.current,
      selected_section: section,
    }
    setDraft(nextDraft)
    if (detail?.status === 'DRAFT') {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current)
      await persistDraftNow(nextDraft)
    }
    const next = new URLSearchParams(searchParams)
    next.set('step', section === 'review' ? 'review_proposal' : 'proposal_details')
    if (section !== 'review') next.set('section', section)
    else next.delete('section')
    setSearchParams(next, { replace: false })
  }

  const handleSubmitProposal = async () => {
    if (submittingProposal || !detail) return
    setActionError(null)
    setActionSuccess(null)
    setSubmittingProposal(true)
    try {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current)
      if (isDirty) {
        const saved = await persistDraftNow()
        if (!saved) {
          setSubmittingProposal(false)
          return
        }
      }
      const submitted = await submitProposalDraft(proposalId)
      setDetail(submitted)
      const wfState = await getProposalResumeState(proposalId)
      setWorkflow(wfState)
      notifyProjectRequestsUpdated()
      setActionSuccess('Proposal submitted to freelancer. You can chat or schedule a meeting while awaiting response.')
      const next = new URLSearchParams(searchParams)
      next.set('step', 'freelancer_response')
      next.delete('section')
      setSearchParams(next, { replace: true })
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to submit proposal.')
    } finally {
      setSubmittingProposal(false)
    }
  }

  const handleSendChat = async () => {
    if (!chatInput.trim() || sendingChat || !proposalId) return
    setSendingChat(true)
    setActionError(null)
    try {
      const msg = await sendProjectRequestMessage(
        proposalId,
        chatInput.trim(),
        `req-chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      )
      setMessages((prev) => [...prev, msg])
      setChatInput('')
      await markProjectRequestMessagesRead(proposalId).catch(() => {})
      setUnreadCount(0)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not send message.')
    } finally {
      setSendingChat(false)
    }
  }

  const handleAcceptCounterOffer = async (offer: ProjectRequestOffer) => {
    if (decidingOffer) return
    setDecidingOffer(true)
    setActionError(null)
    setActionSuccess(null)
    try {
      await decideProjectRequestOffer(proposalId, offer.offer_id, 'ACCEPTED')
      notifyProjectRequestsUpdated()
      await loadWorkspace({ silent: true })
      setActionSuccess(`Offer v${offer.version} accepted. Terms are now Ready for Agreement.`)
      const next = new URLSearchParams(searchParams)
      next.set('step', 'final_terms')
      setSearchParams(next, { replace: true })
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to accept offer.')
    } finally {
      setDecidingOffer(false)
    }
  }

  const handleRejectCounterOffer = async (offer: ProjectRequestOffer) => {
    if (decidingOffer) return
    setDecidingOffer(true)
    setActionError(null)
    setActionSuccess(null)
    try {
      await decideProjectRequestOffer(
        proposalId,
        offer.offer_id,
        'REJECTED',
        'Declined by client during negotiation.',
      )
      notifyProjectRequestsUpdated()
      await loadWorkspace({ silent: true })
      setShowCounterForm(true)
      setActionSuccess(
        `Offer v${offer.version} declined. The project request remains open so you can send a revised counter-offer or chat.`,
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to decline offer.')
    } finally {
      setDecidingOffer(false)
    }
  }

  const handleSubmitCounterOffer = async () => {
    if (decidingOffer) return
    const budgetNum = Number(counterBudget)
    const durNum = Number(counterDuration)
    if (!Number.isFinite(budgetNum) || budgetNum <= 0) {
      setActionError('Enter a valid positive counter-offer budget.')
      return
    }
    if (!Number.isFinite(durNum) || durNum < 1) {
      setActionError('Enter a valid positive duration.')
      return
    }
    if (!counterMessage.trim() || counterMessage.trim().length < 2) {
      setActionError('Add a short explanation message for your counter-offer.')
      return
    }
    setDecidingOffer(true)
    setActionError(null)
    setActionSuccess(null)
    try {
      await submitProjectRequestOffer(proposalId, {
        proposed_budget: budgetNum,
        currency: counterCurrency,
        proposed_duration: durNum,
        proposed_duration_unit: counterUnit,
        proposed_completion_date: counterCompletionDate.trim() || null,
        message: counterMessage.trim(),
      })
      setCounterMessage('')
      setShowCounterForm(false)
      notifyProjectRequestsUpdated()
      await loadWorkspace({ silent: true })
      setActionSuccess('Counter-offer sent to freelancer.')
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to submit counter-offer.')
    } finally {
      setDecidingOffer(false)
    }
  }

  const handleWithdrawRequest = async () => {
    if (decidingOffer) return
    setDecidingOffer(true)
    setActionError(null)
    try {
      await withdrawProjectRequest(proposalId, withdrawReason.trim() || undefined)
      notifyProjectRequestsUpdated()
      setConfirmWithdraw(false)
      await loadWorkspace({ silent: true })
      const next = new URLSearchParams(searchParams)
      next.set('step', 'summary')
      setSearchParams(next, { replace: true })
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to withdraw project request.')
    } finally {
      setDecidingOffer(false)
    }
  }

  const handleChangeFreelancer = async () => {
    if (decidingOffer || !detail) return
    setDecidingOffer(true)
    setActionError(null)
    try {
      await changeFreelancerForRequest(
        proposalId,
        'Client opted to select another freelancer after reaching the counter-offer limit.',
      )
      notifyProjectRequestsUpdated()
      navigate(
        `/dashboard/clarification-sessions/${encodeURIComponent(detail.session_id)}/assign?reuse_request_id=${encodeURIComponent(proposalId)}`,
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to switch freelancer.')
    } finally {
      setDecidingOffer(false)
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10">
        <div className="flex items-center gap-3 rounded-2xl border border-primary/10 bg-card p-6 shadow-sm">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          <p className="text-sm font-medium text-foreground">
            Restoring your saved proposal and negotiation state...
          </p>
        </div>
      </div>
    )
  }

  if (loadError || !detail || !workflow) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <div className="rounded-2xl border border-destructive bg-card p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 text-destructive" />
            <div className="space-y-3">
              <h1 className="text-lg font-semibold text-foreground">
                Could not load proposal workspace
              </h1>
              <p className="text-sm text-muted-foreground">
                {loadError || 'The requested proposal could not be found.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void loadWorkspace()}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </button>
                <Link
                  href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/assign-freelancers`}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Freelancer Selection
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const allowedSteps = getAllowedStepsForStatus(detail.status)
  const statusBadge = formatWorkflowStatusBadge(workflow.workflow_status)
  const latestOffer = detail.offers?.[0] ?? null
  const previousOffer = detail.offers && detail.offers.length > 1 ? detail.offers[1] : null
  const hasPendingFreelancerCounter =
    detail.status === 'NEGOTIATING' &&
    latestOffer !== null &&
    latestOffer.sender_role === 'FREELANCER' &&
    latestOffer.decision_status === 'PENDING'

  const freelancerInitials = (detail.freelancer_name || 'F')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('')

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
      {/* Breadcrumb + Top Header */}
      <div className="rounded-2xl border border-primary/10 bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={`/dashboard/clarification-sessions/${encodeURIComponent(detail.session_id)}/assign-freelancers`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Freelancers
            </Link>
            <Link
              href={projectBackHref(detail.session_id, '/dashboard')}
              onClick={clearMyProjectsReturn}
              className="text-xs font-medium text-muted-foreground hover:text-primary"
            >
              {cameFromMyProjects(detail.session_id) ? 'My Projects' : 'Dashboard'}
            </Link>
          </div>

          {/* Save status indicator */}
          <div className="flex items-center gap-3 text-xs">
            {detail.status === 'DRAFT' && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-1 font-medium text-foreground">
                {saveState === 'saving' && (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin text-primary" />
                    Saving...
                  </>
                )}
                {saveState === 'saved' && (
                  <>
                    <CheckCircle2 className="h-3 w-3 text-success" />
                    Saved
                  </>
                )}
                {saveState === 'error' && (
                  <>
                    <AlertCircle className="h-3 w-3 text-destructive" />
                    <span className="text-destructive">Couldn&apos;t save</span>
                    <button
                      type="button"
                      onClick={() => void persistDraftNow()}
                      className="underline hover:text-destructive"
                    >
                      Retry
                    </button>
                  </>
                )}
                {saveState === 'idle' && (
                  <>
                    <Clock className="h-3 w-3 text-muted-foreground" />
                    {isDirty ? 'Unsaved edits' : `Saved ${formatDateTime(workflow.last_saved_at)}`}
                  </>
                )}
              </span>
            )}
            <span className="text-muted-foreground">
              Updated {formatDateTime(detail.updated_at)}
            </span>
          </div>
        </div>

        <div className="mt-4 flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="flex items-start gap-3.5">
            {freelancerProfile?.photo_url ? (
              <img
                src={freelancerProfile.photo_url}
                alt={detail.freelancer_name || 'Freelancer'}
                className="h-12 w-12 rounded-xl object-cover ring-1 ring-ring/10"
              />
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground">
                {freelancerInitials || 'FR'}
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight text-foreground">
                  {detail.project_title}
                </h1>
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    statusBadge.tone === 'emerald'
                      ? 'bg-success-soft text-success ring-1 ring-success/20'
                      : statusBadge.tone === 'amber'
                        ? 'bg-warning-soft text-warning-foreground ring-1 ring-warning/20'
                        : statusBadge.tone === 'rose'
                          ? 'bg-destructive-soft text-destructive ring-1 ring-destructive/20'
                          : 'bg-muted text-foreground ring-1 ring-input'
                  }`}
                >
                  {statusBadge.label}
                </span>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Proposal with <span className="font-medium text-foreground">{detail.freelancer_name}</span>
                {freelancerProfile?.headline ? ` · ${freelancerProfile.headline}` : ''}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-primary/10 bg-accent/50 px-3.5 py-2.5 text-xs">
            <p className="font-semibold text-accent-foreground">Next Action</p>
            <p className="mt-0.5 text-primary">{workflow.next_action}</p>
          </div>
        </div>

        {/* Workflow Stepper */}
        <nav aria-label="Proposal workflow steps" className="mt-5 border-t border-border pt-4">
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {WORKFLOW_STEPS.map((step, idx) => {
              const isCurrent = currentStep === step.key
              const isCompleted = Boolean(workflow.completion_state?.[step.key])
              const isUnlocked = allowedSteps.includes(step.key)
              return (
                <li key={step.key}>
                  <button
                    type="button"
                    disabled={!isUnlocked}
                    onClick={() => void navigateStep(step.key)}
                    className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                      isCurrent
                        ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                        : isCompleted
                          ? 'border-border bg-accent/70 text-accent-foreground hover:bg-accent/70'
                          : isUnlocked
                            ? 'border-border bg-card text-foreground hover:bg-muted'
                            : 'cursor-not-allowed border-border bg-muted text-muted-foreground'
                    }`}
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                        isCurrent
                          ? 'bg-card text-accent-foreground'
                          : isCompleted
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {isCompleted && !isCurrent ? <Check className="h-3 w-3" /> : idx + 1}
                    </span>
                    <span className="truncate font-medium">{step.label}</span>
                  </button>
                </li>
              )
            })}
          </ol>
        </nav>
      </div>

      {/* Welcome back banner */}
      {welcomeBackVisible && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-accent px-4 py-2.5 text-xs text-accent-foreground">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-primary" />
            <span>
              <strong>Welcome back.</strong>{' '}
              {detail.status === 'DRAFT'
                ? 'Your proposal draft is saved. Continue where you left off.'
                : 'Continue reviewing your active proposal.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setWelcomeBackVisible(false)}
            className="shrink-0 font-medium text-primary underline hover:text-accent-foreground"
          >
            Dismiss
          </button>
        </div>
      )}

      {saveError && (
        <div className="flex items-center gap-2 rounded-xl border border-destructive bg-destructive-soft px-4 py-2.5 text-xs text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}
      {actionError && (
        <div className="flex items-center gap-2 rounded-xl border border-destructive bg-destructive-soft px-4 py-2.5 text-xs text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}
      {actionSuccess && (
        <div className="flex items-center gap-2 rounded-xl border border-border bg-accent px-4 py-2.5 text-xs text-accent-foreground">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* Main 2-column continuous workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Primary Workflow Column */}
        <div className="space-y-5 lg:col-span-7 xl:col-span-8">
          {/* STEP 1: PROPOSAL DETAILS */}
          {currentStep === 'proposal_details' && (
            <div className="rounded-2xl border border-primary/10 bg-card p-5 shadow-sm">
              {/* Section Sub-Nav */}
              <div className="flex flex-wrap gap-2 border-b border-border pb-4">
                {PROPOSAL_SECTIONS.map((sec) => {
                  const isSecActive = currentSection === sec.key
                  const isSecDone = Boolean(workflow.completion_state?.[sec.key])
                  return (
                    <button
                      key={sec.key}
                      type="button"
                      onClick={() => void navigateSection(sec.key)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                        isSecActive
                          ? 'bg-primary text-primary-foreground'
                          : isSecDone
                            ? 'bg-accent text-accent-foreground hover:bg-accent'
                            : 'bg-muted text-foreground hover:bg-muted'
                      }`}
                    >
                      {isSecDone && <Check className="h-3 w-3" />}
                      {sec.label}
                    </button>
                  )
                })}
              </div>

              {detail.status !== 'DRAFT' && (
                <div className="mt-4 rounded-xl border border-warning bg-warning-soft px-3.5 py-2.5 text-xs text-warning-foreground">
                  This proposal has already been submitted. You are viewing the original scope &amp; draft details.
                </div>
              )}

              {/* Section 1: Project Scope */}
              {currentSection === 'scope' && (
                <div className="mt-5 space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">
                      Step 1 — Project Scope
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Pre-populated from your approved project brief. Confirm that the scope is accurate before setting commercial terms.
                    </p>
                  </div>

                  {!detail.feasibility_is_current && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-warning bg-warning-soft p-3 text-xs text-warning-foreground">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-semibold">Feasibility report may need reassessment</p>
                        <p className="mt-0.5">
                          Project scope changed after the last feasibility report.{' '}
                          <Link
                            href={`/dashboard/clarification-sessions/${encodeURIComponent(detail.session_id)}/feasibility`}
                            className="font-semibold underline"
                          >
                            Refresh feasibility report
                          </Link>
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl border border-border bg-muted/70 p-4 text-sm text-foreground">
                    <p className="text-xs font-semibold text-muted-foreground">
                      Project Description
                    </p>
                    <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed">
                      {detail.project_description}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-border p-3.5">
                      <p className="text-xs font-semibold text-foreground">
                        Confirmed Requirements ({detail.scope.confirmed_requirements.length})
                      </p>
                      <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                        {detail.scope.confirmed_requirements.slice(0, 6).map((req, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <Check className="mt-0.5 h-3 w-3 shrink-0 text-primary" />
                            <span>{String(req.title || req.text || req.requirement || 'Requirement')}</span>
                          </li>
                        ))}
                        {detail.scope.confirmed_requirements.length === 0 && (
                          <li className="text-muted-foreground">No confirmed requirements recorded.</li>
                        )}
                      </ul>
                    </div>

                    <div className="rounded-xl border border-border p-3.5">
                      <p className="text-xs font-semibold text-foreground">
                        Deliverables &amp; Tech Stack
                      </p>
                      <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                        {detail.scope.deliverables.slice(0, 5).map((item, idx) => (
                          <li key={idx}>• {item}</li>
                        ))}
                        {detail.scope.deliverables.length === 0 && (
                          <li className="text-muted-foreground">No explicit deliverables listed.</li>
                        )}
                      </ul>
                      {detail.scope.technical_stack.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1">
                          {detail.scope.technical_stack.map((tech) => (
                            <span
                              key={tech}
                              className="rounded-md bg-accent px-2 py-0.5 text-[11px] font-medium text-primary"
                            >
                              {tech}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground">
                      <input
                        type="checkbox"
                        disabled={detail.status !== 'DRAFT'}
                        checked={Boolean(draft.scope_reviewed)}
                        onChange={(e) => {
                          scheduleAutosave({
                            ...draft,
                            scope_reviewed: e.target.checked,
                            selected_section: 'scope',
                          })
                        }}
                        className="h-4 w-4 rounded border-input text-primary focus:ring-ring"
                      />
                      I have reviewed the project scope and deliverables
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        if (detail.status === 'DRAFT' && !draft.scope_reviewed) {
                          const nextDraft = { ...draft, scope_reviewed: true, selected_section: 'budget' as const }
                          setDraft(nextDraft)
                          void persistDraftNow(nextDraft).then(() => navigateSection('budget'))
                        } else {
                          void navigateSection('budget')
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
                    >
                      Save &amp; Continue to Budget
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Section 2: Budget & Payment */}
              {currentSection === 'budget' && (
                <div className="mt-5 space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">
                      Step 2 — Budget and Payment
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Set your proposed total budget and payment terms. Changes save automatically.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-foreground">
                        Proposed Total Budget *
                      </label>
                      <input
                        type="number"
                        min={1}
                        disabled={detail.status !== 'DRAFT'}
                        value={draft.budget_amount ?? ''}
                        placeholder="e.g. 85000"
                        onChange={(e) =>
                          scheduleAutosave({
                            ...draft,
                            budget_amount: e.target.value ? Number(e.target.value) : null,
                            selected_section: 'budget',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-foreground">
                        Currency *
                      </label>
                      <select
                        disabled={detail.status !== 'DRAFT'}
                        value={draft.currency || 'INR'}
                        onChange={(e) =>
                          scheduleAutosave({
                            ...draft,
                            currency: e.target.value,
                            selected_section: 'budget',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      >
                        <option value="INR">INR (₹)</option>
                        <option value="USD">USD ($)</option>
                        <option value="EUR">EUR (€)</option>
                        <option value="GBP">GBP (£)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-foreground">
                        Payment Structure
                      </label>
                      <select
                        disabled={detail.status !== 'DRAFT'}
                        value={draft.payment_type || 'FIXED'}
                        onChange={(e) =>
                          scheduleAutosave({
                            ...draft,
                            payment_type: e.target.value as ProposalDraftPayload['payment_type'],
                            selected_section: 'budget',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      >
                        <option value="FIXED">Fixed Price</option>
                        <option value="MILESTONE">Milestone Based</option>
                        <option value="HOURLY">Hourly</option>
                        <option value="RETAINER">Retainer</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-foreground">
                        Advance Payment (optional)
                      </label>
                      <input
                        type="text"
                        disabled={detail.status !== 'DRAFT'}
                        value={draft.advance_terms || ''}
                        placeholder="e.g. 40% upon agreement signature"
                        onChange={(e) =>
                          scheduleAutosave({
                            ...draft,
                            advance_terms: e.target.value,
                            selected_section: 'budget',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-foreground">
                        Milestone Payment Preferences (optional)
                      </label>
                      <textarea
                        rows={2}
                        disabled={detail.status !== 'DRAFT'}
                        value={draft.milestone_preferences || ''}
                        placeholder="e.g. 40% kickoff / 30% staging demo / 30% handover"
                        onChange={(e) =>
                          scheduleAutosave({
                            ...draft,
                            milestone_preferences: e.target.value,
                            selected_section: 'budget',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-foreground">
                        Remaining Payment Conditions (optional)
                      </label>
                      <textarea
                        rows={2}
                        disabled={detail.status !== 'DRAFT'}
                        value={draft.remaining_payment_conditions || ''}
                        placeholder="e.g. Net 7 days after acceptance checklist"
                        onChange={(e) =>
                          scheduleAutosave({
                            ...draft,
                            remaining_payment_conditions: e.target.value,
                            selected_section: 'budget',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-border pt-4">
                    <button
                      type="button"
                      onClick={() => void navigateSection('scope')}
                      className="rounded-xl border border-border px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted"
                    >
                      ← Back to Scope
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (detail.status === 'DRAFT' && (!draft.budget_amount || draft.budget_amount <= 0)) {
                          setActionError('Enter a positive proposed budget to continue.')
                          return
                        }
                        void navigateSection('timeline')
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
                    >
                      Save &amp; Continue to Timeline
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Section 3: Timeline */}
              {currentSection === 'timeline' && (
                <div className="mt-5 space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">
                      Step 3 — Timeline
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Specify your target schedule. Feasibility reference duration:{' '}
                      <span className="font-semibold text-foreground">
                        {detail.feasibility_summary?.estimated_duration || 'Not estimated'}
                      </span>{' '}
                      (advisory only — your committed timeline below governs the proposal).
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-foreground">
                        Proposed Start Date (optional)
                      </label>
                      <input
                        type="date"
                        disabled={detail.status !== 'DRAFT'}
                        value={draft.proposed_start_date || ''}
                        onChange={(e) =>
                          scheduleAutosave({
                            ...draft,
                            proposed_start_date: e.target.value,
                            selected_section: 'timeline',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-foreground">
                        Target Completion Date
                      </label>
                      <input
                        type="date"
                        disabled={detail.status !== 'DRAFT'}
                        value={draft.target_completion_date || ''}
                        onChange={(e) =>
                          scheduleAutosave({
                            ...draft,
                            target_completion_date: e.target.value,
                            selected_section: 'timeline',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-foreground">
                        Estimated Project Duration *
                      </label>
                      <input
                        type="number"
                        min={1}
                        disabled={detail.status !== 'DRAFT'}
                        value={draft.estimated_duration ?? ''}
                        placeholder="e.g. 6"
                        onChange={(e) =>
                          scheduleAutosave({
                            ...draft,
                            estimated_duration: e.target.value ? Number(e.target.value) : null,
                            selected_section: 'timeline',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-foreground">
                        Duration Unit
                      </label>
                      <select
                        disabled={detail.status !== 'DRAFT'}
                        value={draft.duration_unit || 'days'}
                        onChange={(e) =>
                          scheduleAutosave({
                            ...draft,
                            duration_unit: e.target.value as 'days' | 'weeks' | 'months',
                            selected_section: 'timeline',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      >
                        <option value="days">Days</option>
                        <option value="weeks">Weeks</option>
                        <option value="months">Months</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-foreground">
                      Milestone Dates &amp; Delivery Expectations (optional)
                    </label>
                    <textarea
                      rows={2}
                      disabled={detail.status !== 'DRAFT'}
                      value={draft.delivery_expectations || ''}
                      placeholder="e.g. Weekly staging builds every Friday, final source handover on completion"
                      onChange={(e) =>
                        scheduleAutosave({
                          ...draft,
                          delivery_expectations: e.target.value,
                          selected_section: 'timeline',
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-between border-t border-border pt-4">
                    <button
                      type="button"
                      onClick={() => void navigateSection('budget')}
                      className="rounded-xl border border-border px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted"
                    >
                      ← Back to Budget
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          detail.status === 'DRAFT' &&
                          !draft.estimated_duration &&
                          !draft.target_completion_date
                        ) {
                          setActionError('Enter an estimated duration or target completion date.')
                          return
                        }
                        void navigateSection('conditions')
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
                    >
                      Save &amp; Continue to Conditions
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Section 4: Additional Conditions */}
              {currentSection === 'conditions' && (
                <div className="mt-5 space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">
                      Step 4 — Additional Conditions (Optional)
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Share working expectations and an introductory note for the freelancer.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-foreground">
                        Revision Rounds Included
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={50}
                        disabled={detail.status !== 'DRAFT'}
                        value={draft.revision_rounds ?? ''}
                        placeholder="e.g. 2"
                        onChange={(e) =>
                          scheduleAutosave({
                            ...draft,
                            revision_rounds: e.target.value ? Number(e.target.value) : null,
                            selected_section: 'conditions',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-foreground">
                        Communication Preferences
                      </label>
                      <input
                        type="text"
                        disabled={detail.status !== 'DRAFT'}
                        value={draft.communication_expectations || ''}
                        placeholder="e.g. Async updates in BriefReady chat"
                        onChange={(e) =>
                          scheduleAutosave({
                            ...draft,
                            communication_expectations: e.target.value,
                            selected_section: 'conditions',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-foreground">
                        Meeting Expectations
                      </label>
                      <input
                        type="text"
                        disabled={detail.status !== 'DRAFT'}
                        value={draft.meeting_expectations || ''}
                        placeholder="e.g. 1 weekly sync call"
                        onChange={(e) =>
                          scheduleAutosave({
                            ...draft,
                            meeting_expectations: e.target.value,
                            selected_section: 'conditions',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-foreground">
                        Support Requirements
                      </label>
                      <input
                        type="text"
                        disabled={detail.status !== 'DRAFT'}
                        value={draft.support_requirements || ''}
                        placeholder="e.g. 14 days post-launch bug support"
                        onChange={(e) =>
                          scheduleAutosave({
                            ...draft,
                            support_requirements: e.target.value,
                            selected_section: 'conditions',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-foreground">
                      Message to Freelancer
                    </label>
                    <textarea
                      rows={3}
                      disabled={detail.status !== 'DRAFT'}
                      value={draft.message || ''}
                      placeholder="Introduce your project and highlight any priorities for the freelancer..."
                      onChange={(e) =>
                        scheduleAutosave({
                          ...draft,
                          message: e.target.value,
                          selected_section: 'conditions',
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-between border-t border-border pt-4">
                    <button
                      type="button"
                      onClick={() => void navigateSection('timeline')}
                      className="rounded-xl border border-border px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted"
                    >
                      ← Back to Timeline
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const completed = Array.from(
                          new Set([...(draft.completed_sections || []), 'conditions' as const]),
                        )
                        const nextDraft = {
                          ...draft,
                          completed_sections: completed,
                          selected_section: 'review' as const,
                        }
                        setDraft(nextDraft)
                        void persistDraftNow(nextDraft).then(() => navigateStep('review_proposal', 'review'))
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
                    >
                      Review Proposal
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: REVIEW & SUBMIT */}
          {currentStep === 'review_proposal' && (
            <div className="rounded-2xl border border-primary/10 bg-card p-5 shadow-sm space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    Review &amp; Submit Proposal
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Verify your scope, budget, timeline, and conditions before sending to{' '}
                    {detail.freelancer_name}.
                  </p>
                </div>
                {detail.status === 'DRAFT' && (
                  <button
                    type="button"
                    onClick={() => void persistDraftNow()}
                    className="rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                  >
                    Save as Draft
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-border p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-muted-foreground">
                      Budget &amp; Payment
                    </span>
                    {detail.status === 'DRAFT' && (
                      <button
                        type="button"
                        onClick={() => void navigateSection('budget')}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        Edit
                      </button>
                    )}
                  </div>
                  <p className="mt-2 text-lg font-semibold text-foreground">
                    {formatCurrency(
                      detail.status === 'DRAFT'
                        ? draft.budget_amount
                        : detail.client_budget?.amount ?? latestOffer?.proposed_budget,
                      detail.status === 'DRAFT'
                        ? draft.currency
                        : detail.client_budget?.currency ?? latestOffer?.currency,
                    )}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Type: {draft.payment_type || detail.conditions?.payment_type || 'FIXED'}
                    {draft.advance_terms ? ` · Advance: ${draft.advance_terms}` : ''}
                  </p>
                </div>

                <div className="rounded-xl border border-border p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-muted-foreground">
                      Timeline
                    </span>
                    {detail.status === 'DRAFT' && (
                      <button
                        type="button"
                        onClick={() => void navigateSection('timeline')}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        Edit
                      </button>
                    )}
                  </div>
                  <p className="mt-2 text-lg font-semibold text-foreground">
                    {detail.status === 'DRAFT'
                      ? draft.estimated_duration
                        ? `${draft.estimated_duration} ${draft.duration_unit || 'days'}`
                        : draft.target_completion_date || 'Not specified'
                      : detail.client_target_timeline?.duration
                        ? `${detail.client_target_timeline.duration} ${detail.client_target_timeline.unit}`
                        : detail.client_target_timeline?.target_date || 'Not specified'}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {draft.proposed_start_date ? `Start: ${draft.proposed_start_date} · ` : ''}
                    {draft.target_completion_date ? `Target: ${draft.target_completion_date}` : 'Target date flexible'}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-border p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Conditions &amp; Message
                  </span>
                  {detail.status === 'DRAFT' && (
                    <button
                      type="button"
                      onClick={() => void navigateSection('conditions')}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Edit
                    </button>
                  )}
                </div>
                <p className="mt-2 text-xs text-foreground">
                  Revisions: {draft.revision_rounds ?? detail.conditions?.revision_rounds ?? 'Not specified'} ·
                  Communication: {draft.communication_expectations || detail.conditions?.communication_expectations || 'BriefReady chat'}
                </p>
                {(draft.message || detail.offers?.[0]?.message) && (
                  <p className="mt-2 rounded-lg bg-muted p-3 text-xs text-foreground">
                    {draft.message || detail.offers?.[0]?.message}
                  </p>
                )}
              </div>

              {detail.status === 'DRAFT' ? (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                  <button
                    type="button"
                    onClick={() => void navigateStep('proposal_details', 'conditions')}
                    className="rounded-xl border border-border px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted"
                  >
                    ← Back to Edit
                  </button>
                  <button
                    type="button"
                    disabled={submittingProposal}
                    onClick={() => void handleSubmitProposal()}
                    className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                  >
                    {submittingProposal ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Submitting Proposal...
                      </>
                    ) : (
                      <>
                        <Send className="h-3.5 w-3.5" />
                        Submit Work Proposal
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <div className="flex justify-end border-t border-border pt-4">
                  <button
                    type="button"
                    onClick={() =>
                      void navigateStep(
                        detail.status === 'PENDING'
                          ? 'freelancer_response'
                          : detail.status === 'NEGOTIATING'
                            ? 'negotiation'
                            : 'final_terms',
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
                  >
                    Go to Current Step
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* STEP 3: FREELANCER RESPONSE */}
          {currentStep === 'freelancer_response' && (
            <div className="rounded-2xl border border-primary/10 bg-card p-5 shadow-sm space-y-4">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-accent p-2.5 text-primary">
                  <Clock className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    {detail.status === 'PENDING'
                      ? `Waiting for ${detail.freelancer_name}'s Response`
                      : `Freelancer Responded (${detail.status})`}
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Your proposal was sent on {formatDateTime(detail.requested_at)}. You can message the freelancer or propose a call anytime in the panel on the right.
                  </p>
                </div>
              </div>

              {latestOffer && (
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/70 p-4 sm:grid-cols-3">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Proposed Budget</p>
                    <p className="mt-1 text-sm font-semibold text-foreground">
                      {formatCurrency(latestOffer.proposed_budget, latestOffer.currency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Timeline</p>
                    <p className="mt-1 text-sm font-semibold text-foreground">
                      {latestOffer.proposed_duration} {latestOffer.proposed_duration_unit}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Offer Status</p>
                    <p className="mt-1 text-sm font-semibold text-foreground">
                      v{latestOffer.version} · {latestOffer.decision_status}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                {detail.status === 'PENDING' && (
                  <button
                    type="button"
                    onClick={() => setConfirmWithdraw(true)}
                    className="rounded-xl border border-destructive px-3.5 py-2 text-xs font-medium text-destructive hover:bg-destructive-soft"
                  >
                    Withdraw Request
                  </button>
                )}
                {detail.status !== 'PENDING' && (
                  <button
                    type="button"
                    onClick={() =>
                      void navigateStep(
                        detail.status === 'NEGOTIATING' ? 'negotiation' : 'final_terms',
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
                  >
                    Continue to {detail.status === 'NEGOTIATING' ? 'Negotiation' : 'Final Terms'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* STEP 4: NEGOTIATION & COUNTER-OFFER REVIEW */}
          {currentStep === 'negotiation' && (() => {
            const counterOfferCount = detail.counter_offer_count ?? 0
            const maxCounterOffers = detail.max_counter_offers ?? 2
            const negotiationLimitReached = Boolean(
              detail.negotiation_limit_reached ||
                detail.status === 'COUNTER_LIMIT_REACHED' ||
                counterOfferCount >= maxCounterOffers,
            )
            return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary/10 bg-card px-4 py-3 shadow-sm">
                <span className="text-xs font-medium text-foreground">
                  Counter-offers used: <strong className="text-foreground">{counterOfferCount} of {maxCounterOffers}</strong>
                </span>
                {negotiationLimitReached && (
                  <span className="inline-flex items-center rounded-full bg-warning-soft px-2.5 py-0.5 text-[11px] font-semibold text-warning-foreground">
                    Negotiation Limit Reached
                  </span>
                )}
              </div>

              {negotiationLimitReached && (
                <div className="rounded-2xl border border-warning bg-warning-soft/70 p-5 shadow-sm space-y-3">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-warning-foreground" />
                    <div>
                      <h3 className="text-sm font-semibold text-warning-foreground">
                        Negotiation Limit Reached
                      </h3>
                      <p className="mt-1 text-xs text-warning-foreground">
                        Both parties have reached the maximum of {maxCounterOffers} counter-offers for this request. No further counter-offers can be sent.
                        {hasPendingFreelancerCounter && latestOffer
                          ? ' You can still accept the final pending offer below, choose another freelancer, or withdraw this request.'
                          : ' You can choose another freelancer (optionally reusing your proposal terms) or withdraw this project request.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    {hasPendingFreelancerCounter && latestOffer && (
                      <button
                        type="button"
                        disabled={decidingOffer}
                        onClick={() => void handleAcceptCounterOffer(latestOffer)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Accept Final Offer
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={decidingOffer}
                      onClick={() => void handleChangeFreelancer()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-primary bg-card px-4 py-2 text-xs font-semibold text-accent-foreground hover:bg-accent disabled:opacity-60"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Choose Another Freelancer
                    </button>
                    <button
                      type="button"
                      disabled={decidingOffer}
                      onClick={() => setConfirmWithdraw(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-destructive bg-card px-3.5 py-2 text-xs font-semibold text-destructive hover:bg-destructive-soft disabled:opacity-60"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Withdraw Project Request
                    </button>
                  </div>
                </div>
              )}

              {hasPendingFreelancerCounter && latestOffer ? (
                <div className="rounded-2xl border border-warning bg-card p-5 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="inline-flex items-center rounded-full bg-warning-soft px-2.5 py-0.5 text-[11px] font-semibold text-warning-foreground">
                        Review Counter-Offer v{latestOffer.version}
                      </span>
                      <h2 className="mt-1.5 text-base font-semibold text-foreground">
                        {detail.freelancer_name} proposed updated commercial terms
                      </h2>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {formatDateTime(latestOffer.created_at)}
                    </span>
                  </div>

                  {/* Side-by-side comparison highlighting only changed fields */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div
                      className={`rounded-xl border p-3.5 ${
                        previousOffer && previousOffer.proposed_budget !== latestOffer.proposed_budget
                          ? 'border-warning bg-warning-soft/60'
                          : 'border-border bg-muted/50'
                      }`}
                    >
                      <p className="text-xs font-semibold text-muted-foreground">Budget</p>
                      {previousOffer && previousOffer.proposed_budget !== latestOffer.proposed_budget && (
                        <p className="mt-1 text-xs text-muted-foreground line-through">
                          Previous: {formatCurrency(previousOffer.proposed_budget, previousOffer.currency)}
                        </p>
                      )}
                      <p className="mt-0.5 text-base font-semibold text-foreground">
                        {formatCurrency(latestOffer.proposed_budget, latestOffer.currency)}
                      </p>
                    </div>

                    <div
                      className={`rounded-xl border p-3.5 ${
                        previousOffer &&
                        (previousOffer.proposed_duration !== latestOffer.proposed_duration ||
                          previousOffer.proposed_duration_unit !== latestOffer.proposed_duration_unit ||
                          previousOffer.proposed_completion_date !== latestOffer.proposed_completion_date)
                          ? 'border-warning bg-warning-soft/60'
                          : 'border-border bg-muted/50'
                      }`}
                    >
                      <p className="text-xs font-semibold text-muted-foreground">Timeline</p>
                      {previousOffer &&
                        (previousOffer.proposed_duration !== latestOffer.proposed_duration ||
                          previousOffer.proposed_duration_unit !== latestOffer.proposed_duration_unit) && (
                          <p className="mt-1 text-xs text-muted-foreground line-through">
                            Previous: {previousOffer.proposed_duration} {previousOffer.proposed_duration_unit}
                          </p>
                        )}
                      <p className="mt-0.5 text-base font-semibold text-foreground">
                        {latestOffer.proposed_duration} {latestOffer.proposed_duration_unit}
                        {latestOffer.proposed_completion_date
                          ? ` (Target ${latestOffer.proposed_completion_date})`
                          : ''}
                      </p>
                    </div>
                  </div>

                  {latestOffer.scope_adjustments && (
                    <div className="rounded-xl border border-warning bg-warning-soft/50 p-3 text-xs text-foreground">
                      <p className="font-semibold">Scope Adjustments</p>
                      <p className="mt-1">{latestOffer.scope_adjustments}</p>
                    </div>
                  )}

                  <div className="rounded-xl border border-border bg-muted p-3.5 text-xs text-foreground">
                    <p className="font-semibold text-foreground">Freelancer&apos;s Message</p>
                    <p className="mt-1 whitespace-pre-wrap">{latestOffer.message}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={decidingOffer}
                      onClick={() => void handleAcceptCounterOffer(latestOffer)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Accept Counter-Offer
                    </button>
                    {!negotiationLimitReached && (
                      <button
                        type="button"
                        disabled={decidingOffer}
                        onClick={() => setShowCounterForm((v) => !v)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-primary bg-card px-4 py-2 text-xs font-semibold text-accent-foreground hover:bg-accent"
                      >
                        Send a Counter-Offer
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={decidingOffer}
                      onClick={() => void handleRejectCounterOffer(latestOffer)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-destructive bg-card px-3.5 py-2 text-xs font-medium text-destructive hover:bg-destructive-soft disabled:opacity-60"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject This Offer
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-primary/10 bg-card p-5 shadow-sm space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-foreground">
                        Negotiation Workspace
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        {workflow.next_action}. Your full offer history is preserved below.
                      </p>
                    </div>
                    {detail.status === 'NEGOTIATING' && !negotiationLimitReached && (
                      <button
                        type="button"
                        onClick={() => setShowCounterForm((v) => !v)}
                        className="rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
                      >
                        {showCounterForm ? 'Hide Counter-Offer Form' : 'Send Revised Counter-Offer'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Counter-offer composer */}
              {showCounterForm && !negotiationLimitReached && (
                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm space-y-4">
                  <h3 className="text-sm font-semibold text-foreground">
                    Submit Client Counter-Offer
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-foreground">Budget</label>
                      <input
                        type="number"
                        min={1}
                        value={counterBudget}
                        onChange={(e) => setCounterBudget(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-foreground">Currency</label>
                      <select
                        value={counterCurrency}
                        onChange={(e) => setCounterCurrency(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm"
                      >
                        <option value="INR">INR</option>
                        <option value="USD">USD</option>
                        <option value="EUR">EUR</option>
                        <option value="GBP">GBP</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-foreground">Duration</label>
                      <div className="mt-1 flex gap-1.5">
                        <input
                          type="number"
                          min={1}
                          value={counterDuration}
                          onChange={(e) => setCounterDuration(e.target.value)}
                          className="w-20 rounded-xl border border-border px-2.5 py-2 text-sm"
                        />
                        <select
                          value={counterUnit}
                          onChange={(e) => setCounterUnit(e.target.value as 'days' | 'weeks' | 'months')}
                          className="w-full rounded-xl border border-border px-2 py-2 text-sm"
                        >
                          <option value="days">days</option>
                          <option value="weeks">weeks</option>
                          <option value="months">months</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-foreground">
                      Counter-Offer Explanation *
                    </label>
                    <textarea
                      rows={2}
                      value={counterMessage}
                      onChange={(e) => setCounterMessage(e.target.value)}
                      placeholder="Explain your revised budget or timeline..."
                      className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm"
                    />
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCounterForm(false)}
                      className="rounded-xl border border-border px-3.5 py-2 text-xs font-medium text-foreground"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={decidingOffer}
                      onClick={() => void handleSubmitCounterOffer()}
                      className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                    >
                      Submit Counter-Offer
                    </button>
                  </div>
                </div>
              )}

              {/* Offer History Timeline */}
              <div className="rounded-2xl border border-primary/10 bg-card p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-foreground">
                    Offer History ({detail.offers.length})
                  </h3>
                  {detail.status === 'NEGOTIATING' && (
                    <button
                      type="button"
                      onClick={() => setConfirmWithdraw(true)}
                      className="text-xs font-medium text-destructive hover:underline"
                    >
                      Withdraw Entire Request
                    </button>
                  )}
                </div>
                <div className="mt-3 space-y-2.5">
                  {detail.offers.map((offer) => (
                    <div
                      key={offer.offer_id}
                      className="rounded-xl border border-border bg-muted/50 p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">
                          v{offer.version} · {offer.sender_name} ({offer.sender_role})
                        </span>
                        <span className="rounded-full bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground ring-1 ring-border">
                          {offer.decision_status}
                        </span>
                      </div>
                      <p className="mt-1 text-foreground">
                        {formatCurrency(offer.proposed_budget, offer.currency)} ·{' '}
                        {offer.proposed_duration} {offer.proposed_duration_unit}
                      </p>
                      <p className="mt-1 text-muted-foreground">{offer.message}</p>
                    </div>
                  ))}
                </div>
              </div>
              <MilestoneProposalPanel
                requestId={detail.request_id}
                defaultTotal={latestOffer?.proposed_budget ?? detail.proposal_draft?.budget_amount ?? null}
                defaultCurrency={latestOffer?.currency ?? detail.proposal_draft?.currency ?? 'INR'}
                onUpdated={() => void loadWorkspace({ silent: true })}
              />
            </div>
            )
          })()}

          {/* STEP 5: FINAL TERMS & PHASE 3 */}
          {currentStep === 'final_terms' && (
            <div className="rounded-2xl border border-border bg-card p-6 shadow-sm space-y-5">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-accent p-2.5 text-primary">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    Final Commercial Terms Agreed
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Both parties agreed on the commercial terms. Proceed to Phase 3 to generate, review, and sign the official Project Services Agreement.
                  </p>
                </div>
              </div>

              {latestOffer && (
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-accent/40 p-4 sm:grid-cols-3">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Agreed Budget</p>
                    <p className="mt-1 text-base font-semibold text-foreground">
                      {formatCurrency(latestOffer.proposed_budget, latestOffer.currency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Agreed Duration</p>
                    <p className="mt-1 text-base font-semibold text-foreground">
                      {latestOffer.proposed_duration} {latestOffer.proposed_duration_unit}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Status</p>
                    <p className="mt-1 text-base font-semibold text-primary">{detail.status}</p>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href={
                    detail.status === 'ACCEPTED' && detail.agreement_id
                      ? `/dashboard/agreements/${encodeURIComponent(detail.agreement_id)}`
                      : `/dashboard/project-requests/${encodeURIComponent(detail.request_id)}/agreement`
                  }
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground hover:bg-primary"
                >
                  {detail.agreement_id ? 'Open Project Agreement' : 'Generate Project Agreement'}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          )}

          {/* TERMINAL SUMMARY */}
          {currentStep === 'summary' && (
            <div className="rounded-2xl border border-primary/10 bg-card p-6 shadow-sm space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                      detail.status === 'REJECTED'
                        ? 'bg-destructive-soft text-destructive ring-1 ring-destructive'
                        : detail.status === 'EXPIRED'
                          ? 'bg-warning-soft text-warning-foreground ring-1 ring-warning'
                          : 'bg-muted text-foreground ring-1 ring-border'
                    }`}
                  >
                    {detail.status === 'REJECTED' ? (
                      <XCircle className="h-5 w-5" />
                    ) : detail.status === 'EXPIRED' ? (
                      <Clock className="h-5 w-5" />
                    ) : (
                      <Info className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-foreground">
                      {detail.status === 'WITHDRAWN'
                        ? 'Proposal Withdrawn'
                        : detail.status === 'REJECTED'
                          ? 'Invitation Declined'
                          : detail.status === 'EXPIRED'
                            ? 'Proposal Expired'
                            : `Project Request ${detail.status}`}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      This proposal thread is closed and preserved as a read-only record.
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
                  Read-only archive
                </span>
              </div>

              {detail.decision_reason && (
                <div className="rounded-xl border border-border/80 bg-muted/80 px-4 py-3">
                  <p className="text-xs font-semibold text-muted-foreground">
                    {detail.status === 'WITHDRAWN' ? 'Withdrawal Reason' : 'Decision Note'}
                  </p>
                  <p className="mt-1 text-sm text-foreground">{detail.decision_reason}</p>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-border/80 bg-muted/50 p-3.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    Freelancer
                  </p>
                  <p className="mt-1 truncate text-sm font-semibold text-foreground">
                    {detail.freelancer_name || 'Assigned collaborator'}
                  </p>
                </div>
                <div className="rounded-xl border border-border/80 bg-muted/50 p-3.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    Proposed Budget
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {latestOffer
                      ? formatCurrency(latestOffer.proposed_budget, latestOffer.currency)
                      : detail.client_budget?.amount
                        ? formatCurrency(detail.client_budget.amount, detail.client_budget.currency)
                        : 'Not specified'}
                  </p>
                </div>
                <div className="rounded-xl border border-border/80 bg-muted/50 p-3.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    Closed On
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {formatDateTime(detail.responded_at || detail.updated_at)}
                  </p>
                </div>
              </div>

              {detail.offers.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-foreground">
                    Recorded Offers ({detail.offers.length})
                  </p>
                  <div className="space-y-1.5">
                    {detail.offers.slice(0, 3).map((offer) => (
                      <div
                        key={offer.offer_id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-card px-3.5 py-2 text-xs"
                      >
                        <span className="font-medium text-foreground">
                          v{offer.version} · {offer.sender_name} ({offer.sender_role})
                        </span>
                        <span className="text-muted-foreground">
                          {formatCurrency(offer.proposed_budget, offer.currency)} · {offer.proposed_duration}{' '}
                          {offer.proposed_duration_unit}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href={`/dashboard/clarification-sessions/${encodeURIComponent(detail.session_id)}/assign-freelancers`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary"
                >
                  Browse Other Freelancers
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  href={`/dashboard/clarification-sessions/${encodeURIComponent(detail.session_id)}`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2.5 text-xs font-semibold text-foreground transition hover:bg-muted"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Project
                </Link>
              </div>
            </div>
          )}

          {/* Explicit Withdraw Confirmation Inline Card */}
          {confirmWithdraw && (
            <div className="rounded-2xl border border-destructive bg-destructive-soft/70 p-4 space-y-3">
              <p className="text-xs font-semibold text-destructive">
                Withdraw this entire project request?
              </p>
              <input
                type="text"
                value={withdrawReason}
                onChange={(e) => setWithdrawReason(e.target.value)}
                placeholder="Optional reason for withdrawing..."
                className="w-full rounded-xl border border-destructive bg-card px-3 py-2 text-xs"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={decidingOffer}
                  onClick={() => void handleWithdrawRequest()}
                  className="rounded-xl bg-destructive-soft px-3.5 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive-soft"
                >
                  Confirm Withdraw
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmWithdraw(false)}
                  className="rounded-xl border border-border bg-card px-3.5 py-1.5 text-xs font-medium text-foreground"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Secondary Persistent Panel: Private Chat, Meetings, and Context */}
        <div className="min-w-0 lg:col-span-5 xl:col-span-4">
          <div className="sticky top-4 rounded-2xl border border-primary/10 bg-card p-4 shadow-sm">
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/90 p-1">
              <button
                type="button"
                onClick={() => {
                  setSecondaryTab('chat')
                  if (unreadCount > 0) {
                    void markProjectRequestMessagesRead(proposalId)
                      .then(() => setUnreadCount(0))
                      .catch(() => {})
                  }
                }}
                className={`inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-semibold transition sm:text-xs ${
                  secondaryTab === 'chat'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-foreground hover:bg-card/70 hover:text-foreground'
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                <span>Chat</span>
                {unreadCount > 0 && (
                  <span className="rounded-full bg-warning-soft px-1.5 py-0.5 text-[10px] font-bold text-foreground">
                    {unreadCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setSecondaryTab('meetings')}
                className={`inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-semibold transition sm:text-xs ${
                  secondaryTab === 'meetings'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-foreground hover:bg-card/70 hover:text-foreground'
                }`}
              >
                <Calendar className="h-3.5 w-3.5 shrink-0" />
                <span>Meetings</span>
              </button>
              <button
                type="button"
                onClick={() => setSecondaryTab('context')}
                className={`inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-semibold transition sm:text-xs ${
                  secondaryTab === 'context'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-foreground hover:bg-card/70 hover:text-foreground'
                }`}
              >
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span>Context</span>
              </button>
            </div>

            {secondaryTab === 'chat' && (
              <div className="mt-3 flex flex-col">
                <div className="max-h-96 min-h-[180px] space-y-2.5 overflow-y-auto pr-1">
                  {messages.length === 0 ? (
                    <div className="flex min-h-[180px] flex-col items-center justify-center rounded-xl border border-dashed border-border/90 bg-muted/50 p-5 text-center text-xs text-muted-foreground">
                      <MessageSquare className="mb-2 h-5 w-5 text-muted-foreground" />
                      {['WITHDRAWN', 'REJECTED', 'EXPIRED'].includes(detail.status)
                        ? `No messages were exchanged before this request was ${detail.status.toLowerCase()}.`
                        : `Private request chat with ${detail.freelancer_name}. Messages are saved automatically across sessions.`}
                    </div>
                  ) : (
                    messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`rounded-xl p-2.5 text-xs ${
                          msg.sender_role === 'CLIENT'
                            ? 'ml-6 bg-accent text-accent-foreground'
                            : 'mr-6 border border-border bg-muted text-foreground'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                          <span>{msg.sender_name}</span>
                          <span className="font-normal text-muted-foreground">
                            {formatDateTime(msg.created_at)}
                          </span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap">{msg.content}</p>
                      </div>
                    ))
                  )}
                </div>

                {['WITHDRAWN', 'REJECTED', 'EXPIRED'].includes(detail.status) ? (
                  <div className="mt-3 border-t border-border pt-3 text-center text-[11px] font-medium text-muted-foreground">
                    Messaging is closed because this request is {detail.status.toLowerCase()}.
                  </div>
                ) : (
                  <div className="mt-3 flex gap-2 border-t border-border pt-3">
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault()
                          void handleSendChat()
                        }
                      }}
                      placeholder={`Message ${detail.freelancer_name || 'freelancer'}...`}
                      className="min-w-0 flex-1 rounded-xl border border-border px-3 py-2 text-xs focus:border-primary focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={sendingChat || !chatInput.trim()}
                      onClick={() => void handleSendChat()}
                      aria-label="Send message"
                      className="inline-flex shrink-0 items-center justify-center rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {secondaryTab === 'meetings' && (
              <div className="mt-3">
                <RequestMeetingsPanel requestId={detail.request_id} />
              </div>
            )}

            {secondaryTab === 'context' && (
              <div className="mt-3 space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['brief', 'Brief'],
                      ['feasibility', 'Feasibility'],
                      ['freelancer', 'Freelancer'],
                      ['history', 'Offers'],
                    ] as Array<[ContextSubTab, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setContextTab(key)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                        contextTab === key
                          ? 'bg-success-soft text-success'
                          : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {contextTab === 'brief' && (
                  <div className="space-y-2 text-xs text-foreground">
                    <p className="font-semibold text-foreground">{detail.project_title}</p>
                    <p>{detail.short_description}</p>
                    <p className="font-semibold text-foreground">
                      Deliverables ({detail.scope.deliverables.length})
                    </p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {detail.scope.deliverables.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {contextTab === 'feasibility' && (
                  <div className="space-y-2 text-xs text-foreground">
                    <p>
                      <span className="font-semibold">Verdict:</span>{' '}
                      {detail.feasibility_summary?.overall_verdict || 'Available'}
                    </p>
                    <p>
                      <span className="font-semibold">Estimated Duration:</span>{' '}
                      {detail.feasibility_summary?.estimated_duration || 'N/A'}
                    </p>
                    <p>
                      <span className="font-semibold">Technical Feasibility:</span>{' '}
                      {detail.feasibility_summary?.technical_feasibility || 'N/A'}
                    </p>
                  </div>
                )}

                {contextTab === 'freelancer' && (
                  <div className="space-y-2 text-xs text-foreground">
                    <div className="flex items-center gap-2">
                      <UserCheck className="h-4 w-4 text-success" />
                      <span className="font-semibold text-foreground">{detail.freelancer_name}</span>
                    </div>
                    {freelancerProfile?.about_me && <p>{freelancerProfile.about_me}</p>}
                    {freelancerProfile?.skills && freelancerProfile.skills.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {freelancerProfile.skills.slice(0, 10).map((s) => (
                          <span
                            key={s}
                            className="rounded-md bg-muted px-2 py-0.5 text-[11px]"
                          >
                            {s}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {contextTab === 'history' && (
                  <div className="space-y-2 text-xs">
                    {detail.offers.length === 0 ? (
                      <p className="text-muted-foreground">No offers submitted yet.</p>
                    ) : (
                      detail.offers.map((o) => (
                        <div key={o.offer_id} className="rounded-lg border border-border p-2">
                          <div className="flex justify-between font-semibold">
                            <span>v{o.version} ({o.sender_role})</span>
                            <span>{o.decision_status}</span>
                          </div>
                          <p className="mt-0.5 text-foreground">
                            {formatCurrency(o.proposed_budget, o.currency)} · {o.proposed_duration}{' '}
                            {o.proposed_duration_unit}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
