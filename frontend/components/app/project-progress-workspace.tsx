'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  CreditCard,
  FileCheck2,
  FileText,
  Loader2,
  MessageSquare,
  Receipt,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Upload,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { useAuth } from '@/components/auth/auth-provider'
import { ProjectPhaseTimeline } from '@/components/app/project-phase-timeline'
import {
  ApiRequestError,
  createMilestoneCheckout,
  createProjectChangeRequest,
  getFreelancerPayoutAccount,
  getPaymentStatusAndReceipt,
  getProjectActivationStatus,
  getProjectPayments,
  getProjectProgressDetail,
  listProjectChatMessages,
  markProjectChatMessagesRead,
  retryProjectTimeline,
  reviewDeliverableSubmission,
  sendProjectChatMessage,
  submitPhaseDeliverables,
  upsertFreelancerPayoutAccount,
  verifyMilestonePayment,
  type CheckoutSessionResponse,
  type FreelancerPayoutAccountResponse,
  type ProjectActivationStatusResponse,
  type ProjectChatMessage,
  type ProjectExecutionDetail,
  type ProjectPaymentsOverview,
} from '@/lib/clarification-api'

type WorkspaceTab = 'overview' | 'timeline' | 'payments' | 'chat' | 'deliverables' | 'agreement'

const TABS: Array<{ key: WorkspaceTab; label: string }> = [
  { key: 'overview', label: 'Overview' },
  { key: 'timeline', label: 'Timeline & Milestones' },
  { key: 'payments', label: 'Payments' },
  { key: 'chat', label: 'Project Chat' },
  { key: 'deliverables', label: 'Deliverables & Documents' },
  { key: 'agreement', label: 'Agreement' },
]

export function ProjectProgressWorkspace() {
  const { sessionId = '' } = useParams<{ sessionId: string }>()
  const location = useLocation()
  const { user } = useAuth()
  const role = user?.role ?? 'CLIENT'

  const initialTabParam = new URLSearchParams(location.search).get('tab') as WorkspaceTab | null
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(
    initialTabParam && TABS.some((t) => t.key === initialTabParam) ? initialTabParam : 'overview',
  )

  const [detail, setDetail] = useState<ProjectExecutionDetail | null>(null)
  const [payments, setPayments] = useState<ProjectPaymentsOverview | null>(null)
  const [payoutAccount, setPayoutAccount] = useState<FreelancerPayoutAccountResponse | null>(null)
  const [activationStatus, setActivationStatus] = useState<ProjectActivationStatusResponse | null>(null)
  const [retryingTimeline, setRetryingTimeline] = useState(false)
  const [chatMessages, setChatMessages] = useState<ProjectChatMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [detailError, setDetailError] = useState('')
  const [paymentsError, setPaymentsError] = useState('')
  const [chatError, setChatError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  // Deliverables submission state (Freelancer)
  const [subPhaseId, setSubPhaseId] = useState('')
  const [subDesc, setSubDesc] = useState('')
  const [subLink, setSubLink] = useState('')

  // Deliverable review state (Client)
  const [revFeedback, setRevFeedback] = useState<Record<string, string>>({})

  // Change request state
  const [crTitle, setCrTitle] = useState('')
  const [crType, setCrType] = useState<'SCOPE' | 'TIMELINE' | 'MILESTONE' | 'COMMERCIAL'>('SCOPE')
  const [crDesc, setCrDesc] = useState('')

  // Chat state
  const [chatDraft, setChatDraft] = useState('')
  const [chatPhaseRef, setChatPhaseRef] = useState('')

  // Payment checkout & receipt state
  const [activeCheckout, setActiveCheckout] = useState<CheckoutSessionResponse | null>(null)
  const [verifyPaymentId, setVerifyPaymentId] = useState('')
  const [verifySignature, setVerifySignature] = useState('')
  const [receiptData, setReceiptData] = useState<Record<string, unknown> | null>(null)

  // Freelancer payout account state
  const [linkedAccountId, setLinkedAccountId] = useState('')
  const [accountLabel, setAccountLabel] = useState('')

  const loadAll = useCallback(async (quiet = false) => {
    if (!sessionId) return
    if (!quiet) setLoading(true)
    setError('')
    setDetailError('')
    setPaymentsError('')
    setChatError('')
    try {
      const [detResult, payResult, msgsResult, actResult] = await Promise.allSettled([
        getProjectProgressDetail(sessionId),
        getProjectPayments(sessionId),
        listProjectChatMessages(sessionId),
        getProjectActivationStatus(sessionId),
      ])

      if (detResult.status === 'fulfilled') {
        const det = detResult.value
        setDetail(det)
        if (!subPhaseId && det.phases.length > 0) {
          const current = det.phases.find((p) => p.status !== 'COMPLETED' && !p.completed_at) ?? det.phases[0]
          setSubPhaseId(current.id)
        }
      } else {
        setDetailError(detResult.reason instanceof Error ? detResult.reason.message : 'Unable to load project workspace.')
      }

      if (payResult.status === 'fulfilled') {
        setPayments(payResult.value)
      } else {
        setPaymentsError(payResult.reason instanceof Error ? payResult.reason.message : 'Unable to load payment information.')
      }

      if (msgsResult.status === 'fulfilled') {
        setChatMessages(msgsResult.value.items ?? [])
      } else {
        setChatError(msgsResult.reason instanceof Error ? msgsResult.reason.message : 'Unable to load chat messages.')
      }

      if (actResult.status === 'fulfilled') {
        setActivationStatus(actResult.value)
      }
      // activation status failure is non-critical — keep null

      if (detResult.status === 'fulfilled' && role === 'FREELANCER') {
        const pa = await getFreelancerPayoutAccount().catch(() => null)
        if (pa) {
          setPayoutAccount(pa)
          setLinkedAccountId((prev) => prev || pa.linked_account_id || '')
          setAccountLabel((prev) => prev || pa.account_label || '')
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load project workspace.')
    } finally {
      setLoading(false)
    }
  }, [role, sessionId, subPhaseId])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  useEffect(() => {
    if (activeTab === 'chat' && sessionId) {
      void markProjectChatMessagesRead(sessionId).catch(() => undefined)
    }
  }, [activeTab, sessionId])

  async function handleStartCheckout(milestoneId: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const session = await createMilestoneCheckout(sessionId, milestoneId)
      setActiveCheckout(session)

      const win = window as unknown as { Razorpay?: new (opts: Record<string, unknown>) => { open: () => void } }
      if (typeof win.Razorpay === 'function') {
        const rzp = new win.Razorpay({
          key: session.gateway_key_id,
          amount: session.amount_minor,
          currency: session.currency,
          name: 'BriefReady',
          description: session.milestone_title,
          order_id: session.gateway_order_id,
          handler: async (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
            try {
              await verifyMilestonePayment({
                internal_transaction_id: session.internal_transaction_id,
                gateway_order_id: response.razorpay_order_id,
                gateway_payment_id: response.razorpay_payment_id,
                gateway_signature: response.razorpay_signature,
              })
              setActiveCheckout(null)
              setNotice(`Payment verified for ${session.milestone_title}.`)
              await loadAll(true)
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Payment verification failed.')
            }
          },
        })
        rzp.open()
      } else {
        setNotice(`Checkout order ${session.gateway_order_id} created. Complete payment in Razorpay and verify signature below.`)
      }
      await loadAll(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to create payment checkout.')
    } finally {
      setBusy(false)
    }
  }

  async function handleManualVerify(e: FormEvent) {
    e.preventDefault()
    if (!activeCheckout || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await verifyMilestonePayment({
        internal_transaction_id: activeCheckout.internal_transaction_id,
        gateway_order_id: activeCheckout.gateway_order_id,
        gateway_payment_id: verifyPaymentId.trim(),
        gateway_signature: verifySignature.trim(),
      })
      setActiveCheckout(null)
      setVerifyPaymentId('')
      setVerifySignature('')
      setNotice('Payment verified and recorded in the milestone ledger.')
      await loadAll(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Payment verification failed.')
    } finally {
      setBusy(false)
    }
  }

  async function handleViewReceipt(paymentId: string) {
    setError('')
    try {
      const data = await getPaymentStatusAndReceipt(paymentId)
      setReceiptData(data)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load receipt.')
    }
  }

  async function handleSubmitDeliverables(e: FormEvent) {
    e.preventDefault()
    if (!subPhaseId || subDesc.trim().length < 5 || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await submitPhaseDeliverables(sessionId, subPhaseId, {
        description: subDesc.trim(),
        links: subLink.trim() ? [subLink.trim()] : [],
      })
      setSubDesc('')
      setSubLink('')
      setNotice(`Deliverables submitted for ${subPhaseId}. The client has been notified.`)
      await loadAll(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to submit deliverables.')
    } finally {
      setBusy(false)
    }
  }

  async function handleReviewSubmission(submissionId: string, decision: 'APPROVED' | 'REVISION_REQUIRED') {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await reviewDeliverableSubmission(sessionId, submissionId, {
        decision,
        feedback: revFeedback[submissionId]?.trim() || undefined,
      })
      setNotice(
        decision === 'APPROVED'
          ? 'Deliverables approved and next eligible phase unlocked.'
          : 'Revision requested. The freelancer has been notified.',
      )
      await loadAll(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to submit deliverable review.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSendChat(e: FormEvent) {
    e.preventDefault()
    if (!chatDraft.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      const prefix = chatPhaseRef ? `[${chatPhaseRef}] ` : ''
      await sendProjectChatMessage(sessionId, `${prefix}${chatDraft.trim()}`)
      setChatDraft('')
      await loadAll(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to send message.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateChangeRequest(e: FormEvent) {
    e.preventDefault()
    if (crTitle.trim().length < 4 || crDesc.trim().length < 10 || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await createProjectChangeRequest(sessionId, {
        title: crTitle.trim(),
        change_type: crType,
        description: crDesc.trim(),
      })
      setCrTitle('')
      setCrDesc('')
      setNotice('Formal change request recorded and collaborator notified.')
      await loadAll(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to record change request.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSavePayoutAccount(e: FormEvent) {
    e.preventDefault()
    if (!linkedAccountId.trim() || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await upsertFreelancerPayoutAccount({
        linked_account_id: linkedAccountId.trim(),
        account_label: accountLabel.trim() || undefined,
      })
      setPayoutAccount(saved)
      setNotice(`Payout account saved (${saved.kyc_status}).`)
      await loadAll(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save payout account.')
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl py-10">
        <div className="flex items-center gap-3 rounded-2xl border bg-card p-6 text-sm text-muted-foreground shadow-sm">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          Loading Project Progress workspace...
        </div>
      </div>
    )
  }

  if (!detail) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 py-10">
        <Link href="/dashboard/project-progress" className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Project Progress
        </Link>
        <div className="rounded-2xl border border-destructive bg-destructive-soft p-6 text-sm text-destructive">
          {detailError || error || 'This project has not entered active execution yet.'}
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-12">
      <div className="flex items-center justify-between">
        <Link href="/dashboard/project-progress" className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> All Active Projects
        </Link>
        <span className="text-xs text-muted-foreground">Execution ID: {detail.execution_id}</span>
      </div>

      {/* Persistent Project Header */}
      <header className="rounded-2xl border border-primary/10 bg-card p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                {detail.status.replaceAll('_', ' ')}
              </span>
              {detail.agreement_reference && (
                <span className="text-xs font-medium text-muted-foreground">
                  Agreement: {detail.agreement_reference} (v{detail.agreement_version})
                </span>
              )}
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">
              {detail.project_title}
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              Client: <strong className="text-foreground">{detail.client_name || 'Client'}</strong> · Freelancer:{' '}
              <strong className="text-foreground">{detail.freelancer_name || 'Freelancer'}</strong>
            </p>
          </div>

          <div className="flex flex-wrap gap-3 text-xs">
            <div className="rounded-xl border border-border bg-muted px-3.5 py-2">
              <p className="text-muted-foreground">Start Date</p>
              <p className="mt-0.5 font-semibold text-foreground">{detail.planned_start_date || 'Upon execution'}</p>
            </div>
            <div className="rounded-xl border border-border bg-muted px-3.5 py-2">
              <p className="text-muted-foreground">Agreed Completion</p>
              <p className="mt-0.5 font-semibold text-foreground">{detail.planned_completion_date || 'Per schedule'}</p>
            </div>
            <div className="rounded-xl border border-border bg-accent px-3.5 py-2">
              <p className="text-primary">Overall Progress</p>
              <p className="mt-0.5 font-bold text-accent-foreground">{detail.total_progress}%</p>
            </div>
          </div>
        </div>

        {/* Workspace Tabs */}
        <nav className="mt-5 flex flex-wrap gap-1.5 border-t border-border pt-4" aria-label="Workspace sections">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                activeTab === t.key
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-foreground hover:bg-muted'
              }`}
            >
              {t.label}
              {t.key === 'chat' && detail.unread_chat_count > 0 && (
                <span className="ml-1.5 rounded-full bg-warning-soft px-1.5 py-0.2 text-[10px] font-bold text-foreground">
                  {detail.unread_chat_count}
                </span>
              )}
            </button>
          ))}
        </nav>
      </header>

      {activationStatus &&
        detail.total_phases === 0 &&
        (activationStatus.timeline_operation_status === 'QUEUED' ||
          activationStatus.timeline_operation_status === 'PROCESSING' ||
          activationStatus.timeline_operation_status === 'FAILED') && (
        <div
          role={activationStatus.timeline_operation_status === 'FAILED' && role === 'FREELANCER' ? 'alert' : 'status'}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            activationStatus.timeline_operation_status === 'FAILED' && role === 'FREELANCER'
              ? 'border-warning bg-warning-soft text-warning-foreground'
              : 'border-border bg-accent/70 text-accent-foreground'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {activationStatus.timeline_operation_status === 'QUEUED' || activationStatus.timeline_operation_status === 'PROCESSING' ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-4 w-4 shrink-0 text-warning-foreground" aria-hidden="true" />
            )}
            <div>
              <p className="font-semibold">
                {activationStatus.timeline_operation_status === 'FAILED'
                  ? role === 'FREELANCER'
                    ? 'Timeline generation failed. Review the error and retry.'
                    : "The freelancer's timeline is not ready yet."
                  : 'Freelancer is preparing the project timeline.'}
              </p>
              <p className="text-xs opacity-90">
                {role === 'FREELANCER' && activationStatus.timeline_operation_status === 'FAILED'
                  ? `${activationStatus.safe_error || 'Retry timeline generation safely.'}${activationStatus.request_id ? ` (Request ID: ${activationStatus.request_id})` : ''}`
                  : 'You will be able to review phases, durations, and deliverables once the freelancer submits the timeline.'}
              </p>
            </div>
          </div>
          {role === 'FREELANCER' && activationStatus.timeline_operation_status === 'FAILED' && (
            <button
              type="button"
              disabled={retryingTimeline}
              onClick={async () => {
                if (retryingTimeline || !sessionId) return
                setRetryingTimeline(true)
                setError('')
                setNotice('')
                try {
                  const updated = await retryProjectTimeline(sessionId)
                  setActivationStatus(updated)
                  if (updated.timeline_operation_status === 'COMPLETED' && updated.plan_id) {
                    setNotice('Timeline draft generated and ready for your review.')
                  }
                  await loadAll(true)
                } catch (cause) {
                  const msg = cause instanceof Error ? cause.message : 'Unable to retry timeline generation.'
                  const reqSuffix = cause instanceof ApiRequestError && cause.requestId ? ` (Request ID: ${cause.requestId})` : ''
                  setError(`${msg}${reqSuffix}`)
                } finally {
                  setRetryingTimeline(false)
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
            >
              {retryingTimeline ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              {retryingTimeline ? 'Retrying...' : 'Retry Timeline Generation'}
            </button>
          )}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-destructive bg-destructive-soft px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-success bg-success-soft px-4 py-3 text-sm text-success">
          {notice}
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-2xl border bg-card p-5 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">Phase Delivery</p>
            <p className="mt-2 text-2xl font-bold text-foreground">
              {detail.completed_phases} / {detail.total_phases} Phases
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Active: {detail.current_active_phase || 'All phases completed'}
            </p>
            <button
              type="button"
              onClick={() => setActiveTab('timeline')}
              className="mt-4 text-xs font-semibold text-primary hover:underline"
            >
              Open Timeline &rarr;
            </button>
          </div>

          <div className="rounded-2xl border bg-card p-5 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">Financial Summary</p>
            <p className="mt-2 text-2xl font-bold text-foreground">
              {detail.currency} {detail.amount_paid.toLocaleString()} / {detail.total_agreed_amount.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Pending: {detail.currency} {detail.amount_pending.toLocaleString()}
            </p>
            <button
              type="button"
              onClick={() => setActiveTab('payments')}
              className="mt-4 text-xs font-semibold text-primary hover:underline"
            >
              Open Milestone Payments &rarr;
            </button>
          </div>

          <div className="rounded-2xl border bg-card p-5 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">Deliverables &amp; Chat</p>
            <p className="mt-2 text-2xl font-bold text-foreground">
              {detail.submissions.length} Submissions
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {detail.unread_chat_count} unread messages
            </p>
            <button
              type="button"
              onClick={() => setActiveTab('deliverables')}
              className="mt-4 text-xs font-semibold text-primary hover:underline"
            >
              Open Deliverables &rarr;
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: TIMELINE & MILESTONES */}
      {activeTab === 'timeline' && (
        <div className="space-y-6">
          <ProjectPhaseTimeline
            sessionId={sessionId}
            role={role}
            currentUserId={user?.id}
            currentUserName={user?.full_name}
            onPhaseChange={() => void loadAll(true)}
          />

          <section className="rounded-2xl border bg-card p-5 shadow-sm">
            <h2 className="text-base font-bold text-foreground">Agreed Milestone Schedule</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Derived directly from executed agreement {detail.agreement_reference || detail.agreement_id}.
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Milestone</th>
                    <th className="py-2 pr-3">Linked Phase</th>
                    <th className="py-2 pr-3">Trigger / Due Condition</th>
                    <th className="py-2 pr-3">Target Date</th>
                    <th className="py-2 pr-3 text-right">Amount</th>
                    <th className="py-2 pl-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {detail.milestones.map((m) => (
                    <tr key={m.milestone_id}>
                      <td className="py-3 pr-3 font-semibold text-foreground">{m.title}</td>
                      <td className="py-3 pr-3 text-muted-foreground">{m.phase_id || '—'}</td>
                      <td className="py-3 pr-3 text-muted-foreground">{m.due_condition}</td>
                      <td className="py-3 pr-3 text-muted-foreground">{m.due_date || 'Upon condition'}</td>
                      <td className="py-3 pr-3 text-right font-semibold text-foreground">
                        {m.currency} {m.agreed_amount.toLocaleString()}
                      </td>
                      <td className="py-3 pl-3 font-semibold text-primary">{m.status.replaceAll('_', ' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: PAYMENTS */}
      {activeTab === 'payments' && (
        paymentsError ? (
          <div role="alert" className="rounded-2xl border border-destructive bg-destructive-soft p-6 text-sm text-destructive">
            {paymentsError}
          </div>
        ) : payments ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="rounded-2xl border bg-card p-4 shadow-sm">
              <p className="text-xs text-muted-foreground">Total Agreed</p>
              <p className="mt-1 text-lg font-bold text-foreground">
                {payments.currency} {payments.total_agreed_amount.toLocaleString()}
              </p>
            </div>
            <div className="rounded-2xl border bg-card p-4 shadow-sm">
              <p className="text-xs text-muted-foreground">Client Paid</p>
              <p className="mt-1 text-lg font-bold text-primary">
                {payments.currency} {payments.amount_paid.toLocaleString()}
              </p>
            </div>
            <div className="rounded-2xl border bg-card p-4 shadow-sm">
              <p className="text-xs text-muted-foreground">Pending</p>
              <p className="mt-1 text-lg font-bold text-warning-foreground">
                {payments.currency} {payments.amount_pending.toLocaleString()}
              </p>
            </div>
            <div className="rounded-2xl border bg-card p-4 shadow-sm">
              <p className="text-xs text-muted-foreground">Transferred to Freelancer</p>
              <p className="mt-1 text-lg font-bold text-foreground">
                {payments.currency} {payments.total_transferred_to_freelancer.toLocaleString()}
              </p>
            </div>
          </div>

          {role === 'FREELANCER' && (
            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-foreground">Linked Payout Account (Razorpay Route)</h2>
                  <p className="text-xs text-muted-foreground">
                    Status: <strong>{payoutAccount?.kyc_status || payments.payout_account_status}</strong>. Client payments and bank transfers are tracked independently.
                  </p>
                </div>
              </div>
              <form onSubmit={handleSavePayoutAccount} className="mt-3 flex flex-wrap gap-2">
                <input
                  type="text"
                  value={linkedAccountId}
                  onChange={(e) => setLinkedAccountId(e.target.value)}
                  placeholder="Razorpay Linked Account ID (e.g. acc_...)"
                  className="min-w-[240px] flex-1 rounded-xl border px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={accountLabel}
                  onChange={(e) => setAccountLabel(e.target.value)}
                  placeholder="Account label (optional)"
                  className="w-48 rounded-xl border px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy || linkedAccountId.trim().length < 4}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                >
                  Save Payout Account
                </button>
              </form>
            </section>
          )}

          {activeCheckout && role === 'CLIENT' && (
            <form onSubmit={handleManualVerify} className="rounded-2xl border border-warning bg-warning-soft/70 p-5 space-y-3">
              <h3 className="text-sm font-bold text-warning-foreground">
                Verify Gateway Payment — {activeCheckout.milestone_title} ({activeCheckout.currency} {activeCheckout.amount.toLocaleString()})
              </h3>
              <p className="text-xs text-warning-foreground">
                Order ID: <code>{activeCheckout.gateway_order_id}</code> · Transaction: <code>{activeCheckout.internal_transaction_id}</code>
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={verifyPaymentId}
                  onChange={(e) => setVerifyPaymentId(e.target.value)}
                  placeholder="Razorpay Payment ID (pay_...)"
                  className="rounded-xl border bg-card px-3 py-2 text-xs"
                  required
                />
                <input
                  type="text"
                  value={verifySignature}
                  onChange={(e) => setVerifySignature(e.target.value)}
                  placeholder="Razorpay Signature (HMAC-SHA256)"
                  className="rounded-xl border bg-card px-3 py-2 text-xs"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
              >
                Verify &amp; Record Payment
              </button>
            </form>
          )}

          <div className="space-y-3">
            {payments.obligations.map((obl) => {
              const canPay =
                role === 'CLIENT' &&
                ['DUE', 'CHECKOUT_CREATED', 'FAILED', 'CANCELLED'].includes(obl.status) &&
                obl.gross_amount > 0

              return (
                <div key={obl.payment_obligation_id} className="rounded-2xl border bg-card p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">
                        {obl.milestone_id} {obl.linked_phase_id ? `· ${obl.linked_phase_id}` : ''}
                      </p>
                      <h3 className="mt-0.5 text-base font-bold text-foreground">{obl.milestone_title}</h3>
                      <p className="mt-1 text-xs text-muted-foreground">{obl.due_condition}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-bold text-foreground">
                        {obl.currency} {obl.gross_amount.toLocaleString()}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Client: <strong>{obl.status.replaceAll('_', ' ')}</strong> · Transfer:{' '}
                        <strong>{obl.transfer_status.replaceAll('_', ' ')}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    {canPay && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleStartCheckout(obl.milestone_id)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        Pay Milestone
                      </button>
                    )}
                    {obl.latest_transaction && (
                      <button
                        type="button"
                        onClick={() => void handleViewReceipt(obl.latest_transaction!.internal_transaction_id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                      >
                        <Receipt className="h-3.5 w-3.5" />
                        View Receipt
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          {receiptData && (
            <div className="rounded-2xl border border-border bg-accent/50 p-5 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-accent-foreground">Payment Receipt</h3>
                <button type="button" onClick={() => setReceiptData(null)} className="text-primary underline">
                  Close
                </button>
              </div>
              <pre className="mt-2 overflow-auto rounded-xl border bg-card p-3 text-[11px]">
                {JSON.stringify(receiptData, null, 2)}
              </pre>
            </div>
          )}
        </div>
      ) : null
      )}

      {/* TAB 4: PROJECT CHAT */}
      {activeTab === 'chat' && (
        <section className="rounded-2xl border bg-card p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-foreground">Project Chat</h2>
              <p className="text-xs text-muted-foreground">
                Discuss active phases, deliverables, revisions, and payment milestones with full history preserved.
              </p>
            </div>
            <select
              value={chatPhaseRef}
              onChange={(e) => setChatPhaseRef(e.target.value)}
              className="rounded-xl border px-3 py-1.5 text-xs"
            >
              <option value="">General Project Discussion</option>
              {detail.phases.map((p) => (
                <option key={p.id} value={`${p.id}: ${p.name}`}>
                  Discussion — {p.id}: {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="max-h-96 space-y-2.5 overflow-y-auto rounded-xl border bg-muted p-4">
            {chatError ? (
              <p className="text-center text-xs text-destructive">{chatError}</p>
            ) : chatMessages.length === 0 ? (
              <p className="text-center text-xs text-muted-foreground">No messages yet. Start a phase-linked discussion below.</p>
            ) : (
              chatMessages.map((msg) => (
                <div key={msg.id} className="rounded-xl border bg-card p-3 text-xs">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <strong className="text-foreground">{msg.sender_name} ({msg.sender_role})</strong>
                    <span>{new Date(msg.created_at).toLocaleString()}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-foreground">{msg.content}</p>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSendChat} className="flex gap-2">
            <input
              type="text"
              value={chatDraft}
              onChange={(e) => setChatDraft(e.target.value)}
              placeholder="Write a message..."
              className="flex-1 rounded-xl border px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={busy || !chatDraft.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              Send
            </button>
          </form>
        </section>
      )}

      {/* TAB 5: DELIVERABLES & DOCUMENTS */}
      {activeTab === 'deliverables' && (
        <div className="space-y-6">
          {role === 'FREELANCER' && (
            <form onSubmit={handleSubmitDeliverables} className="rounded-2xl border bg-card p-5 shadow-sm space-y-3">
              <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
                <Upload className="h-4 w-4 text-primary" />
                Submit Phase Deliverables
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-foreground">Target Phase</label>
                  <select
                    value={subPhaseId}
                    onChange={(e) => setSubPhaseId(e.target.value)}
                    className="mt-1 w-full rounded-xl border px-3 py-2 text-xs"
                  >
                    {detail.phases.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id}: {p.name} ({(p.status || 'UPCOMING').replaceAll('_', ' ')})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-foreground">Deliverable Link (Repo / Staging / Drive)</label>
                  <input
                    type="url"
                    value={subLink}
                    onChange={(e) => setSubLink(e.target.value)}
                    placeholder="https://..."
                    className="mt-1 w-full rounded-xl border px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-foreground">Deliverable Summary *</label>
                <textarea
                  rows={3}
                  value={subDesc}
                  onChange={(e) => setSubDesc(e.target.value)}
                  placeholder="Describe completed work, testing notes, and verification steps..."
                  className="mt-1 w-full rounded-xl border px-3 py-2 text-xs"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={busy || subDesc.trim().length < 5}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                Submit Deliverables for Review
              </button>
            </form>
          )}

          <div className="space-y-3">
            {detail.submissions.length === 0 ? (
              <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-xs text-muted-foreground">
                No deliverable submissions recorded yet.
              </div>
            ) : (
              detail.submissions.map((sub) => (
                <article key={sub.submission_id} className="rounded-2xl border bg-card p-5 shadow-sm space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                        {sub.phase_id} · Submission v{sub.version}
                      </span>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Submitted by {sub.freelancer_name || 'Freelancer'} on {new Date(sub.submitted_at).toLocaleString()}
                      </p>
                    </div>
                    <span className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                      {sub.review_status.replaceAll('_', ' ')}
                    </span>
                  </div>
                  <p className="text-sm text-foreground">{sub.description}</p>
                  {sub.links.length > 0 && (
                    <div className="flex flex-wrap gap-2 text-xs">
                      {sub.links.map((l) => (
                        <a key={l} href={l} target="_blank" rel="noreferrer" className="text-primary underline">
                          {l}
                        </a>
                      ))}
                    </div>
                  )}
                  {sub.client_feedback && (
                    <p className="rounded-xl border border-warning bg-warning-soft p-3 text-xs text-warning-foreground">
                      <strong>Client Review Feedback:</strong> {sub.client_feedback}
                    </p>
                  )}

                  {role === 'CLIENT' && sub.review_status === 'PENDING_REVIEW' && (
                    <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                      <input
                        type="text"
                        value={revFeedback[sub.submission_id] ?? ''}
                        onChange={(e) => setRevFeedback((prev) => ({ ...prev, [sub.submission_id]: e.target.value }))}
                        placeholder="Feedback (required if requesting revision)..."
                        className="min-w-[220px] flex-1 rounded-xl border px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReviewSubmission(sub.submission_id, 'APPROVED')}
                        className="inline-flex items-center gap-1 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Approve Deliverables
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReviewSubmission(sub.submission_id, 'REVISION_REQUIRED')}
                        className="inline-flex items-center gap-1 rounded-xl border border-destructive bg-card px-3.5 py-2 text-xs font-semibold text-destructive hover:bg-destructive-soft"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Request Revision
                      </button>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 6: AGREEMENT & CHANGE REQUESTS */}
      {activeTab === 'agreement' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-5 shadow-sm">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 text-success" />
              <div>
                <h2 className="text-base font-bold text-foreground">Executed Project Services Agreement</h2>
                <p className="text-xs text-muted-foreground">
                  Reference: {detail.agreement_reference || detail.agreement_id} · Version {detail.agreement_version}
                </p>
              </div>
            </div>
            <Link
              href={`/dashboard/agreements/${encodeURIComponent(detail.agreement_id)}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
            >
              <FileText className="h-3.5 w-3.5" />
              View Signed Agreement
            </Link>
          </div>

          <form onSubmit={handleCreateChangeRequest} className="rounded-2xl border bg-card p-5 shadow-sm space-y-3">
            <h3 className="text-sm font-bold text-foreground">Propose Scope / Schedule Change Request</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="text"
                value={crTitle}
                onChange={(e) => setCrTitle(e.target.value)}
                placeholder="Change title"
                className="sm:col-span-2 rounded-xl border px-3 py-2 text-xs"
                required
              />
              <select
                value={crType}
                onChange={(e) => setCrType(e.target.value as 'SCOPE' | 'TIMELINE' | 'MILESTONE' | 'COMMERCIAL')}
                className="rounded-xl border px-3 py-2 text-xs"
              >
                <option value="SCOPE">Scope</option>
                <option value="TIMELINE">Timeline</option>
                <option value="MILESTONE">Milestone</option>
                <option value="COMMERCIAL">Commercial</option>
              </select>
            </div>
            <textarea
              rows={2}
              value={crDesc}
              onChange={(e) => setCrDesc(e.target.value)}
              placeholder="Describe the proposed change and reason..."
              className="w-full rounded-xl border px-3 py-2 text-xs"
              required
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
            >
              Submit Change Request
            </button>
          </form>

          {detail.change_requests.length > 0 && (
            <div className="space-y-2">
              {detail.change_requests.map((cr, idx) => (
                <div key={String(cr.change_request_id || idx)} className="rounded-xl border bg-card p-4 text-xs">
                  <div className="flex items-center justify-between font-semibold">
                    <span>{String(cr.title)} ({String(cr.change_type)})</span>
                    <span className="text-primary">{String(cr.status)}</span>
                  </div>
                  <p className="mt-1 text-muted-foreground">{String(cr.description)}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
