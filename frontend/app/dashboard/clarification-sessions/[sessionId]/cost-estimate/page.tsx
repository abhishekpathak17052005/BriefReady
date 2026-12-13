'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, CircleDollarSign, Loader2, RefreshCw } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { useAuth } from '@/components/auth/auth-provider'
import { FreelancerCostEstimate } from '@/components/app/freelancer-cost-estimate'
import { ProjectChatSection } from '@/components/app/project-chat-section'
import {
  decideSessionCostProposal,
  getClarificationSession,
  getSessionCostProposal,
  getSessionFeasibility,
  listClientProposals,
  type ClarificationSession,
  type ClientProposalSummaryItem,
  type FeasibilityReport,
  type ProjectCostCurrency,
  type ProjectCostProposal,
} from '@/lib/clarification-api'
import { ProjectWorkflowProgress } from '@/components/app/project-workflow'
import { formatWorkflowStatusBadge, getClientProposalResumeTarget } from '@/lib/proposal-resume'

function formatAmount(amount: number, currency: ProjectCostCurrency) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount)
}

export default function ProjectCostEstimatePage() {
  const { sessionId = '' } = useParams()
  const { user } = useAuth()
  const [session, setSession] = useState<ClarificationSession | null>(null)
  const [report, setReport] = useState<FeasibilityReport | null>(null)
  const [proposal, setProposal] = useState<ProjectCostProposal | null>(null)
  const [clientProposals, setClientProposals] = useState<ClientProposalSummaryItem[]>([])
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [savingDecision, setSavingDecision] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async (quiet = false) => {
    if (!sessionId) return
    if (quiet) setRefreshing(true)
    else setLoading(true)
    setError('')
    try {
      const loadedSession = await getClarificationSession(sessionId)
      setSession(loadedSession)
      if (user?.role === 'FREELANCER') {
        const [reportResult, proposalResult] = await Promise.allSettled([
          getSessionFeasibility(loadedSession.session_id),
          getSessionCostProposal(loadedSession.session_id),
        ])
        if (reportResult.status === 'fulfilled') setReport(reportResult.value)
        if (proposalResult.status === 'fulfilled') setProposal(proposalResult.value)
        if (reportResult.status === 'rejected') throw reportResult.reason
        if (proposalResult.status === 'rejected') throw proposalResult.reason
      } else {
        const [latestProposal, proposalsRes] = await Promise.all([
          getSessionCostProposal(loadedSession.session_id),
          listClientProposals({ sessionId: loadedSession.session_id }).catch(() => ({ items: [] as ClientProposalSummaryItem[] })),
        ])
        setProposal(latestProposal)
        setClientProposals(proposalsRes.items)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The cost estimate could not be loaded. Try again.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [sessionId, user?.role])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    if ((user?.role !== 'CLIENT' && user?.role !== 'FREELANCER') || !sessionId) return
    let active = true
    const refreshProposal = async () => {
      try {
        const latestProposal = await getSessionCostProposal(sessionId)
        if (active) setProposal(latestProposal)
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'The cost estimate status could not be refreshed.')
      }
    }
    const timer = window.setInterval(() => { void refreshProposal() }, 5000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [sessionId, user?.role])

  useEffect(() => {
    const openProjectChat = () => {
      if (user?.role === 'CLIENT' || user?.role === 'FREELANCER' || user?.role === 'ADMIN') {
        setChatOpen(true)
        return
      }
      setMessage('Project chat is available for project participants.')
    }
    window.addEventListener('briefready:open-project-chat', openProjectChat)
    return () => window.removeEventListener('briefready:open-project-chat', openProjectChat)
  }, [user?.role])

  async function decide(decision: 'approved' | 'rejected') {
    if (!session || !proposal || savingDecision) return
    setSavingDecision(true)
    setError('')
    setMessage('')
    try {
      const updated = await decideSessionCostProposal(session.session_id, proposal.proposal_id, {
        version: proposal.version,
        decision,
        note: note.trim() || undefined,
      })
      setProposal(updated)
      setMessage(decision === 'approved' ? 'Cost estimate approved.' : 'Cost estimate rejected. The freelancer can submit a revised estimate.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your decision could not be saved. Refresh and try again.')
    } finally {
      setSavingDecision(false)
    }
  }

  const backHref = user?.role === 'CLIENT'
    ? `/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/feasibility`
    : `/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}`
  const canDecide = user?.role === 'CLIENT' && proposal?.status === 'pending' && !proposal.is_stale

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-col gap-4 pb-8">
      <Link href={backHref} className="inline-flex w-fit items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-primary">
        <ArrowLeft className="size-4" aria-hidden="true" /> Back to project
      </Link>

      {user?.role === 'CLIENT' && <ProjectWorkflowProgress activeStep={6} costApprovalComplete={proposal?.status === 'approved' && !proposal.is_stale} />}

      <header className="workflow-step-header flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-start gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800"><CircleDollarSign className="size-5" aria-hidden="true" /></span>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">Project cost estimate</p>
            <h1 className="mt-1 text-xl font-bold tracking-tight md:text-2xl">{user?.role === 'FREELANCER' ? 'Prepare the project estimate' : 'Cost estimate review'}</h1>
            <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">
              {session?.original_request || 'Review the freelancer’s cost proposal for this project.'}
            </p>
          </div>
        </div>
        {user?.role !== 'FREELANCER' && (
          <button type="button" onClick={() => void load(true)} disabled={refreshing} className="inline-flex h-10 items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3.5 text-sm font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-60">
            <RefreshCw className={`size-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" /> Refresh estimate
          </button>
        )}
      </header>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {message && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{message}</p>}

      {loading ? (
        <section role="status" className="glass-panel flex items-center justify-center gap-2 rounded-2xl border p-10 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading cost estimate…</section>
      ) : user?.role === 'FREELANCER' ? (
        <FreelancerCostEstimate sessionId={session?.session_id ?? sessionId} report={report} onRefreshReport={async () => {
          const latest = await getSessionFeasibility(session?.session_id ?? sessionId)
          setReport(latest)
          return latest
        }} />
      ) : error ? (
        <section className="glass-panel flex flex-col items-center rounded-2xl border p-10 text-center">
          <h2 className="text-lg font-semibold">The estimate could not be loaded</h2>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">Refresh to check the project cost proposal again.</p>
          <button type="button" disabled={refreshing} onClick={() => void load(true)} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-4 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-60"><RefreshCw className={`size-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" /> Try again</button>
        </section>
      ) : proposal ? (
        <section className="glass-panel rounded-2xl border border-emerald-200 p-5 md:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/60 pb-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-primary">Freelancer cost proposal · v{proposal.version}</p>
              <h2 className="mt-1 text-xl font-bold text-foreground">{proposal.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">Submitted by {proposal.freelancer_name} · {new Date(proposal.submitted_at).toLocaleString()}</p>
            </div>
            <span className={`rounded-full border px-3 py-1.5 text-xs font-semibold capitalize ${proposal.is_stale ? 'border-amber-300 bg-amber-50 text-amber-900' : proposal.status === 'approved' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : proposal.status === 'rejected' ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-blue-200 bg-blue-50 text-blue-900'}`}>
              {proposal.is_stale ? 'Based on an older feasibility report' : proposal.status}
            </span>
          </div>

          {proposal.summary && <p className="py-4 text-sm leading-relaxed text-muted-foreground">{proposal.summary}</p>}
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl bg-emerald-50/80 p-4">
            <div><p className="text-xs font-semibold uppercase tracking-wide text-emerald-900">One-time total</p><p className="mt-1 text-2xl font-bold tabular-nums text-emerald-900">{formatAmount(proposal.total_amount, proposal.currency)}</p></div>
            {proposal.monthly_recurring_amount > 0 && <div className="text-right"><p className="text-xs font-semibold uppercase tracking-wide text-emerald-900">Monthly recurring</p><p className="mt-1 text-lg font-bold tabular-nums text-emerald-900">{formatAmount(proposal.monthly_recurring_amount, proposal.currency)}/month</p></div>}
          </div>

          <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {proposal.items.map((item, index) => <article key={`${item.category ?? item.area}-${index}`} className="flex flex-wrap items-start justify-between gap-3 p-4">
              <div><h3 className="font-semibold text-slate-900">{item.area}{item.is_recurring ? ' · monthly' : ''}</h3>{item.effort_hours_min !== null && item.effort_hours_max !== null && <p className="mt-1 text-xs text-slate-500">{item.effort_hours_min}–{item.effort_hours_max} estimated hours</p>}{item.description && <p className="mt-1 text-sm text-slate-600">{item.description}</p>}</div>
              <p className="font-semibold tabular-nums text-slate-900">{formatAmount(item.amount, proposal.currency)}{item.is_recurring ? '/mo' : ''}</p>
            </article>)}
            <div className="flex justify-between bg-slate-50 px-4 py-3 text-sm font-bold text-slate-900"><span>One-time total</span><span>{formatAmount(proposal.total_amount, proposal.currency)}</span></div>
          </div>

          {(proposal.assumptions.length > 0 || proposal.exclusions.length > 0) && <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {proposal.assumptions.length > 0 && <div className="rounded-xl border bg-white p-4"><h3 className="text-sm font-semibold">Assumptions</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">{proposal.assumptions.map((entry, i) => <li key={i}>{entry}</li>)}</ul></div>}
            {proposal.exclusions.length > 0 && <div className="rounded-xl border bg-white p-4"><h3 className="text-sm font-semibold">Not included</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">{proposal.exclusions.map((entry, i) => <li key={i}>{entry}</li>)}</ul></div>}
          </div>}

          {proposal.decision_note && <p className="mt-4 rounded-lg border bg-white p-3 text-sm text-muted-foreground"><strong>Decision note:</strong> {proposal.decision_note}</p>}
          {proposal.is_stale && <p role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">This estimate uses an older feasibility report. Ask the project owner to reassess, then request an updated estimate.</p>}

          {canDecide && <div className="mt-5 border-t border-border/60 pt-4">
            <label htmlFor="cost-estimate-note" className="text-sm font-semibold text-foreground">Note to freelancer (optional)</label>
            <textarea id="cost-estimate-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} rows={3} disabled={savingDecision} placeholder="Add a note about your decision" className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-emerald-600" />
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <button type="button" disabled={savingDecision} onClick={() => void decide('rejected')} className="rounded-lg border border-rose-200 bg-white px-4 py-2.5 text-sm font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-60">Reject estimate</button>
              <button type="button" disabled={savingDecision} onClick={() => void decide('approved')} className="inline-flex items-center gap-2 rounded-lg bg-[#075B46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#094e3a] disabled:opacity-60"><CheckCircle2 className="size-4" aria-hidden="true" /> Approve estimate</button>
            </div>
          </div>}
          <p className="mt-4 text-xs text-muted-foreground">This records a project estimate only. BriefReady does not collect or process payment.</p>
        </section>
      ) : clientProposals.length > 0 ? (
        <section className="glass-panel rounded-2xl border p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-foreground">Active Proposals &amp; Agreements</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                A detailed workstream cost estimate appears after a freelancer is assigned. Meanwhile, manage your active proposal, negotiation, or agreement below.
              </p>
            </div>
            <button type="button" disabled={refreshing} onClick={() => void load(true)} className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-60">
              <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" /> Check estimate again
            </button>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {clientProposals.map((item) => {
              const badge = formatWorkflowStatusBadge(item.workflow_status)
              const resume = getClientProposalResumeTarget(item)
              return (
                <article key={item.request_id} className="rounded-xl border border-emerald-200 bg-white p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-foreground">{item.freelancer_name || 'Freelancer'}</span>
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-900">{badge.label}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {item.latest_budget != null ? `${item.latest_currency || 'INR'} ${item.latest_budget.toLocaleString()}` : 'Budget not set'}
                    {item.latest_duration != null ? ` · ${item.latest_duration} ${item.latest_duration_unit || 'days'}` : ''}
                  </p>
                  <p className="text-xs text-muted-foreground">Next: {item.next_action}</p>
                  <Link href={resume.path} className="inline-flex items-center rounded-lg bg-[#075B46] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#094e3a]">
                    {resume.label} →
                  </Link>
                </article>
              )
            })}
          </div>
        </section>
      ) : (
        <section className="glass-panel flex flex-col items-center rounded-2xl border p-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-800"><CircleDollarSign className="size-6" aria-hidden="true" /></span>
          <h2 className="mt-3 text-lg font-semibold">No estimate was submitted for this project</h2>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">Select a freelancer and send a work proposal to begin commercial negotiation, or check again once the assigned freelancer submits a workstream cost estimate.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/assign-freelancers`} className="inline-flex items-center gap-2 rounded-lg bg-[#075B46] px-4 py-2 text-sm font-semibold text-white hover:bg-[#094e3a]">
              Find Freelancer &amp; Send Proposal →
            </Link>
            <button type="button" disabled={refreshing} onClick={() => void load(true)} className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-4 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-60"><RefreshCw className={`size-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" /> Check again</button>
          </div>
        </section>
      )}

      {chatOpen && session && user?.id && (user.role === 'CLIENT' || user.role === 'FREELANCER' || user.role === 'ADMIN') && (
        <ProjectChatSection sessionId={session.session_id} currentUserId={user.id} onClose={() => setChatOpen(false)} />
      )}
    </main>
  )
}
