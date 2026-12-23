'use client'

import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Loader2 } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { useAuth } from '@/components/auth/auth-provider'
import { PrdBriefEditor } from '@/components/app/prd-brief-editor'
const FeasibilityDashboard = lazy(() => import('@/components/app/feasibility-dashboard').then(mod => ({ default: mod.FeasibilityDashboard })))
import { ProjectWorkflowProgress } from '@/components/app/project-workflow'
import {
  getClarificationSession,
  getClarificationBrief,
  getSessionFeasibility,
  type ClarificationSession,
  type ClarificationGeneratedBrief,
  type FeasibilityReport,
  type ProjectCostProposal,
} from '@/lib/clarification-api'
import { safeFeasibilityErrorMessage } from '@/lib/feasibility'
import { cameFromMyProjects, clearMyProjectsReturn, projectBackHref } from '@/lib/project-navigation'

export default function ClarificationFeasibilityPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { sessionId = '' } = useParams()
  const openCostProposalPage = searchParams.get('view') === 'cost-proposal'
  const [session, setSession] = useState<ClarificationSession | null>(null)
  const [projectBrief, setProjectBrief] = useState<ClarificationGeneratedBrief | null>(null)
  const [report, setReport] = useState<FeasibilityReport | null>(null)
  const [costProposal, setCostProposal] = useState<ProjectCostProposal | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [briefError, setBriefError] = useState('')
  const reportHasRequiredConstraints = Boolean(
    report?.budget_feasibility?.budget_provided && report?.timeline_feasibility?.deadline_provided,
  )
  const backHref = projectBackHref(
    sessionId,
    `/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}${user?.role === 'CLIENT' ? '/brief' : ''}`,
  )

  const handleCostProposalChange = useCallback((proposal: ProjectCostProposal | null) => {
    setCostProposal(proposal)
  }, [])

  async function loadAll() {
    if (!sessionId) return
    setLoading(true)
    setError('')
    setBriefError('')
    setProjectBrief(null)
    try {
      const [loadedSession, loadedReport] = await Promise.all([
        getClarificationSession(sessionId),
        getSessionFeasibility(sessionId),
      ])
      setSession(loadedSession)
      setReport(loadedReport)
      if (loadedSession.generated_brief_id) {
        try {
          setProjectBrief(await getClarificationBrief(sessionId))
        } catch {
          setBriefError('The saved project brief could not be loaded here. Try opening the project workspace again.')
        }
      }
    } catch (cause) {
      setError(safeFeasibilityErrorMessage(cause, 'Could not load feasibility assessment.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [sessionId])

  useEffect(() => {
    if (openCostProposalPage && sessionId) {
      navigate(`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/cost-estimate`, { replace: true })
    }
  }, [navigate, openCostProposalPage, sessionId])

  return (
    <div className="flex flex-col gap-4">
      <Link
        href={backHref}
        onClick={clearMyProjectsReturn}
        className="inline-flex w-fit items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        {cameFromMyProjects(sessionId) ? 'My Projects' : user?.role === 'CLIENT' ? 'Back to project brief' : 'Back to clarification & PRD'}
      </Link>

      {user?.role === 'CLIENT' && (
        <ProjectWorkflowProgress
          activeStep={costProposal ? 6 : 4}
          costApprovalComplete={Boolean(costProposal && !costProposal.is_stale && costProposal.status === 'approved')}
        />
      )}

      {loading && !session ? (
        <div role="status" className="glass-panel flex items-center justify-center gap-3 rounded-xl border p-8 text-sm text-muted-foreground">
          <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
          Loading session feasibility workspace…
        </div>
      ) : (
        <>
          {user?.role === 'CLIENT' && session && !session.generated_brief_id ? (
            <section className="workflow-step-header flex flex-col gap-3 rounded-2xl p-5">
              <p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">Step 4 of 6 · Feasibility</p>
              <h1 className="text-xl font-bold tracking-tight">Create the project brief before feasibility</h1>
              <p className="text-sm text-muted-foreground">The feasibility report should be grounded in the saved brief and clarification decisions. Complete the brief step first.</p>
              <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/brief`} className="inline-flex w-fit items-center gap-2 rounded-lg bg-card px-4 py-2.5 text-sm font-semibold text-accent-foreground shadow-sm hover:bg-accent">
                Go to project brief <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </section>
          ) : (
            <>
              {user?.role === 'CLIENT' && session?.generated_brief_id && (
                <header className="workflow-step-header flex flex-wrap items-start justify-between gap-4 p-5">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">
                      Step {costProposal ? 6 : 4} of 6 · {costProposal ? 'Cost approval' : 'Feasibility'}
                    </p>
                    <h1 className="mt-1 text-xl font-bold tracking-tight md:text-2xl">
                      Review project feasibility and risks
                    </h1>
                    <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
                      Review the assessment, estimates, open decisions, and delivery plan before finding a freelancer for this project.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2 text-xs">
                      <span className={`rounded-full border px-3 py-1 font-semibold ${report ? 'border-border bg-accent text-accent-foreground' : 'border-warning bg-warning-soft text-warning-foreground'}`}>
                        {report ? `Report version ${report.report_version}` : 'Feasibility report not generated'}
                      </span>
                      {report && (
                        <span className={`rounded-full border px-3 py-1 font-semibold ${report.is_stale ? 'border-warning bg-warning-soft text-warning-foreground' : 'border-border bg-accent text-accent-foreground'}`}>
                          {report.is_stale ? 'Reassessment needed' : 'Current report'}
                        </span>
                      )}
                    </div>
                  </div>
                  {report && (
                    <div className="flex flex-wrap gap-2">
                      {!costProposal && <button
                        type="button"
                        onClick={() => navigate(`/dashboard/clarification-sessions/${encodeURIComponent(session.session_id)}/assign-freelancers`)}
                        className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-card px-4 text-sm font-semibold text-accent-foreground shadow-sm hover:bg-accent"
                      >
                        Next: Find a freelancer <ArrowRight className="size-4" aria-hidden="true" />
                      </button>}
                      {reportHasRequiredConstraints && <button
                        type="button"
                        onClick={() => navigate(`/dashboard/clarification-sessions/${encodeURIComponent(session.session_id)}/cost-estimate`)}
                        className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-semibold text-accent-foreground shadow-sm hover:bg-accent"
                      >
                        {costProposal ? 'Review cost estimate' : 'Check cost estimate'} <ArrowRight className="size-4" aria-hidden="true" />
                      </button>}
                    </div>
                  )}
                  {!report ? (
                    <p className="self-center text-xs font-medium text-muted-foreground">
                      Generate the report below to continue.
                    </p>
                  ) : null}
                </header>
              )}
              {session && (
                <section className="glass-panel rounded-2xl border p-4 md:p-5" aria-labelledby="delivery-project-brief-heading">
                  {!session.generated_brief_id ? (
                    <p id="delivery-project-brief-heading" className="text-sm text-muted-foreground">
                      The project owner has not generated a saved project brief yet.
                    </p>
                  ) : projectBrief ? (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary">Project brief · v{projectBrief.brief_version}</p>
                          <h2 id="delivery-project-brief-heading" className="mt-1 text-lg font-semibold tracking-tight text-foreground">
                            {projectBrief.brief.title}
                          </h2>
                          <p className="mt-2 max-w-4xl whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                            {projectBrief.brief.overview || projectBrief.brief.scope}
                          </p>
                        </div>
                        <span className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${projectBrief.draft_status === 'approved' ? 'border-border bg-accent text-primary' : 'border-warning bg-warning-soft text-warning-foreground'}`}>
                          {projectBrief.draft_status === 'approved' ? 'Client-approved brief' : 'Draft brief'}
                        </span>
                      </div>
                      <details className="mt-4">
                        <summary className="w-fit cursor-pointer rounded-lg border bg-card/80 px-3 py-2 text-sm font-semibold text-foreground hover:bg-card">
                          Review full project brief
                        </summary>
                        <div className="mt-3">
                          <PrdBriefEditor
                            key={projectBrief.brief_id}
                            sessionId={sessionId}
                            initialBrief={projectBrief}
                            session={session}
                            feasibilityReport={report}
                            readOnly
                            versionHistory={session.generated_brief_history}
                            onSaved={() => undefined}
                          />
                        </div>
                      </details>
                    </>
                  ) : (
                    <p role={briefError ? 'alert' : 'status'} className="text-sm text-muted-foreground">
                      {briefError || 'Loading the saved project brief…'}
                    </p>
                  )}
                </section>
              )}
              <Suspense fallback={
                <div role="status" className="glass-panel flex items-center justify-center gap-3 rounded-xl border p-8 text-sm text-muted-foreground">
                  <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
                  Loading feasibility dashboard…
                </div>
              }>
                <FeasibilityDashboard
                  sessionId={sessionId}
                  report={report}
                  loading={loading}
                  loadError={error}
                  session={session}
                  readOnly={user?.role === 'FREELANCER'}
                  userRole={user?.role === 'FREELANCER' || user?.role === 'ADMIN' ? user.role : 'CLIENT'}
                  canApprovePlan={user?.role === 'CLIENT' || user?.role === 'FREELANCER'}
                  onCostProposalChange={handleCostProposalChange}
                  onReportChange={(updated) => {
                    setReport(updated)
                    setError('')
                  }}
                  onRetryLoad={() => void loadAll()}
                />
              </Suspense>
            </>
          )}
        </>
      )}
    </div>
  )
}
