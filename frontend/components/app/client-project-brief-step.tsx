'use client'

import { lazy, Suspense, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, FileText, Loader2, RotateCw } from 'lucide-react'
import { Link } from '@/components/navigation/link'
const PrdBriefEditor = lazy(() => import('@/components/app/prd-brief-editor').then(mod => ({ default: mod.PrdBriefEditor })))
import { ProjectWorkflowProgress } from '@/components/app/project-workflow'
import { cameFromMyProjects, clearMyProjectsReturn, projectBackHref } from '@/lib/project-navigation'
import {
  ApiRequestError,
  generateClarificationBrief,
  getClarificationBrief,
  getClarificationSession,
  type ClarificationGeneratedBrief,
  type ClarificationSession,
} from '@/lib/clarification-api'

export default function ClientProjectBriefStep() {
  const { sessionId = '' } = useParams()
  const navigate = useNavigate()
  const backHref = projectBackHref(sessionId, `/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}`)
  const [session, setSession] = useState<ClarificationSession | null>(null)
  const [brief, setBrief] = useState<ClarificationGeneratedBrief | null>(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [canContinueToFeasibility, setCanContinueToFeasibility] = useState(false)
  const [error, setError] = useState('')
  const [continuedWithOpenDecisions, setContinuedWithOpenDecisions] = useState(false)

  async function load() {
    if (!sessionId) return
    setLoading(true)
    setError('')
    try {
      const loadedSession = await getClarificationSession(sessionId)
      setSession(loadedSession)
      let continued = false
      try {
        continued = window.sessionStorage.getItem(`briefready:clarification-quiz-continued:${loadedSession.session_id}`) === 'true'
      } catch {
        // Server completion remains authoritative when session storage is unavailable.
      }
      setContinuedWithOpenDecisions(continued)
      if (loadedSession.generated_brief_id) {
        try {
          setBrief(await getClarificationBrief(loadedSession.session_id))
        } catch (briefCause) {
          if (briefCause instanceof ApiRequestError && briefCause.status === 404) {
            setBrief(null)
            setSession({ ...loadedSession, generated_brief_id: null })
          } else {
            throw briefCause
          }
        }
      } else {
        setBrief(null)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The project brief could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [sessionId])

  const quizReady = !!session && (
    session.progress.completion_status === 'complete' || continuedWithOpenDecisions
  )

  async function createBrief() {
    if (!session || generating || !quizReady) return
    setGenerating(true)
    setError('')
    try {
      const generated = await generateClarificationBrief(
        session.session_id,
        session.progress.completion_status !== 'complete' && continuedWithOpenDecisions,
      )
      setBrief(generated)
      setSession((current) => current ? { ...current, generated_brief_id: generated.brief_id } : current)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The project brief could not be generated.')
    } finally {
      setGenerating(false)
    }
  }

  const activeRequirements = session?.requirements.filter((requirement) => requirement.active) ?? []
  const confirmedCount = activeRequirements.filter((requirement) => requirement.status === 'confirmed').length
  const openCount = activeRequirements.filter((requirement) => requirement.status !== 'confirmed').length

  if (loading) {
    return <div role="status" className="glass-panel flex min-h-56 items-center justify-center gap-3 rounded-2xl border p-8 text-sm text-muted-foreground"><Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />Loading the project brief step…</div>
  }

  if (!session) {
    return <section className="glass-panel flex flex-col gap-3 rounded-2xl border p-6" role="alert"><p className="text-sm text-destructive">{error || 'This project could not be loaded.'}</p><button type="button" onClick={() => void load()} className="w-fit rounded-lg border bg-card px-3 py-2 text-sm font-semibold">Retry</button></section>
  }

  return (
    <div className="flex flex-col gap-4">
      <Link href={backHref} onClick={clearMyProjectsReturn} className="inline-flex w-fit items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden="true" /> {cameFromMyProjects(sessionId) ? 'My Projects' : 'Back to clarification quiz'}
      </Link>
      <ProjectWorkflowProgress activeStep={3} />

      {!quizReady ? (
        <section className="workflow-step-header flex flex-col gap-3 rounded-2xl p-5">
          <p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">Step 3 of 6 · Project brief</p>
          <h1 className="text-xl font-bold tracking-tight">Finish the clarification quiz first</h1>
          <p className="text-sm text-muted-foreground">Your saved answers and any unresolved decisions are used to prepare the brief. Complete the quiz, or continue with optional decisions clearly left open.</p>
          <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}`} className="inline-flex w-fit items-center gap-2 rounded-lg bg-card px-4 py-2.5 text-sm font-semibold text-accent-foreground shadow-sm hover:bg-accent">
            Return to clarification <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </section>
      ) : (
        <>
          <header className="workflow-step-header flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-start sm:p-5">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">Step 3 of 6 · Project brief</p>
              <h1 className="mt-1 text-xl font-bold tracking-tight md:text-2xl">Review and create the project brief</h1>
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">The brief is based on the client request and saved answers. Open decisions remain identified as unresolved; AI suggestions are not treated as approved scope.</p>
              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                <span className="rounded-full border border-success bg-success-soft px-3 py-1 font-semibold text-success">Confirmed requirements: {confirmedCount}</span>
                <span className="rounded-full border border-warning bg-warning-soft px-3 py-1 font-semibold text-warning-foreground">Open or unresolved: {openCount}</span>
              </div>
            </div>
            {brief && (
              <button
                type="button"
                onClick={() => navigate(`/dashboard/clarification-sessions/${encodeURIComponent(session.session_id)}/feasibility`)}
                disabled={!canContinueToFeasibility}
                title={canContinueToFeasibility ? 'Continue to the feasibility report' : 'Save or discard your brief edits before continuing.'}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-card px-4 text-sm font-semibold text-accent-foreground shadow-sm hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10"
              >
                Next: Feasibility <ArrowRight className="size-4" aria-hidden="true" />
              </button>
            )}
          </header>

          {!brief ? (
            <section className="glass-panel flex flex-col gap-3 rounded-2xl border p-5">
              {session.generated_brief_id ? (
                <>
                  <h2 className="font-semibold">The saved brief could not be loaded</h2>
                  <p className="text-sm text-muted-foreground">Retry loading the existing saved draft, or generate a fresh project brief.</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => void load()} className="inline-flex w-fit items-center gap-2 rounded-lg border bg-card px-4 py-2.5 text-sm font-semibold"><RotateCw className="size-4" aria-hidden="true" /> Retry loading brief</button>
                    <button type="button" disabled={generating} onClick={() => void createBrief()} className="inline-flex w-fit items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                      {generating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <FileText className="size-4" aria-hidden="true" />}
                      {generating ? 'Creating brief…' : 'Regenerate project brief'}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-start gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-primary"><FileText className="size-5" aria-hidden="true" /></span><div><h2 className="font-semibold">Create your project brief</h2><p className="mt-1 text-sm text-muted-foreground">Generate an editable draft from the original request and the client’s saved answers.</p></div></div>
                  {continuedWithOpenDecisions && openCount > 0 && <p className="rounded-lg border border-warning bg-warning-soft/70 p-3 text-sm text-warning-foreground">The brief will preserve {openCount} open requirement(s) as unresolved.</p>}
                  <button type="button" disabled={generating} onClick={() => void createBrief()} className="inline-flex w-fit items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                    {generating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <FileText className="size-4" aria-hidden="true" />}
                    {generating ? 'Creating brief…' : 'Create project brief'}
                  </button>
                  {generating && <p role="status" className="text-sm text-muted-foreground">Preparing your draft. The first request may take longer while the server starts.</p>}
                </>
              )}
            </section>
          ) : (
            <>
              <PrdBriefEditor
                key={brief.brief_id}
                sessionId={session.session_id}
                initialBrief={brief}
                session={session}
                readOnly={false}
                versionHistory={session.generated_brief_history}
                onSaved={setBrief}
                onWorkflowContinueStateChange={setCanContinueToFeasibility}
              />
            </>
          )}
        </>
      )}
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
    </div>
  )
}
