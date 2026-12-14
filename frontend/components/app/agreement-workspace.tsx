'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from '@/components/navigation/link'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  FileSignature,
  History,
  Loader2,
  Lock,
  Plus,
  ShieldCheck,
} from 'lucide-react'
import { useAuth } from '@/components/auth/auth-provider'
import { clearMyProjectsReturn, projectBackHref } from '@/lib/project-navigation'
import {
  ApiRequestError,
  createFormalAmendment,
  freezeAgreementForSigning,
  generateRequestAgreement,
  getAgreementById,
  initiateAgreementSigning,
  listAgreementSignatures,
  listAgreementVersions,
  listFormalAmendments,
  markAgreementReviewed,
  requestAgreementRevision,
  signFormalAmendment,
  type AgreementSignatureDetail,
  type AgreementVersionDetail,
  type FormalAmendmentDetail,
  type ProjectAgreementResponse,
} from '@/lib/clarification-api'

export function AgreementWorkspacePage({
  agreementId,
  requestId,
}: {
  agreementId?: string
  requestId?: string
}) {
  const { user } = useAuth()
  const [agreement, setAgreement] = useState<ProjectAgreementResponse | null>(null)
  const [versions, setVersions] = useState<AgreementVersionDetail[]>([])
  const [signatures, setSignatures] = useState<AgreementSignatureDetail[]>([])
  const [amendments, setAmendments] = useState<FormalAmendmentDetail[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [statusMsg, setStatusMsg] = useState('')
  const [busy, setBusy] = useState(false)

  // Revision request form
  const [showRevForm, setShowRevForm] = useState(false)
  const [revSection, setRevSection] = useState('Schedule A — Scope')
  const [revDesc, setRevDesc] = useState('')
  const [revFix, setRevFix] = useState('')

  // Signing form
  const [declaredAccepted, setDeclaredAccepted] = useState(false)
  const [signatureName, setSignatureName] = useState('')

  // Formal Amendment form (post-execution)
  const [showAmdForm, setShowAmdForm] = useState(false)
  const [amdChanges, setAmdChanges] = useState('')
  const [amdCost, setAmdCost] = useState('')
  const [amdTimeline, setAmdTimeline] = useState('')

  const loadWorkspace = useCallback(async (knownAgreementId?: string) => {
    setLoading(true)
    setError('')
    try {
      const targetAgreementId = knownAgreementId || agreementId
      const agr = targetAgreementId
        ? await getAgreementById(targetAgreementId)
        : requestId
          ? await generateRequestAgreement(requestId)
          : null
      if (!agr) throw new Error('Agreement identifier is required.')
      setAgreement(agr)
      const [vers, sigs, amds] = await Promise.all([
        listAgreementVersions(agr.agreement_id).catch(() => []),
        listAgreementSignatures(agr.agreement_id).catch(() => []),
        listFormalAmendments(agr.agreement_id).catch(() => []),
      ])
      setVersions(vers)
      setSignatures(sigs)
      setAmendments(amds)
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : 'Unable to load agreement workspace.')
    } finally {
      setLoading(false)
    }
  }, [agreementId, requestId])

  useEffect(() => {
    if (user?.full_name) {
      setSignatureName((prev) => prev || user.full_name)
    }
  }, [user?.full_name])

  useEffect(() => {
    void loadWorkspace()
  }, [loadWorkspace])

  async function runAction(fn: () => Promise<void>, successText: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setStatusMsg('')
    try {
      await fn()
      setStatusMsg(successText)
      await loadWorkspace(agreement?.agreement_id)
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : 'Action failed. Please retry.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRequestRevision(e: FormEvent) {
    e.preventDefault()
    if (!agreement || !revDesc.trim() || !revFix.trim()) return
    await runAction(async () => {
      await requestAgreementRevision(agreement.agreement_id, {
        section: revSection,
        description: revDesc.trim(),
        requested_correction: revFix.trim(),
      })
      setShowRevForm(false)
      setRevDesc('')
      setRevFix('')
    }, 'Revision request recorded.')
  }

  async function handleSign(e: FormEvent) {
    e.preventDefault()
    if (!agreement || !declaredAccepted || signatureName.trim().length < 2) return
    await runAction(async () => {
      await initiateAgreementSigning(agreement.agreement_id, signatureName.trim(), agreement.version)
    }, 'Acceptance recorded for this agreement version.')
  }

  async function handleCreateAmendment(e: FormEvent) {
    e.preventDefault()
    if (!agreement || amdChanges.trim().length < 5) return
    await runAction(async () => {
      await createFormalAmendment(agreement.agreement_id, {
        proposed_changes: amdChanges.trim(),
        affected_sections: ['Schedule A', 'Schedule B'],
        cost_impact: amdCost.trim() || null,
        timeline_impact: amdTimeline.trim() || null,
      })
      setShowAmdForm(false)
      setAmdChanges('')
      setAmdCost('')
      setAmdTimeline('')
    }, 'Formal amendment created and sent for dual signatures.')
  }

  if (loading) {
    return (
      <div role="status" className="glass-panel flex items-center justify-center gap-2 rounded-2xl border p-12 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin text-brand" aria-hidden="true" />
        Preparing official Project Services Agreement…
      </div>
    )
  }

  if (error && !agreement) {
    return (
      <div role="alert" className="glass-panel rounded-2xl border p-8 text-center">
        <p className="text-sm font-medium text-destructive">{error}</p>
        <Link href="/dashboard" className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-brand underline">
          <ArrowLeft className="size-3.5" aria-hidden="true" /> Return to dashboard
        </Link>
      </div>
    )
  }

  if (!agreement) return null

  const isExecuted = agreement.workflow_state === 'EXECUTED' || agreement.status === 'FULLY_EXECUTED'
  const canSign =
    !isExecuted &&
    ((user?.role === 'CLIENT' && !agreement.client_acceptance) ||
      (user?.role === 'FREELANCER' && !agreement.freelancer_acceptance))
  const fallbackBackHref = user?.role === 'CLIENT'
    ? agreement.request_id
      ? `/dashboard/clarification-sessions/${encodeURIComponent(agreement.session_id)}/proposal/${encodeURIComponent(agreement.request_id)}`
      : '/dashboard/projects'
    : agreement.request_id
      ? `/dashboard/project-requests/${encodeURIComponent(agreement.request_id)}`
      : '/dashboard'
  const backHref = projectBackHref(agreement.session_id, fallbackBackHref)

  return (
    <div className="flex w-full flex-col gap-5 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={backHref}
          onClick={clearMyProjectsReturn}
          className="inline-flex items-center gap-1.5 rounded-lg border bg-white/85 px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-secondary"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back
        </Link>
        {isExecuted && (
          <Link
            href={
              user?.role === 'FREELANCER'
                ? `/dashboard/assigned/${encodeURIComponent(agreement.session_id)}`
                : `/dashboard/clarification-sessions/${encodeURIComponent(agreement.session_id)}`
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-foreground"
          >
            Open Active Project Workspace
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>

      {/* Header */}
      <section className="glass-panel rounded-2xl border p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand">
              OFFICIAL PROJECT AGREEMENT · {agreement.template_id} (v{agreement.template_version})
            </p>
            <h1 className="mt-1.5 text-2xl font-bold text-foreground">
              {agreement.schedule_a.project_title || 'Client–Freelancer Project Services Agreement'}
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              {agreement.agreement_id} · Agreement Version {agreement.version} · State: <strong>{agreement.workflow_state}</strong> · Parties: {agreement.client_name} &amp; {agreement.freelancer_names.join(', ') || 'Selected Freelancer'}
            </p>
            {agreement.document_hash && (
              <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                Document SHA-256: {agreement.document_hash}
              </p>
            )}
          </div>

          {!isExecuted && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction(() => markAgreementReviewed(agreement.agreement_id).then(() => undefined), 'Review recorded.')}
                className="inline-flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-xs font-semibold hover:bg-secondary"
              >
                <CheckCircle2 className="size-3.5 text-brand" aria-hidden="true" />
                Mark Reviewed
              </button>
              {!agreement.frozen_at && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowRevForm((p) => !p)}
                    className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950"
                  >
                    Request Changes
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction(() => freezeAgreementForSigning(agreement.agreement_id).then(() => undefined), 'Agreement frozen for signing.')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-brand-foreground"
                  >
                    <Lock className="size-3.5" aria-hidden="true" />
                    Freeze Final Version
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {isExecuted && (
          <div role="status" className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50/90 p-4 text-xs text-emerald-950">
            <p className="flex items-center gap-1.5 font-bold">
              <ShieldCheck className="size-4 text-emerald-700" aria-hidden="true" />
              Project Agreement Executed
            </p>
            <p className="mt-1">
              Both parties have signed Agreement v{agreement.version}. The project scope and commercial terms are locked and Assigned Projects access is active.
            </p>
          </div>
        )}

        {error && <p role="alert" className="mt-3 text-xs font-medium text-rose-700">{error}</p>}
        {statusMsg && <p role="status" className="mt-3 text-xs font-medium text-emerald-800">{statusMsg}</p>}
      </section>

      {showRevForm && (
        <form onSubmit={handleRequestRevision} className="glass-panel space-y-3 rounded-2xl border p-5 text-xs">
          <h2 className="font-semibold text-foreground">Request Agreement Correction</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <input
              type="text"
              value={revSection}
              onChange={(e) => setRevSection(e.target.value)}
              className="h-9 rounded-lg border bg-white px-3"
              placeholder="Section"
            />
            <input
              type="text"
              required
              value={revDesc}
              onChange={(e) => setRevDesc(e.target.value)}
              className="h-9 rounded-lg border bg-white px-3"
              placeholder="What needs correction?"
            />
            <input
              type="text"
              required
              value={revFix}
              onChange={(e) => setRevFix(e.target.value)}
              className="h-9 rounded-lg border bg-white px-3"
              placeholder="Requested change"
            />
          </div>
          <button type="submit" disabled={busy} className="rounded-lg bg-brand px-4 py-2 font-semibold text-brand-foreground">
            Submit Revision Request
          </button>
        </form>
      )}

      {/* Commercial & Scope Summary */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="glass-panel rounded-2xl border p-5 text-xs space-y-2">
          <h2 className="text-sm font-semibold text-foreground">Scope &amp; Deliverables (Schedule A)</h2>
          <p className="whitespace-pre-wrap text-muted-foreground">{agreement.schedule_a.project_description || 'Per approved brief.'}</p>
          <p><strong>Requirements:</strong></p>
          <p className="whitespace-pre-wrap text-muted-foreground">{agreement.schedule_a.client_requirements || 'See attached brief.'}</p>
          <p><strong>Deliverables:</strong></p>
          <p className="whitespace-pre-wrap text-muted-foreground">{agreement.schedule_a.deliverables || 'See Schedule A.'}</p>
          <p><strong>Exclusions:</strong> {agreement.schedule_a.exclusions || 'None listed'}</p>
        </section>

        <section className="glass-panel rounded-2xl border p-5 text-xs space-y-2">
          <h2 className="text-sm font-semibold text-foreground">Commercial Terms &amp; Milestones (Schedule B)</h2>
          <p><strong>Total Fee:</strong> {agreement.quotation.total_fee || 'Not specified'} ({agreement.quotation.pricing_method})</p>
          <p><strong>Advance:</strong> {agreement.quotation.advance_payment} · <strong>Revisions:</strong> {agreement.quotation.revisions_included}</p>
          <p><strong>Estimated Duration:</strong> {agreement.quotation.estimated_duration || 'Not specified'}</p>
          <div className="mt-2 space-y-1.5">
            {agreement.milestones.map((m) => (
              <div key={m.code} className="flex flex-col gap-1 rounded-lg border bg-white/80 px-3 py-2 sm:flex-row sm:justify-between sm:gap-3">
                <span><strong>{m.code}:</strong> {m.trigger}</span>
                <span className="font-semibold">{m.fee} ({m.due_date})</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Dual Signature Workflow */}
      <section className="glass-panel space-y-4 rounded-2xl border p-4 sm:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
          <FileSignature className="size-4 text-brand" aria-hidden="true" />
          Dual Signature &amp; Verification Evidence (v{agreement.version})
        </h2>

        <div className="grid gap-3 md:grid-cols-2 text-xs">
          <div className="rounded-xl border bg-white/80 p-4">
            <p className="font-semibold text-foreground">Client Signature</p>
            <p className="mt-1 text-muted-foreground">
              {agreement.client_acceptance
                ? `Signed by ${agreement.client_acceptance.signature_name} at ${new Date(agreement.client_acceptance.accepted_at).toLocaleString()}`
                : 'Awaiting client signature'}
            </p>
          </div>
          <div className="rounded-xl border bg-white/80 p-4">
            <p className="font-semibold text-foreground">Freelancer Signature</p>
            <p className="mt-1 text-muted-foreground">
              {agreement.freelancer_acceptance
                ? `Signed by ${agreement.freelancer_acceptance.signature_name} at ${new Date(agreement.freelancer_acceptance.accepted_at).toLocaleString()}`
                : 'Awaiting freelancer signature'}
            </p>
          </div>
        </div>

        {canSign && (
          <form onSubmit={handleSign} className="rounded-xl border border-brand/25 bg-brand/[0.04] p-4 text-xs space-y-3">
            <label className="flex items-start gap-2.5">
              <input
                type="checkbox"
                checked={declaredAccepted}
                onChange={(e) => setDeclaredAccepted(e.target.checked)}
                className="mt-0.5 size-4 accent-brand"
              />
              <span>
                I have reviewed the complete Project Services Agreement (v{agreement.version}) and agree to its terms.
              </span>
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={signatureName}
                onChange={(e) => setSignatureName(e.target.value)}
                placeholder="Type your full legal name"
                aria-label="Full legal name"
                className="min-h-11 min-w-0 flex-1 rounded-lg border bg-white px-3 text-xs sm:min-h-9"
              />
              <button
                type="submit"
                disabled={busy || !declaredAccepted || signatureName.trim().length < 2}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-brand px-4 font-semibold text-brand-foreground disabled:opacity-50 sm:min-h-9"
              >
                <FileCheck2 className="size-3.5" aria-hidden="true" />
                Sign Agreement
              </button>
            </div>
          </form>
        )}

        {signatures.length > 0 && (
          <div className="space-y-1.5 text-[11px]">
            <p className="font-semibold text-muted-foreground">Recorded Signature Transactions</p>
            {signatures.map((sig) => (
              <div key={sig.signature_id} className="rounded-lg border bg-white/75 px-3 py-2 font-mono">
                {sig.signer_role} ({sig.signer_name}) · {sig.provider_transaction_id} · {sig.verification_status === 'authenticated_session_only' ? 'Authenticated session acceptance' : sig.verification_status === 'external_provider_unverified' ? 'Not externally verified' : sig.verification_status}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Post-Execution Formal Amendments */}
      {isExecuted && (
        <section className="glass-panel rounded-2xl border p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <History className="size-4 text-brand" aria-hidden="true" />
              Post-Execution Amendments ({amendments.length})
            </h2>
            <button
              type="button"
              onClick={() => setShowAmdForm((p) => !p)}
              className="inline-flex items-center gap-1 rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold hover:bg-secondary"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              Propose Amendment
            </button>
          </div>

          {showAmdForm && (
            <form onSubmit={handleCreateAmendment} className="space-y-2.5 rounded-xl border bg-white/85 p-4 text-xs">
              <textarea
                rows={3}
                required
                value={amdChanges}
                onChange={(e) => setAmdChanges(e.target.value)}
                placeholder="Describe proposed scope, deliverable, or timeline amendment..."
                className="w-full rounded-lg border p-2.5"
              />
              <div className="grid gap-2 md:grid-cols-2">
                <input
                  type="text"
                  value={amdCost}
                  onChange={(e) => setAmdCost(e.target.value)}
                  placeholder="Cost impact (optional)"
                  className="h-9 rounded-lg border px-3"
                />
                <input
                  type="text"
                  value={amdTimeline}
                  onChange={(e) => setAmdTimeline(e.target.value)}
                  placeholder="Timeline impact (optional)"
                  className="h-9 rounded-lg border px-3"
                />
              </div>
              <button type="submit" disabled={busy} className="rounded-lg bg-brand px-4 py-2 font-semibold text-brand-foreground">
                Create Amendment
              </button>
            </form>
          )}

          {amendments.map((amd) => (
            <div key={amd.amendment_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white/80 p-3.5 text-xs">
              <div>
                <p className="font-semibold text-foreground">
                  Amendment v{amd.amendment_version} ({amd.amendment_id}) · {amd.status}
                </p>
                <p className="mt-0.5 text-muted-foreground">{amd.proposed_changes}</p>
              </div>
              {amd.status === 'PENDING_SIGNATURES' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction(() => signFormalAmendment(amd.amendment_id).then(() => undefined), 'Amendment signed.')}
                  className="rounded-lg bg-brand px-3 py-1.5 text-[11px] font-semibold text-brand-foreground"
                >
                  Sign Amendment
                </button>
              )}
            </div>
          ))}
        </section>
      )}

      {versions.length > 0 && (
        <section className="glass-panel rounded-2xl border p-5 text-xs">
          <h2 className="font-semibold text-foreground">Agreement Version History</h2>
          <div className="mt-2 space-y-1.5">
            {versions.map((v) => (
              <div key={v.version} className="flex flex-wrap justify-between gap-2 rounded-lg border bg-white/75 px-3 py-2">
                <span><strong>v{v.version}</strong> · {v.workflow_state}</span>
                <span className="font-mono text-[11px] text-muted-foreground">{v.document_hash.slice(0, 20)}…</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
