'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, Edit3, ExternalLink, FileSignature, Loader2, Save, X } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { MutationFeedback, type MutationStatus } from '@/components/ui/mutation-feedback'
import { sharedMutationCoordinator } from '@/lib/mutations/optimistic-mutation'
import { cn } from '@/lib/utils'
import {
  acceptProjectAgreement,
  getProjectAgreement,
  updateProjectAgreement,
  type AgreementStatus,
  type ProjectAgreementResponse,
  type ProjectAgreementUpdateInput,
} from '@/lib/clarification-api'

const STATUS_META: Record<AgreementStatus, { label: string; badgeClass: string }> = {
  PENDING: {
    label: 'Pending acceptance',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-900',
  },
  ACCEPTED_BY_CLIENT: {
    label: 'Accepted by Client',
    badgeClass: 'border-sky-200 bg-sky-50 text-sky-900',
  },
  ACCEPTED_BY_FREELANCER: {
    label: 'Accepted by Freelancer',
    badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-900',
  },
  FULLY_EXECUTED: {
    label: 'Fully Executed',
    badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  },
}

export function ProjectAgreementPanel({
  sessionId,
  userRole,
  defaultSignerName,
}: {
  sessionId: string
  userRole: 'CLIENT' | 'FREELANCER' | 'ADMIN'
  defaultSignerName?: string
}) {
  const [agreement, setAgreement] = useState<ProjectAgreementResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<ProjectAgreementUpdateInput | null>(null)
  const [mutationStatus, setMutationStatus] = useState<MutationStatus>('idle')
  const [mutationMessage, setMutationMessage] = useState('')
  const [signatureName, setSignatureName] = useState(defaultSignerName ?? '')
  const [declaredAccepted, setDeclaredAccepted] = useState(false)
  const [accepting, setAccepting] = useState(false)

  useEffect(() => {
    if (!sessionId) return
    let active = true
    setLoading(true)
    setError('')
    getProjectAgreement(sessionId)
      .then((res) => {
        if (!active) return
        setAgreement(res)
        setDraft({
          project_type: res.project_type,
          city_state: res.city_state,
          quotation: res.quotation,
          schedule_a: res.schedule_a,
          milestones: res.milestones,
          schedule_c: res.schedule_c,
        })
      })
      .catch((cause) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Project agreement could not be loaded.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [sessionId])

  useEffect(() => {
    if (!signatureName && defaultSignerName) {
      setSignatureName(defaultSignerName)
    }
  }, [defaultSignerName, signatureName])

  async function handleSaveDraft(e: React.FormEvent) {
    e.preventDefault()
    if (!agreement || !draft) return
    setError('')

    await sharedMutationCoordinator.run({
      dedupeKey: `agreement-save:${sessionId}`,
      channel: `agreement:${sessionId}`,
      getSnapshot: () => agreement,
      applyOptimistic: (snap) => {
        setAgreement({
          ...snap,
          ...draft,
          version: snap.version + 1,
          status: 'PENDING',
          client_acceptance: null,
          freelancer_acceptance: null,
        })
      },
      mutationFn: () => updateProjectAgreement(sessionId, draft),
      reconcile: (updated) => {
        setAgreement(updated)
        setDraft({
          project_type: updated.project_type,
          city_state: updated.city_state,
          quotation: updated.quotation,
          schedule_a: updated.schedule_a,
          milestones: updated.milestones,
          schedule_c: updated.schedule_c,
        })
        setEditing(false)
        setDeclaredAccepted(false)
      },
      rollback: (snap, cause) => {
        setAgreement(snap)
        setError(cause instanceof Error ? cause.message : 'Could not save agreement terms.')
      },
      onStatusChange: (status, message) => {
        setMutationStatus(status)
        setMutationMessage(message ?? '')
      },
      messages: {
        pending: 'Saving agreement terms…',
        saved: 'Agreement updated (fresh acceptance required)',
        failed: (cause) => (cause instanceof Error ? cause.message : 'Unable to save agreement.'),
      },
    })
  }

  async function handleAccept(e: React.FormEvent) {
    e.preventDefault()
    if (!agreement || accepting || !declaredAccepted || signatureName.trim().length < 2) return
    setAccepting(true)
    setError('')
    try {
      const updated = await acceptProjectAgreement(sessionId, signatureName.trim())
      setAgreement(updated)
      setMutationStatus('saved')
      setMutationMessage(
        updated.status === 'FULLY_EXECUTED'
          ? 'Agreement fully executed by both parties'
          : 'Electronic acceptance recorded',
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not record electronic acceptance.')
    } finally {
      setAccepting(false)
    }
  }

  const alreadyAccepted =
    (userRole === 'CLIENT' && Boolean(agreement?.client_acceptance)) ||
    (userRole === 'FREELANCER' && Boolean(agreement?.freelancer_acceptance))
  const canSign =
    (userRole === 'CLIENT' || userRole === 'FREELANCER') &&
    Boolean(agreement?.has_assigned_freelancer) &&
    !alreadyAccepted

  const statusMeta = agreement ? STATUS_META[agreement.status] : STATUS_META.PENDING

  return (
    <section aria-labelledby="project-agreement-heading" className="glass-panel rounded-2xl border p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 pb-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <FileSignature className="size-4 text-primary" aria-hidden="true" />
            <h2 id="project-agreement-heading" className="text-base font-semibold text-foreground">
              Client–Freelancer Project Services Agreement
            </h2>
            {agreement && (
              <span
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                  statusMeta.badgeClass,
                )}
              >
                {statusMeta.label}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {agreement
              ? `${agreement.agreement_id} · Version ${agreement.version} · Parties: ${agreement.client_name || 'Client'}${agreement.freelancer_names.length ? ` & ${agreement.freelancer_names.join(', ')}` : ' (no freelancer assigned yet)'}`
              : 'Prepare scope (Schedule A), quotation & milestones (Schedule B), IP assignment (Schedule C), and electronic acceptance (Schedule D).'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/project-agreement"
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-white/80 px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-white"
          >
            Full Agreement Terms
            <ExternalLink className="size-3" aria-hidden="true" />
          </Link>
          {agreement && (
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-primary/25 bg-secondary/70 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-secondary"
            >
              {editing ? <X className="size-3.5" aria-hidden="true" /> : <Edit3 className="size-3.5" aria-hidden="true" />}
              {editing
                ? 'Cancel editing'
                : agreement.status === 'FULLY_EXECUTED'
                  ? 'Request Formal Amendment'
                  : 'Edit Quotation & Schedules'}
            </button>
          )}
        </div>
      </div>

      {agreement?.status === 'FULLY_EXECUTED' && (
        <div role="status" className="mt-3 rounded-xl border border-emerald-300 bg-emerald-50/90 p-3.5 text-xs text-emerald-950">
          <p className="font-bold">Project Agreement Executed</p>
          <p className="mt-0.5">
            Both parties have agreed to the project terms. The project is now confirmed for execution.
          </p>
          {agreement.document_hash ? (
            <p className="mt-1 font-mono text-[10px] text-emerald-900/80">
              Integrity SHA-256: {agreement.document_hash.slice(0, 24)}… · Locked {agreement.locked_at ? new Date(agreement.locked_at).toLocaleString() : 'upon execution'}
            </p>
          ) : null}
        </div>
      )}

      {mutationStatus !== 'idle' && (
        <div className="mt-3">
          <MutationFeedback status={mutationStatus} message={mutationMessage} compact />
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}

      {loading && !agreement ? (
        <div role="status" className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
          Loading project agreement…
        </div>
      ) : agreement ? (
        <div className="mt-4 space-y-4">
          {editing && draft ? (
            <form onSubmit={handleSaveDraft} className="space-y-4 rounded-xl border border-border bg-white/85 p-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className="font-semibold text-foreground">Total project fee</span>
                  <input
                    type="text"
                    value={draft.quotation.total_fee}
                    onChange={(e) => setDraft({ ...draft, quotation: { ...draft.quotation, total_fee: e.target.value } })}
                    placeholder="e.g. ₹60,000"
                    className="mt-1 h-9 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-foreground">Pricing method</span>
                  <select
                    value={draft.quotation.pricing_method}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        quotation: {
                          ...draft.quotation,
                          pricing_method: e.target.value as ProjectAgreementResponse['quotation']['pricing_method'],
                        },
                      })
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                  >
                    <option value="FIXED_PRICE">Fixed price</option>
                    <option value="HOURLY">Hourly</option>
                    <option value="DAILY">Daily</option>
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-foreground">Estimated duration</span>
                  <input
                    type="text"
                    value={draft.quotation.estimated_duration}
                    onChange={(e) =>
                      setDraft({ ...draft, quotation: { ...draft.quotation, estimated_duration: e.target.value } })
                    }
                    placeholder="e.g. 3 weeks"
                    className="mt-1 h-9 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                  />
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className="font-semibold text-foreground">Advance payment</span>
                  <input
                    type="text"
                    value={draft.quotation.advance_payment}
                    onChange={(e) =>
                      setDraft({ ...draft, quotation: { ...draft.quotation, advance_payment: e.target.value } })
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-foreground">Revisions included</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={draft.quotation.revisions_included}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        quotation: { ...draft.quotation, revisions_included: Number(e.target.value) || 0 },
                      })
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-foreground">Jurisdiction (City, State)</span>
                  <input
                    type="text"
                    value={draft.city_state}
                    onChange={(e) => setDraft({ ...draft, city_state: e.target.value })}
                    placeholder="e.g. Pune, Maharashtra"
                    className="mt-1 h-9 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                  />
                </label>
              </div>

              <label className="block">
                <span className="font-semibold text-foreground">Schedule A — Deliverables</span>
                <textarea
                  rows={2}
                  value={draft.schedule_a.deliverables}
                  onChange={(e) =>
                    setDraft({ ...draft, schedule_a: { ...draft.schedule_a, deliverables: e.target.value } })
                  }
                  className="mt-1 w-full rounded-lg border border-input bg-white p-2.5 text-xs"
                />
              </label>

              <label className="block">
                <span className="font-semibold text-foreground">Schedule A — Explicit exclusions</span>
                <textarea
                  rows={2}
                  value={draft.schedule_a.exclusions}
                  onChange={(e) =>
                    setDraft({ ...draft, schedule_a: { ...draft.schedule_a, exclusions: e.target.value } })
                  }
                  className="mt-1 w-full rounded-lg border border-input bg-white p-2.5 text-xs"
                />
              </label>

              <label className="block">
                <span className="font-semibold text-foreground">Schedule B — Payment beneficiary &amp; method</span>
                <input
                  type="text"
                  value={draft.quotation.payment_beneficiary}
                  onChange={(e) =>
                    setDraft({ ...draft, quotation: { ...draft.quotation, payment_beneficiary: e.target.value } })
                  }
                  placeholder="Verified beneficiary / UPI / Bank details"
                  className="mt-1 h-9 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                />
              </label>

              <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-3">
                <p className="text-[11px] text-muted-foreground">
                  Saving changes increments the Agreement version and requires fresh acceptance from both parties.
                </p>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95"
                >
                  <Save className="size-3.5" aria-hidden="true" />
                  Save Agreement Terms
                </button>
              </div>
            </form>
          ) : (
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-border/70 bg-white/75 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Total Fee</p>
                <p className="mt-1 text-sm font-bold text-foreground">
                  {agreement.quotation.total_fee || 'Not specified'}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {agreement.quotation.pricing_method.replace('_', ' ')}
                </p>
              </div>
              <div className="rounded-xl border border-border/70 bg-white/75 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Milestones</p>
                <p className="mt-1 text-sm font-bold text-foreground">
                  {agreement.quotation.advance_payment} / {agreement.quotation.milestone_payments} / {agreement.quotation.final_payment}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {agreement.milestones.length} scheduled stage(s)
                </p>
              </div>
              <div className="rounded-xl border border-border/70 bg-white/75 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Revisions &amp; Warranty</p>
                <p className="mt-1 text-sm font-bold text-foreground">
                  {agreement.quotation.revisions_included} revisions
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {agreement.schedule_a.warranty_days}-day defect warranty
                </p>
              </div>
              <div className="rounded-xl border border-border/70 bg-white/75 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Duration</p>
                <p className="mt-1 text-sm font-bold text-foreground">
                  {agreement.quotation.estimated_duration || 'Not set'}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {agreement.city_state || 'Jurisdiction TBD'}
                </p>
              </div>
            </div>
          )}

          {/* Schedule D: Electronic Acceptance Records */}
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { title: 'Client Acceptance', record: agreement.client_acceptance },
              { title: 'Freelancer Acceptance', record: agreement.freelancer_acceptance },
            ].map((party) => (
              <div key={party.title} className="rounded-xl border border-border/70 bg-white/75 p-3.5 text-xs">
                <p className="font-semibold text-foreground">{party.title}</p>
                {party.record ? (
                  <div className="mt-1.5 flex items-start gap-2 text-emerald-900">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">Signed by {party.record.signature_name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(party.record.accepted_at).toLocaleString()}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-[11px] text-muted-foreground">Pending electronic acceptance</p>
                )}
              </div>
            ))}
          </div>

          {!agreement.has_assigned_freelancer ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
              Assign a freelancer to this project before executing the Project Services Agreement.
            </p>
          ) : canSign ? (
            <form onSubmit={handleAccept} className="rounded-xl border border-primary/20 bg-secondary/45 p-4 text-xs">
              <label className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={declaredAccepted}
                  onChange={(e) => setDeclaredAccepted(e.target.checked)}
                  className="mt-0.5 size-4 rounded border-primary accent-primary"
                />
                <span className="leading-relaxed text-foreground">
                  I confirm that I have reviewed the scope, fee, payment milestones, cancellation
                  conditions, intellectual property provisions, and responsibilities stated in this
                  Agreement (v{agreement.version}).
                </span>
              </label>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  value={signatureName}
                  onChange={(e) => setSignatureName(e.target.value)}
                  placeholder="Type your full legal name as electronic signature"
                  aria-label="Electronic signature full legal name"
                  className="h-9 flex-1 rounded-lg border border-input bg-white px-3 text-xs"
                />
                <button
                  type="submit"
                  disabled={accepting || !declaredAccepted || signatureName.trim().length < 2}
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {accepting ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <FileSignature className="size-3.5" aria-hidden="true" />}
                  {accepting ? 'Recording…' : 'Accept Agreement'}
                </button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
