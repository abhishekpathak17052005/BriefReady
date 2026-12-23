'use client'

import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, Loader2, Pencil, RefreshCw, Sparkles, X } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import {
  generateSessionCostProposalDraft,
  getSessionCostProposal,
  submitSessionCostProposal,
  type CostLineItem,
  type FeasibilityReport,
  type ProjectCostCurrency,
  type ProjectCostProposal,
  type ProjectCostProposalDraft,
} from '@/lib/clarification-api'
import { safeFeasibilityErrorMessage } from '@/lib/feasibility'

type EstimateItem = {
  category: CostLineItem['category']
  area: string
  amount: string
  description: string
  necessity: CostLineItem['necessity']
  isRecurring: boolean
  effortHoursMin: number
  effortHoursMax: number
  calculationBasis: string
  includeInQuote: boolean
}

const CURRENCIES: ProjectCostCurrency[] = ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD']

function formatAmount(amount: number, currency: ProjectCostCurrency) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amount)
}

function rowsFromReport(report: FeasibilityReport | null, proposal?: ProjectCostProposal | null): EstimateItem[] {
  const savedByCategory = new Map<CostLineItem['category'], ProjectCostProposal['items'][number]>()
  for (const item of proposal?.items ?? []) {
    if (item.category) savedByCategory.set(item.category, item)
  }
  return (report?.cost_estimate?.line_items ?? []).map((line) => ({
    category: line.category,
    area: line.label,
    amount: savedByCategory.has(line.category) ? String(savedByCategory.get(line.category)?.amount ?? '') : '',
    description: line.description,
    necessity: line.necessity,
    isRecurring: line.is_recurring,
    effortHoursMin: line.effort_hours_min,
    effortHoursMax: line.effort_hours_max,
    calculationBasis: line.calculation_basis,
    includeInQuote: line.necessity === 'required' || savedByCategory.has(line.category),
  }))
}

export function FreelancerCostEstimate({
  sessionId,
  report,
  onRefreshReport,
}: {
  sessionId: string
  report: FeasibilityReport | null
  onRefreshReport?: () => Promise<FeasibilityReport | null | void> | FeasibilityReport | null | void
}) {
  const [proposal, setProposal] = useState<ProjectCostProposal | null>(null)
  const [editingProposalId, setEditingProposalId] = useState<string | null>(null)
  const [draft, setDraft] = useState<ProjectCostProposalDraft | null>(null)
  const [items, setItems] = useState<EstimateItem[]>([])
  const [currency, setCurrency] = useState<ProjectCostCurrency>('INR')
  const [loading, setLoading] = useState(true)
  const [refreshingReport, setRefreshingReport] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const reportWorkstreamSignature = (report?.cost_estimate?.line_items ?? [])
    .map((line) => `${line.category}:${line.necessity}:${line.effort_hours_min}:${line.effort_hours_max}:${line.is_recurring}`)
    .join('|')

  useEffect(() => {
    if (!report?.report_id) {
      setItems([])
      return
    }
    setItems(rowsFromReport(report))
    setDraft(null)
    setEditingProposalId(null)
  }, [report?.report_id, reportWorkstreamSignature])

  useEffect(() => {
    if (!sessionId) return
    let cancelled = false
    setLoading(true)
    setError('')
    void getSessionCostProposal(sessionId)
      .then((saved) => {
        if (cancelled) return
        setProposal(saved)
        if (saved) setCurrency(saved.currency)
        if (!saved || saved.status === 'rejected' || saved.is_stale) setItems(rowsFromReport(report))
      })
      .catch((cause) => {
        if (!cancelled) setError(safeFeasibilityErrorMessage(cause, 'The project estimate could not be loaded.'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [sessionId, report?.report_id, report?.is_stale])

  const activeProposal = Boolean(proposal && !proposal.is_stale && (proposal.status === 'pending' || proposal.status === 'approved'))
  const editingPendingProposal = Boolean(editingProposalId && proposal?.status === 'pending' && !proposal.is_stale)
  const canPrepare = Boolean(report && !report.is_stale && (!activeProposal || editingPendingProposal))
  const includedItems = items.filter((item) => item.necessity === 'required' || item.includeInQuote)
  const oneTimeTotal = useMemo(
    () => Math.round(includedItems.filter((item) => !item.isRecurring).reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100) / 100,
    [includedItems],
  )
  const monthlyTotal = useMemo(
    () => Math.round(includedItems.filter((item) => item.isRecurring).reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100) / 100,
    [includedItems],
  )

  function updateItem(category: EstimateItem['category'], update: Partial<EstimateItem>) {
    setItems((current) => current.map((item) => item.category === category ? { ...item, ...update } : item))
    setDraft(null)
    setMessage('')
  }

  async function generateDraft() {
    if (!report || !canPrepare || generating || sending) return
    const requiredItems = items.filter((item) => item.necessity === 'required')
    const pricedItems = includedItems.filter((item) => item.amount.trim())
    if (!requiredItems.length || requiredItems.some((item) => !item.amount.trim() || !Number.isFinite(Number(item.amount)) || Number(item.amount) <= 0)) {
      setError('Enter a positive price for every required workstream in the feasibility report.')
      return
    }
    if (includedItems.some((item) => !item.amount.trim() || !Number.isFinite(Number(item.amount)) || Number(item.amount) <= 0)) {
      setError('Enter a positive price for each optional workstream you include, or leave it excluded.')
      return
    }
    if (!pricedItems.length) {
      setError('The feasibility report does not contain any workstreams to price.')
      return
    }

    setGenerating(true)
    setError('')
    setMessage('')
    try {
      const generated = await generateSessionCostProposalDraft(sessionId, {
        source_feasibility_report_id: report.report_id,
        currency,
        items: pricedItems.map((item) => ({
          category: item.category,
          amount: Number(item.amount),
          description: item.description,
        })),
      })
      setDraft(generated)
    } catch (cause) {
      setError(safeFeasibilityErrorMessage(cause, 'AI could not prepare this estimate. Your entered prices are still here; retry when ready.'))
    } finally {
      setGenerating(false)
    }
  }

  async function refreshReportStatus() {
    if (!onRefreshReport || refreshingReport) return
    setRefreshingReport(true)
    setError('')
    setMessage('')
    try {
      const latest = await onRefreshReport()
      if (!latest) {
        setError('Could not load the latest feasibility report. Try refreshing again.')
        return
      }
      const savedProposalForReport = proposal?.source_feasibility_report_id === latest.report_id
        ? proposal
        : null
      setItems(rowsFromReport(latest, savedProposalForReport))
      setDraft(null)
      setEditingProposalId(null)
      if (latest.report_id !== report?.report_id && !latest.is_stale) {
        setMessage(`Feasibility report v${latest.report_version} is current. A new estimate will use this version.`)
      } else if (latest.is_stale) {
        setMessage('No current feasibility version is available yet. Ask the client to reassess the project, then check again.')
      } else {
        setMessage(`Feasibility report v${latest.report_version} is current. You can prepare an estimate for this version.`)
      }
    } finally {
      setRefreshingReport(false)
    }
  }

  async function approveAndSend() {
    if (!draft || sending || generating) return
    setSending(true)
    setError('')
    setMessage('')
    try {
      const saved = await submitSessionCostProposal(sessionId, {
        source_feasibility_report_id: draft.source_feasibility_report_id,
        currency: draft.currency,
        supersedes_proposal_id: editingProposalId ?? undefined,
        items: draft.items.flatMap((item) => item.category ? [{
          category: item.category,
          amount: item.amount,
          description: item.description,
        }] : []),
        title: draft.title,
        summary: draft.summary,
        assumptions: draft.assumptions,
        exclusions: draft.exclusions,
      })
      setProposal(saved)
      setEditingProposalId(null)
      setDraft(null)
      setMessage(editingProposalId
        ? 'The revised estimate was saved as a new version and sent to the client.'
        : 'You approved the estimate and sent it to the client for review.')
    } catch (cause) {
      setError(safeFeasibilityErrorMessage(cause, 'The estimate could not be sent. Review it and try again.'))
    } finally {
      setSending(false)
    }
  }

  function renderItems(quoteItems: ProjectCostProposal['items'], quoteCurrency: ProjectCostCurrency) {
    return (
      <div className="mt-3 divide-y divide-slate-100 rounded-lg border border-border">
        {quoteItems.map((item, index) => (
          <div key={`${item.category ?? item.area}-${index}`} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2.5 text-sm">
            <div>
              <p className="font-semibold text-foreground">{item.area}{item.is_recurring ? ' · monthly' : ''}</p>
              {item.effort_hours_min !== null && item.effort_hours_max !== null && <p className="mt-0.5 text-[11px] text-muted-foreground">{item.effort_hours_min}–{item.effort_hours_max} estimated hours</p>}
              {item.description && <p className="mt-0.5 text-xs text-muted-foreground">{item.description}</p>}
            </div>
            <span className="font-semibold tabular-nums text-foreground">{formatAmount(item.amount, quoteCurrency)}{item.is_recurring ? '/mo' : ''}</span>
          </div>
        ))}
      </div>
    )
  }

  return (
    <section aria-labelledby="freelancer-estimate-heading" className="glass-panel rounded-2xl border p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 pb-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary">Freelancer estimate</p>
          <h2 id="freelancer-estimate-heading" className="mt-1 text-lg font-semibold">Price the feasibility workstreams</h2>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-muted-foreground">
            Work areas, scope, and estimated hours come from the current feasibility report. Add your price for each required workstream; optional monthly work is quoted separately.
          </p>
          {report && (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <p className="text-[11px] font-medium text-muted-foreground">Pricing source: feasibility report v{report.report_version} · {report.report_id}</p>
              {onRefreshReport && (
                <button
                  type="button"
                  disabled={refreshingReport}
                  onClick={() => void refreshReportStatus()}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-60"
                >
                  <RefreshCw className={`size-3 ${refreshingReport ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {refreshingReport ? 'Loading…' : 'Load latest report'}
                </button>
              )}
            </div>
          )}
        </div>
        {proposal && (
          <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold capitalize ${
            proposal.status === 'approved'
              ? 'border-success bg-success-soft text-success'
              : proposal.status === 'rejected'
                ? 'border-destructive bg-destructive-soft text-destructive'
                : 'border-warning bg-warning-soft text-warning-foreground'
          }`}>
            {proposal.is_stale ? 'Outdated estimate' : proposal.status === 'pending' ? 'With client for review' : proposal.status}
          </span>
        )}
      </div>

      {loading && <p role="status" className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />Loading estimate status…</p>}
      {error && <p role="alert" className="mt-3 rounded-lg border border-destructive bg-destructive-soft px-3 py-2 text-sm text-destructive">{error}</p>}
      {message && <p role="status" className="mt-3 rounded-lg border border-success bg-success-soft px-3 py-2 text-sm text-success">{message}</p>}

      {!report && !loading && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning bg-warning-soft/70 p-3">
          <p className="text-sm text-warning-foreground">A current feasibility report is required before you can prepare a cost proposal.</p>
          <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/feasibility`} className="inline-flex items-center gap-1.5 rounded-lg border border-warning bg-card px-3 py-2 text-xs font-semibold text-warning-foreground">
            View feasibility report <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}
      {report?.is_stale && (
        <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning bg-warning-soft/70 p-3 text-sm text-warning-foreground">
          <p>Feasibility report v{report.report_version} is outdated. Ask the client to reassess the project, then load the latest report above.</p>
        </div>
      )}

      {proposal?.is_stale && report && !report.is_stale && (
        <p role="status" className="mt-4 rounded-lg border border-success bg-success-soft px-3 py-2 text-sm text-success">
          A current feasibility report v{report.report_version} is ready. Your next estimate will use this version; the previous estimate remains in history.
        </p>
      )}

      {editingPendingProposal && !draft && (
        <p role="status" className="mt-4 rounded-lg border border-info bg-info-soft px-3 py-2 text-sm text-info">
          Edit the prices below. Sending creates a new proposal version; the version already sent to the client remains in the history.
        </p>
      )}

      {proposal && !proposal.is_stale && !editingPendingProposal && (
        <article className="mt-4 rounded-xl border border-border bg-card/85 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold text-foreground">{proposal.title} · v{proposal.version}</h3>
              <p className="mt-1 text-xs text-muted-foreground">{proposal.summary}</p>
            </div>
            <div className="text-right text-lg font-bold tabular-nums text-primary">
              <p>{formatAmount(proposal.total_amount, proposal.currency)} one-time</p>
              {proposal.monthly_recurring_amount > 0 && <p className="mt-0.5 text-sm">+ {formatAmount(proposal.monthly_recurring_amount, proposal.currency)}/month</p>}
            </div>
          </div>
          {renderItems(proposal.items, proposal.currency)}
          <div className="flex flex-wrap justify-between gap-2 bg-muted px-3 py-2.5 text-sm font-bold text-foreground">
            <span>One-time total</span><span>{formatAmount(proposal.total_amount, proposal.currency)}</span>
            {proposal.monthly_recurring_amount > 0 && <><span className="basis-full border-t border-border pt-2">Monthly recurring</span><span>{formatAmount(proposal.monthly_recurring_amount, proposal.currency)}/month</span></>}
          </div>
          {(proposal.status === 'pending' || proposal.status === 'approved') && (
            <p className="mt-3 text-xs text-muted-foreground">{proposal.status === 'pending' ? 'The client has been notified and can approve or reject this estimate.' : 'The client approved this estimate.'}</p>
          )}
          {proposal.status === 'pending' && (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                disabled={!report || report.is_stale || loading || generating || sending}
                onClick={() => {
                  setItems(rowsFromReport(report, proposal))
                  setEditingProposalId(proposal.proposal_id)
                  setDraft(null)
                  setError('')
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-accent-foreground hover:bg-accent disabled:opacity-50"
              >
                <Pencil className="size-3.5" aria-hidden="true" />Edit prices
              </button>
            </div>
          )}
          {proposal.status === 'rejected' && proposal.decision_note && <p className="mt-3 text-xs text-muted-foreground"><strong>Client feedback:</strong> {proposal.decision_note}</p>}
        </article>
      )}

      {canPrepare && !draft && (
        <div className="mt-4 rounded-xl border border-border bg-card/80 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Feasibility workstreams</h3>
              <p className="mt-1 text-xs text-muted-foreground">Required scope is priced from the report. Optional work can be included by selecting it; excluded work is not added to the quote.</p>
            </div>
            {editingPendingProposal && (
              <button type="button" disabled={generating || sending} onClick={() => { setEditingProposalId(null); setDraft(null); setItems(rowsFromReport(report, proposal)) }} className="inline-flex items-center gap-1 rounded-md border border-input bg-card px-2.5 py-2 text-xs font-semibold text-foreground">
                <X className="size-3.5" aria-hidden="true" />Cancel edit
              </button>
            )}
            <label className="text-xs font-semibold text-foreground">Currency
              <select value={currency} disabled={generating || sending} onChange={(event) => setCurrency(event.target.value as ProjectCostCurrency)} className="ml-2 rounded-md border border-input bg-card px-2.5 py-2 text-xs">
                {CURRENCIES.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          </div>
          {!items.length && <p className="mt-3 rounded-lg border border-warning bg-warning-soft p-3 text-sm text-warning-foreground">This feasibility report has no workstream estimates to price. Ask the project owner to reassess the report.</p>}
          <div className="mt-3 space-y-2">
            {items.map((item) => {
              const isOptional = item.necessity !== 'required'
              const included = !isOptional || item.includeInQuote
              return (
                <div key={item.category} className="rounded-lg border border-border bg-muted/60 p-3">
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,0.42fr)]">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-semibold text-foreground">{item.area}</h4>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${item.necessity === 'required' ? 'border-border bg-accent text-primary' : 'border-border bg-card text-muted-foreground'}`}>
                          {item.necessity === 'required' ? 'Required' : item.isRecurring ? 'Optional · monthly' : 'Optional'}
                        </span>
                        {item.necessity === 'required' && <span className="text-[11px] text-muted-foreground">{item.effortHoursMin}–{item.effortHoursMax} hours</span>}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{item.description}</p>
                      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{item.calculationBasis}</p>
                      {isOptional && (
                        <label className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-foreground">
                          <input type="checkbox" checked={item.includeInQuote} disabled={generating || sending} onChange={(event) => updateItem(item.category, { includeInQuote: event.target.checked })} />
                          Include this optional work
                        </label>
                      )}
                      {isOptional && item.effortHoursMax <= 0 && (
                        <p className="mt-2 text-[11px] text-muted-foreground">The feasibility report did not estimate hours for this optional add-on. Enter your price and select it only if you want to propose it.</p>
                      )}
                    </div>
                    {(included || isOptional) && (
                      <label className="text-[11px] font-semibold text-muted-foreground">{item.isRecurring ? `Monthly price (${currency})` : isOptional ? `Optional price (${currency})` : `Your price (${currency})`}
                        <input type="number" inputMode="decimal" min="0.01" max="1000000000" step="0.01" value={item.amount} disabled={generating || sending} onChange={(event) => updateItem(item.category, { amount: event.target.value })} placeholder="Enter price" className="mt-1 min-h-11 w-full rounded-md border border-input bg-card px-2.5 py-2.5 text-sm font-normal text-foreground" />
                      </label>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          <div className="mt-3 flex flex-wrap justify-end gap-x-5 gap-y-1 text-sm font-bold text-foreground">
            <p>One-time total: {formatAmount(oneTimeTotal, currency)}</p>
            {monthlyTotal > 0 && <p>Monthly recurring: {formatAmount(monthlyTotal, currency)}/month</p>}
          </div>
          <div className="mt-4 flex justify-end">
            <button type="button" disabled={!canPrepare || loading || generating || sending || !items.length} onClick={() => void generateDraft()} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:px-4">
              {generating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Sparkles className="size-4" aria-hidden="true" />}
              {generating ? 'Preparing estimate…' : 'Generate estimate document with AI'}
            </button>
          </div>
        </div>
      )}

      {draft && (
        <article className="mt-4 rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-primary"><Sparkles className="mr-1 inline size-3.5" aria-hidden="true" />AI-generated draft · review before sending</p>
              <h3 className="mt-1 text-lg font-bold text-foreground">{draft.title}</h3>
              <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">{draft.summary}</p>
            </div>
            <div className="text-right text-xl font-bold tabular-nums text-primary">
              <p>{formatAmount(draft.total_amount, draft.currency)} one-time</p>
              {draft.monthly_recurring_amount > 0 && <p className="mt-0.5 text-sm">+ {formatAmount(draft.monthly_recurring_amount, draft.currency)}/month</p>}
            </div>
          </div>
          {renderItems(draft.items, draft.currency)}
          <div className="flex flex-wrap justify-between gap-2 bg-muted px-3 py-2.5 text-sm font-bold text-foreground">
            <span>One-time total</span><span>{formatAmount(draft.total_amount, draft.currency)}</span>
            {draft.monthly_recurring_amount > 0 && <><span className="basis-full border-t border-border pt-2">Monthly recurring</span><span>{formatAmount(draft.monthly_recurring_amount, draft.currency)}/month</span></>}
          </div>
          {(draft.assumptions.length > 0 || draft.exclusions.length > 0) && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {draft.assumptions.length > 0 && <div className="rounded-lg bg-muted p-3"><h4 className="text-xs font-semibold text-foreground">Assumptions</h4><ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-muted-foreground">{draft.assumptions.map((entry, index) => <li key={index}>{entry}</li>)}</ul></div>}
              {draft.exclusions.length > 0 && <div className="rounded-lg bg-muted p-3"><h4 className="text-xs font-semibold text-foreground">Not included</h4><ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-muted-foreground">{draft.exclusions.map((entry, index) => <li key={index}>{entry}</li>)}</ul></div>}
            </div>
          )}
          <p className="mt-3 text-[11px] text-muted-foreground">Prices are your entries; AI does not set or change them. This proposal does not collect payment.</p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" disabled={sending} onClick={() => setDraft(null)} className="rounded-lg border border-input bg-card px-3.5 py-2 text-xs font-semibold text-foreground">Edit estimate</button>
            <button type="button" disabled={sending} onClick={() => void approveAndSend()} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">
              {sending ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Check className="size-3.5" aria-hidden="true" />}
              {sending ? 'Sending to client…' : 'Approve & send to client'}
            </button>
          </div>
        </article>
      )}
      <p className="mt-3 text-[11px] text-muted-foreground">The client reviews and approves or rejects the proposal. This records an estimate only; it does not collect payment.</p>
    </section>
  )
}
