'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { CheckCircle2, Loader2, Plus, Trash2, XCircle } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-provider'
import {
  createMilestoneProposal,
  decideMilestoneProposal,
  listMilestoneProposals,
  type MilestoneProposalItemInput,
  type MilestoneProposalResponse,
} from '@/lib/clarification-api'

type DraftRow = {
  title: string
  description: string
  deliverablesText: string
  amount: string
  start_date: string
  due_date: string
  criteriaText: string
  revision_allowance: number
}

export function MilestoneProposalPanel({
  requestId,
  defaultTotal,
  defaultCurrency = 'INR',
  onUpdated,
}: {
  requestId: string
  defaultTotal?: number | null
  defaultCurrency?: string
  onUpdated?: () => void
}) {
  const { user } = useAuth()
  const [proposals, setProposals] = useState<MilestoneProposalResponse[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showBuilder, setShowBuilder] = useState(false)

  const [totalAmount, setTotalAmount] = useState(defaultTotal ? String(defaultTotal) : '')
  const [currency, setCurrency] = useState(defaultCurrency || 'INR')
  const [changeSummary, setChangeSummary] = useState('')
  const [decisionComment, setDecisionComment] = useState('')
  const [rows, setRows] = useState<DraftRow[]>([
    {
      title: 'Milestone 1 — Discovery & Architecture',
      description: 'Finalize technical setup, architecture, and core UI wireframes.',
      deliverablesText: 'Setup repository, Architecture doc',
      amount: defaultTotal ? String(Math.round(defaultTotal * 0.4)) : '',
      start_date: '',
      due_date: '',
      criteriaText: 'Client approves initial setup and wireframes',
      revision_allowance: 2,
    },
    {
      title: 'Milestone 2 — Final Delivery & Handover',
      description: 'Complete full implementation, testing, and production handover.',
      deliverablesText: 'Completed application, Deployment handover',
      amount: defaultTotal ? String(Math.round(defaultTotal * 0.6)) : '',
      start_date: '',
      due_date: '',
      criteriaText: 'All acceptance tests pass',
      revision_allowance: 2,
    },
  ])

  const load = useCallback(async () => {
    if (!requestId) return
    setLoading(true)
    try {
      const items = await listMilestoneProposals(requestId)
      setProposals(items)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load milestone proposals.')
    } finally {
      setLoading(false)
    }
  }, [requestId])

  useEffect(() => {
    void load()
  }, [load])

  const accepted = proposals.find((p) => p.status === 'ACCEPTED')
  const latest = proposals[0]
  const totalNum = Number(totalAmount) || 0
  const allocated = rows.reduce((acc, r) => acc + (Number(r.amount) || 0), 0)
  const remaining = Math.round((totalNum - allocated) * 100) / 100

  async function handleSubmitProposal(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (totalNum <= 0) {
      setError('Enter a positive total project amount.')
      return
    }
    if (Math.abs(remaining) > 0.01) {
      setError(`Milestone amounts must equal ${currency} ${totalNum.toFixed(2)} (remaining: ${remaining.toFixed(2)}).`)
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const milestones: MilestoneProposalItemInput[] = rows.map((r, i) => ({
        milestone_id: `MS-${String(i + 1).padStart(2, '0')}`,
        sequence: i + 1,
        title: r.title.trim(),
        description: r.description.trim(),
        deliverables: r.deliverablesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        amount: Number(r.amount),
        start_date: r.start_date || null,
        due_date: r.due_date || null,
        acceptance_criteria: r.criteriaText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        revision_allowance: r.revision_allowance,
      }))
      await createMilestoneProposal(requestId, {
        total_amount: totalNum,
        currency,
        milestones,
        change_summary: changeSummary.trim() || undefined,
      })
      setShowBuilder(false)
      setChangeSummary('')
      setNotice('Milestone proposal version submitted.')
      await load()
      onUpdated?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit milestone proposal.')
    } finally {
      setBusy(false)
    }
  }

  async function handleDecision(proposalId: string, decision: 'ACCEPT' | 'REJECT' | 'REQUEST_CHANGES') {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await decideMilestoneProposal(requestId, proposalId, {
        decision,
        comment: decisionComment.trim() || undefined,
      })
      setDecisionComment('')
      setNotice(`Milestone proposal marked ${decision.toLowerCase()}.`)
      await load()
      onUpdated?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record decision.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-2xl border border-primary/10 bg-card p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-foreground">Proposed Milestone Structure</h3>
          <p className="text-xs text-muted-foreground">
            Mutually negotiate deliverable-backed payment milestones before signing the final agreement.
          </p>
        </div>
        {!accepted && (
          <button
            type="button"
            onClick={() => setShowBuilder((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            {showBuilder ? 'Close Builder' : latest ? 'Counter-Propose Milestones' : 'Propose Milestones'}
          </button>
        )}
      </div>

      {error && <p role="alert" className="rounded-xl border border-destructive bg-destructive-soft px-3 py-2 text-xs text-destructive">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-success bg-success-soft px-3 py-2 text-xs text-success">{notice}</p>}

      {showBuilder && !accepted && (
        <form onSubmit={handleSubmitProposal} className="space-y-4 rounded-xl border border-border bg-accent/30 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-foreground">Total Project Budget</label>
              <input
                type="number"
                min={1}
                step="0.01"
                value={totalAmount}
                onChange={(e) => setTotalAmount(e.target.value)}
                className="mt-1 w-full rounded-xl border bg-card px-3 py-2 text-xs"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground">Currency</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="mt-1 w-full rounded-xl border bg-card px-3 py-2 text-xs"
              >
                <option value="INR">INR</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
              </select>
            </div>
            <div className="flex flex-col justify-end text-xs">
              <span className={Math.abs(remaining) <= 0.01 ? 'font-semibold text-success' : 'font-semibold text-warning-foreground'}>
                Remaining to allocate: {currency} {remaining.toFixed(2)}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            {rows.map((r, idx) => (
              <div key={idx} className="rounded-xl border bg-card p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-foreground">Milestone {idx + 1}</span>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-destructive hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={r.title}
                    onChange={(e) => setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))}
                    placeholder="Milestone title"
                    className="sm:col-span-2 rounded-lg border px-2.5 py-1.5 text-xs"
                    required
                  />
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    value={r.amount}
                    onChange={(e) => setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x)))}
                    placeholder="Amount"
                    className="rounded-lg border px-2.5 py-1.5 text-xs"
                    required
                  />
                </div>
                <input
                  type="text"
                  value={r.description}
                  onChange={(e) => setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))}
                  placeholder="Description of work"
                  className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
                  required
                />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={r.deliverablesText}
                    onChange={(e) => setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, deliverablesText: e.target.value } : x)))}
                    placeholder="Deliverables (comma-separated)"
                    className="rounded-lg border px-2.5 py-1.5 text-xs"
                    required
                  />
                  <input
                    type="text"
                    value={r.criteriaText}
                    onChange={(e) => setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, criteriaText: e.target.value } : x)))}
                    placeholder="Acceptance criteria (comma-separated)"
                    className="rounded-lg border px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <input
                    type="date"
                    value={r.start_date}
                    onChange={(e) => setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, start_date: e.target.value } : x)))}
                    className="rounded-lg border px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="date"
                    value={r.due_date}
                    onChange={(e) => setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, due_date: e.target.value } : x)))}
                    className="rounded-lg border px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={r.revision_allowance}
                    onChange={(e) => setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, revision_allowance: Number(e.target.value) } : x)))}
                    placeholder="Revisions"
                    className="rounded-lg border px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                setRows((prev) => [
                  ...prev,
                  {
                    title: `Milestone ${prev.length + 1}`,
                    description: 'Deliverable implementation and verification.',
                    deliverablesText: 'Completed deliverables',
                    amount: remaining > 0 ? String(remaining) : '',
                    start_date: '',
                    due_date: '',
                    criteriaText: 'Client acceptance review',
                    revision_allowance: 2,
                  },
                ])
              }
              className="rounded-lg border border-primary bg-card px-3 py-1.5 text-xs font-semibold text-accent-foreground"
            >
              + Add Milestone
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Submit Milestone Proposal
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-xs text-muted-foreground">Loading milestone proposals...</p>
      ) : proposals.length === 0 ? (
        <p className="text-xs text-muted-foreground">No milestone breakdown proposed yet.</p>
      ) : (
        <div className="space-y-3">
          {proposals.map((p) => {
            const canDecide =
              !accepted &&
              p.submitted_by !== user?.id &&
              (p.status === 'SUBMITTED' || p.status === 'COUNTER_PROPOSED')
            return (
              <div key={p.proposal_id} className="rounded-xl border border-border p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-[11px] font-semibold text-success">
                      Version {p.version} · {p.status}
                    </span>
                    <p className="mt-1 text-xs text-muted-foreground">
                      By {p.submitted_by_name || p.submitted_by_role} · Total: <strong>{p.currency} {p.total_amount}</strong>
                    </p>
                  </div>
                  <span className="text-[11px] text-muted-foreground">{new Date(p.created_at).toLocaleString()}</span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b text-muted-foreground">
                      <tr>
                        <th className="py-1.5 pr-2">#</th>
                        <th className="py-1.5 pr-2">Title &amp; Deliverables</th>
                        <th className="py-1.5 pr-2">Due Date</th>
                        <th className="py-1.5 text-right">Amount (%)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {p.milestones.map((m) => (
                        <tr key={m.milestone_id}>
                          <td className="py-2 pr-2 font-semibold">{m.sequence}</td>
                          <td className="py-2 pr-2">
                            <p className="font-semibold text-foreground">{m.title}</p>
                            <p className="text-[11px] text-muted-foreground">{m.deliverables.join(' · ')}</p>
                          </td>
                          <td className="py-2 pr-2 text-muted-foreground">{m.due_date || 'TBD'}</td>
                          <td className="py-2 text-right font-semibold">
                            {m.currency} {m.amount} ({m.percentage}%)
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {canDecide && (
                  <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                    <input
                      type="text"
                      value={decisionComment}
                      onChange={(e) => setDecisionComment(e.target.value)}
                      placeholder="Optional comment..."
                      className="min-w-[200px] flex-1 rounded-lg border px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDecision(p.proposal_id, 'ACCEPT')}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Accept Schedule
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDecision(p.proposal_id, 'REQUEST_CHANGES')}
                      className="inline-flex items-center gap-1 rounded-lg border border-warning bg-warning-soft px-3 py-1.5 text-xs font-semibold text-warning-foreground"
                    >
                      Request Changes
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDecision(p.proposal_id, 'REJECT')}
                      className="inline-flex items-center gap-1 rounded-lg border border-destructive bg-card px-3 py-1.5 text-xs font-semibold text-destructive"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
