'use client'

import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, CircleHelp, FileText, Loader2, MessageCircle, Quote, Save } from 'lucide-react'
import {
  generateClarificationBrief,
  getClarificationSession,
  rememberClarificationSession,
  submitClarificationAnswer,
  updateClarificationBrief,
  type ClarificationBriefEdits,
  type ClarificationGeneratedBrief,
  type ClarificationQuestion,
  type ClarificationSession,
  type RequirementStatus,
} from '@/lib/clarification-api'
import { Link } from '@/components/navigation/link'
import { EASE_OUT } from '@/components/motion/primitives'
import { cn } from '@/lib/utils'

const STATUS_GROUPS: { status: RequirementStatus; label: string; hint: string }[] = [
  { status: 'confirmed', label: 'Confirmed', hint: 'Supported by the original request or a client answer' },
  { status: 'unclear', label: 'Unclear', hint: 'Mentioned, but still needs a decision' },
  { status: 'missing', label: 'Missing', hint: 'Not specified yet' },
]

function RequirementReview({ session }: { session: ClarificationSession }) {
  const activeRequirements = session.requirements.filter((item) => item.active)
  return (
    <section aria-labelledby="requirements-heading" className="glass-panel flex flex-col gap-4 rounded-2xl border p-4 md:p-5">
      <div>
        <h2 id="requirements-heading" className="text-lg font-semibold">Refined requirements</h2>
        <p className="mt-1 text-sm text-muted-foreground">Client answers are shown separately from quotes in the original request.</p>
      </div>
      {STATUS_GROUPS.map((group) => {
        const items = activeRequirements.filter((item) => item.status === group.status)
        return (
          <section key={group.status} aria-label={`${group.label} requirements`}>
            <h3 className="text-sm font-semibold">
              {group.label} <span className="font-normal text-muted-foreground">· {group.hint}</span>
            </h3>
            {items.length === 0 ? (
              <p className="mt-2 rounded-lg bg-white/60 p-3 text-sm text-muted-foreground">No {group.label.toLowerCase()} requirements.</p>
            ) : (
              <ul className="mt-2 flex flex-col gap-2">
                {items.map((item) => (
                  <li key={item.id} className="rounded-xl border bg-white/70 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="font-medium">{item.requirement}</p>
                      <span className={cn(
                        'rounded-full px-2.5 py-1 text-xs font-semibold capitalize',
                        item.status === 'confirmed' && 'bg-secondary text-primary',
                        item.status === 'unclear' && 'bg-warning-soft text-warning-foreground',
                        item.status === 'missing' && 'bg-muted text-muted-foreground',
                      )}>{item.status}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{item.reason}</p>
                    {item.source_quote && (
                      <blockquote className="mt-3 flex gap-2 rounded-lg bg-secondary/60 p-3 text-sm text-primary">
                        <Quote className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                        <span>Original request: “{item.source_quote}”</span>
                      </blockquote>
                    )}
                    {item.client_answer !== null && (
                      <div className="mt-3 rounded-lg border border-brand/20 bg-white/75 p-3">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-primary">Client answer</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm">{item.client_answer}</p>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      })}
    </section>
  )
}

function DraftBriefEditor({
  sessionId,
  initialBrief,
  onSaved,
}: {
  sessionId: string
  initialBrief: ClarificationGeneratedBrief
  onSaved: (brief: ClarificationGeneratedBrief) => void
}) {
  const [brief, setBrief] = useState(initialBrief)
  const [deliverablesText, setDeliverablesText] = useState(initialBrief.deliverables.join('\n'))
  const [criteriaText, setCriteriaText] = useState(initialBrief.brief.acceptance_criteria.join('\n'))
  const [outOfScopeText, setOutOfScopeText] = useState(initialBrief.out_of_scope.join('\n'))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(true)

  useEffect(() => {
    setBrief(initialBrief)
    setDeliverablesText(initialBrief.deliverables.join('\n'))
    setCriteriaText(initialBrief.brief.acceptance_criteria.join('\n'))
    setOutOfScopeText(initialBrief.out_of_scope.join('\n'))
    setSaved(true)
  }, [initialBrief.updated_at])

  function updateNarrative(key: 'title' | 'overview' | 'scope', value: string) {
    setBrief((current) => ({ ...current, brief: { ...current.brief, [key]: value } }))
    setSaved(false)
  }

  async function save() {
    if (saving) return
    const lines = (value: string) => value.split('\n').map((item) => item.trim()).filter(Boolean)
    const changes: ClarificationBriefEdits = {
      title: brief.brief.title,
      overview: brief.brief.overview,
      scope: brief.brief.scope,
      deliverables: lines(deliverablesText),
      acceptance_criteria: lines(criteriaText),
      out_of_scope: lines(outOfScopeText),
    }
    setSaving(true)
    setError('')
    try {
      const updated = await updateClarificationBrief(sessionId, changes)
      setBrief(updated)
      onSaved(updated)
      setSaved(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The draft could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const fieldClass = 'w-full rounded-xl border bg-white/80 p-3 text-sm leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring'
  const listClass = 'w-full rounded-xl border bg-white/80 p-3 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring'

  return (
    <section className="glass-panel flex flex-col gap-4 rounded-2xl border p-4 md:p-6" aria-labelledby="generated-brief-heading">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-warning-foreground">Draft · Awaiting client review</p>
          <h2 id="generated-brief-heading" className="mt-1 text-lg font-semibold">Project brief</h2>
          <p className="mt-1 text-xs text-muted-foreground">Brief ID: {brief.brief_id}</p>
        </div>
        <button type="button" disabled={saving || saved} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
          {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}
          {saving ? 'Saving...' : saved ? 'Saved' : 'Save edits'}
        </button>
      </header>
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      <div>
        <label htmlFor="draft-title" className="mb-1.5 block text-xs font-semibold">Project title</label>
        <input id="draft-title" maxLength={200} value={brief.brief.title} onChange={(event) => updateNarrative('title', event.target.value)} className={fieldClass} />
      </div>
      <div>
        <label htmlFor="draft-overview" className="mb-1.5 block text-xs font-semibold">Overview</label>
        <textarea id="draft-overview" maxLength={3000} rows={3} value={brief.brief.overview} onChange={(event) => updateNarrative('overview', event.target.value)} className={fieldClass} />
      </div>
      <div>
        <label htmlFor="draft-scope" className="mb-1.5 block text-xs font-semibold">Scope of work</label>
        <textarea id="draft-scope" maxLength={8000} rows={5} value={brief.brief.scope} onChange={(event) => updateNarrative('scope', event.target.value)} className={fieldClass} />
      </div>
      <div>
        <label htmlFor="draft-deliverables" className="mb-1.5 block text-xs font-semibold">Deliverables <span className="font-normal text-muted-foreground">(one per line)</span></label>
        <textarea id="draft-deliverables" rows={4} value={deliverablesText} onChange={(event) => { setDeliverablesText(event.target.value); setSaved(false) }} className={listClass} />
      </div>
      <div>
        <label htmlFor="draft-criteria" className="mb-1.5 block text-xs font-semibold">Acceptance criteria <span className="font-normal text-muted-foreground">(one per line)</span></label>
        <textarea id="draft-criteria" rows={4} value={criteriaText} onChange={(event) => { setCriteriaText(event.target.value); setSaved(false) }} className={listClass} />
      </div>
      <div>
        <label htmlFor="draft-out-of-scope" className="mb-1.5 block text-xs font-semibold">Explicitly out of scope <span className="font-normal text-muted-foreground">(one per line)</span></label>
        <textarea id="draft-out-of-scope" rows={3} value={outOfScopeText} onChange={(event) => { setOutOfScopeText(event.target.value); setSaved(false) }} className={listClass} />
      </div>
      <section className="rounded-xl border bg-white/60 p-4">
        <h3 className="text-sm font-semibold">Unresolved decisions and missing information</h3>
        {brief.unresolved_decisions.length ? (
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {brief.unresolved_decisions.map((item) => (
              <li key={item.requirement_id}>
                <span className="font-medium">{item.description}</span>
                <span className="text-muted-foreground"> — {item.status}{item.skipped ? ', skipped and unresolved' : ': ' + item.reason}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-sm text-muted-foreground">No unresolved decisions.</p>}
      </section>
      <section className="rounded-xl border bg-white/60 p-4">
        <h3 className="text-sm font-semibold">Technical suggestions</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {brief.technical_suggestions.length ? brief.technical_suggestions.join(' · ') : 'No technology choices have been suggested or approved.'}
        </p>
      </section>
      <section className="rounded-xl border bg-white/60 p-4">
        <h3 className="text-sm font-semibold">Original client request</h3>
        <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{brief.original_request}</p>
      </section>
      <section className="rounded-xl border bg-white/60 p-4">
        <h3 className="text-sm font-semibold">Requirements and evidence</h3>
        <ul className="mt-2 flex flex-col gap-3">
          {brief.requirements.map((item) => (
            <li key={item.id} className="border-t pt-3 first:border-0 first:pt-0">
              <p className="text-sm font-medium">{item.requirement} <span className="text-xs font-normal capitalize text-muted-foreground">· {item.status}</span></p>
              {item.source_quote && <blockquote className="mt-1 text-xs text-primary">Original request quote: “{item.source_quote}”</blockquote>}
              {item.client_answer && <p className="mt-1 text-xs text-foreground">Client answer: {item.client_answer}</p>}
            </li>
          ))}
        </ul>
      </section>
    </section>
  )
}

export function ClarificationSessionPage() {
  const { sessionId = '' } = useParams()
  const navigate = useNavigate()
  const [session, setSession] = useState<ClarificationSession | null>(null)
  const [selectedQuestionId, setSelectedQuestionId] = useState('')
  const [selectedOption, setSelectedOption] = useState('')
  const [customAnswer, setCustomAnswer] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [generatingBrief, setGeneratingBrief] = useState(false)
  const [generatedBrief, setGeneratedBrief] = useState<ClarificationGeneratedBrief | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    getClarificationSession(sessionId)
      .then((result) => {
        if (!active) return
        setSession(result)
        rememberClarificationSession(result)
        setSelectedQuestionId(result.current_question?.id ?? result.questions.find((item) => item.active)?.id ?? '')
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'This session could not be loaded.')
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [sessionId])

  const activeQuestions = useMemo(
    () => session?.questions.filter((item) => item.active) ?? [],
    [session],
  )
  const currentIndex = session?.current_question
    ? activeQuestions.findIndex((item) => item.id === session.current_question?.id)
    : activeQuestions.length - 1
  const selectedIndex = activeQuestions.findIndex((item) => item.id === selectedQuestionId)
  const question = selectedIndex >= 0 ? activeQuestions[selectedIndex] : null

  useEffect(() => {
    if (!question) {
      setSelectedOption('')
      setCustomAnswer('')
      return
    }
    const answer = question.answer ?? ''
    const option = question.suggested_options.find((item) => item !== 'Other' && item === answer)
    setSelectedOption(option ?? 'Other')
    setCustomAnswer(option ? '' : answer)
  }, [question?.id, question?.answer])

  async function saveAnswer(skipped = false) {
    if (!session || !question || saving) return
    const answer = skipped ? null : selectedOption === 'Other' ? customAnswer : selectedOption
    if (!skipped && !(answer ?? '').trim()) return
    setSaving(true)
    setError('')
    try {
      const updated = await submitClarificationAnswer(session.session_id, question.id, answer, skipped)
      setSession(updated)
      rememberClarificationSession(updated)
      setSelectedQuestionId(updated.current_question?.id ?? question.id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your response could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  async function generateBrief() {
    if (!session || generatingBrief) return
    setGeneratingBrief(true)
    setError('')
    try {
      setGeneratedBrief(await generateClarificationBrief(session.session_id))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The project brief could not be generated.')
    } finally {
      setGeneratingBrief(false)
    }
  }

  function selectQuestion(next: ClarificationQuestion) {
    setSelectedQuestionId(next.id)
    setError('')
  }

  if (loading) {
    return (
      <div className="glass-panel flex min-h-64 items-center justify-center gap-3 rounded-2xl border p-8" role="status">
        <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
        <span className="text-sm text-muted-foreground">Loading your saved clarification session...</span>
      </div>
    )
  }

  if (error && !session) {
    return (
      <section className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-2xl border bg-card p-8 text-center" role="alert">
        <CircleHelp className="size-8 text-warning-foreground" aria-hidden="true" />
        <h1 className="text-lg font-semibold">Could not open this session</h1>
        <p className="text-sm text-muted-foreground">{error}</p>
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => window.location.reload()} className="rounded-lg border px-4 py-2 text-sm font-semibold">Try again</button>
          <Link href="/dashboard/new" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">New project</Link>
        </div>
      </section>
    )
  }

  if (!session) return null

  const saved = !!question && (question.answer !== null || question.skipped)
  const visibleAnswer = selectedOption === 'Other' ? customAnswer : selectedOption
  const nextQuestion = selectedIndex >= 0 ? activeQuestions[selectedIndex + 1] : undefined
  const previousQuestion = selectedIndex > 0 ? activeQuestions[selectedIndex - 1] : undefined
  const canVisitNext = !!nextQuestion && (nextQuestion.id === session.current_question?.id || nextQuestion.answer !== null || nextQuestion.skipped)
  const completionPercent = session.progress.total_questions
    ? Math.round(((session.progress.answered_questions + session.progress.skipped_questions) / session.progress.total_questions) * 100)
    : 100

  return (
    <div className="flex flex-col gap-4">
      <Link href="/dashboard/new" className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden="true" /> New project
      </Link>

      <motion.header
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: EASE_OUT }}
        className="glass-panel rounded-2xl border p-4 md:p-5"
      >
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Step 2 of 4 · AI guided clarification</p>
        <h1 className="mt-1 text-xl font-bold tracking-tight md:text-2xl">Let’s make the project specific</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">{session.original_request}</p>
      </motion.header>

      {question ? (
        <motion.section
          key={question.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: EASE_OUT }}
          className="glass-panel flex flex-col gap-4 rounded-2xl border p-4 md:p-6"
          aria-labelledby="question-heading"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">
              Question {selectedIndex + 1} of {session.progress.total_questions}
            </p>
            <span className={cn(
              'rounded-full px-2.5 py-1 text-xs font-medium',
              question.required ? 'bg-warning-soft text-warning-foreground' : 'bg-muted text-muted-foreground',
            )}>{question.required ? 'Needed to define the core scope' : 'Optional'}</span>
          </div>

          <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-label={`${completionPercent}% answered or skipped`}>
            <motion.div className="h-full rounded-full bg-gradient-to-r from-primary to-brand" animate={{ width: `${completionPercent}%` }} />
          </div>

          <div>
            <h2 id="question-heading" className="text-lg font-semibold leading-snug text-balance md:text-xl">{question.question}</h2>
            <p className="mt-2 flex items-start gap-2 text-sm leading-relaxed text-muted-foreground">
              <MessageCircle className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              {question.why_needed}
            </p>
          </div>

          <fieldset disabled={saving}>
            <legend className="mb-2 text-xs font-semibold text-foreground/80">Choose an answer</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {question.suggested_options.map((option) => {
                const isOther = option.trim().toLowerCase() === 'other'
                const value = isOther ? 'Other' : option
                const selected = selectedOption === value
                return (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedOption(value)}
                    className={cn(
                      'flex min-h-12 items-center justify-between rounded-xl border bg-white/75 px-4 py-3 text-left text-sm transition hover:border-brand/50 hover:bg-secondary/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                      selected && 'border-primary bg-secondary/75 text-primary shadow-sm',
                    )}
                  >
                    <span>{option}</span>
                    {selected && <Check className="size-4 shrink-0" aria-hidden="true" />}
                  </button>
                )
              })}
            </div>
          </fieldset>

          {selectedOption === 'Other' && (
            <div>
              <label htmlFor="custom-answer" className="mb-1.5 block text-xs font-semibold">Your answer</label>
              <textarea
                id="custom-answer"
                value={customAnswer}
                onChange={(event) => setCustomAnswer(event.target.value)}
                maxLength={4000}
                rows={3}
                disabled={saving}
                placeholder="Type a different answer..."
                className="w-full resize-y rounded-xl border bg-white/80 p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          )}

          {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}

          <div className="flex flex-col-reverse gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center justify-between gap-2 sm:justify-start">
              <button
                type="button"
                disabled={!previousQuestion || saving}
                onClick={() => previousQuestion && selectQuestion(previousQuestion)}
                className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-40"
              >
                <ArrowLeft className="size-4" aria-hidden="true" /> Previous
              </button>
              {question.required ? (
                <span className="px-2 text-xs text-muted-foreground">Please answer this required question.</span>
              ) : (
                <button
                  type="button"
                  disabled={saving || saved}
                  onClick={() => void saveAnswer(true)}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:opacity-40"
                >Skip for now</button>
              )}
            </div>
            <div className="flex justify-end gap-2">
              {nextQuestion && (
                <button
                  type="button"
                  disabled={!canVisitNext || saving}
                  onClick={() => selectQuestion(nextQuestion)}
                  className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-40"
                >Next <ArrowRight className="size-4" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                disabled={saving || !visibleAnswer.trim() || (saved && question.answer === visibleAnswer && !question.skipped)}
                onClick={() => void saveAnswer(false)}
                className="inline-flex min-w-32 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              >
                {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}
                {saving ? 'Saving...' : saved ? 'Update answer' : 'Save answer'}
              </button>
            </div>
          </div>

          {activeQuestions.length > 1 && (
            <nav aria-label="Question navigation" className="flex flex-wrap gap-2 border-t pt-3">
              {activeQuestions.map((item, index) => {
                const isAccessible = index <= currentIndex || item.answer !== null || item.skipped
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!isAccessible || saving}
                    onClick={() => selectQuestion(item)}
                    aria-label={`Go to question ${index + 1}${item.answer !== null ? ', answered' : item.skipped ? ', skipped' : ''}`}
                    aria-current={item.id === question.id ? 'step' : undefined}
                    className={cn(
                      'flex size-8 items-center justify-center rounded-full border text-xs font-semibold disabled:opacity-30',
                      item.id === question.id && 'border-primary bg-primary text-primary-foreground',
                      item.id !== question.id && (item.answer !== null || item.skipped) && 'border-brand/40 bg-secondary text-primary',
                    )}
                  >{index + 1}</button>
                )
              })}
            </nav>
          )}
        </motion.section>
      ) : (
        <section className="glass-panel flex flex-col items-center gap-3 rounded-2xl border p-8 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-secondary text-primary"><Check className="size-6" /></span>
          <h2 className="text-lg font-semibold">You’re up to date</h2>
          <p className="max-w-lg text-sm text-muted-foreground">
            There are no unanswered questions. Review the current requirement statuses below; optional skipped decisions remain marked as missing.
          </p>
        </section>
      )}

      <RequirementReview session={session} />

      {session.progress.completion_status === 'complete' && (
        <section className="glass-panel flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold">Ready for your project brief?</h2>
            <p className="mt-1 text-sm text-muted-foreground">Generate an editable draft using the original request and your answers.</p>
          </div>
          <button
            type="button"
            disabled={generatingBrief}
            onClick={() => void generateBrief()}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {generatingBrief ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <FileText className="size-4" aria-hidden="true" />}
            {generatingBrief ? 'Generating draft...' : session.generated_brief_id ? 'Open saved draft' : 'Generate project brief'}
          </button>
        </section>
      )}
      {error && session && !question && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      {generatedBrief && (
        <DraftBriefEditor
          key={generatedBrief.brief_id}
          sessionId={session.session_id}
          initialBrief={generatedBrief}
          onSaved={setGeneratedBrief}
        />
      )}
    </div>
  )
}
