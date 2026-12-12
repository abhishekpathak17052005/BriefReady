'use client'

import { useEffect, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import * as ReactRouterDom from 'react-router-dom'
import { ArrowRight, Check, Eraser, FileText, Info, Loader2 } from 'lucide-react'
import { BriefReadyAiMark } from '@/components/ui/briefready-ai-mark'
import { EASE_OUT, staggerContainer, staggerItem } from '@/components/motion/primitives'
import { ProjectWorkflowProgress } from '@/components/app/project-workflow'
import { SAMPLE_REQUESTS } from '@/lib/sample-data'
import {
  createClarificationSession,
  getRecentClarificationSessions,
  rememberClarificationSession,
  ApiRequestError,
  type RecentClarificationSession,
} from '@/lib/clarification-api'
import { cn } from '@/lib/utils'

const MIN_LENGTH = 20

export const PROJECT_ANALYSIS_STEPS = [
  {
    id: 'validate',
    title: 'Validating your request',
    detail: 'Checking project description clarity and scope boundaries.',
  },
  {
    id: 'extract',
    title: 'Extracting explicit requirements',
    detail: 'Pinpointing exact client statements and linking verified source quotes.',
  },
  {
    id: 'design-check',
    title: 'Checking scope & design parameters',
    detail: 'Reviewing features, theme colors, typography/fonts, and 3D/animation choices.',
  },
  {
    id: 'quiz',
    title: 'Preparing clarification quiz',
    detail: 'Generating targeted questions for open or omitted client decisions.',
  },
  {
    id: 'workspace',
    title: 'Saving project workspace',
    detail: 'Setting up your clarification session, PRD draft tracker, and delivery plan.',
  },
] as const

export function ProjectAnalysisStepper({ activeStep = 0 }: { activeStep?: number }) {
  const safeStep = Math.max(0, Math.min(PROJECT_ANALYSIS_STEPS.length - 1, activeStep))
  const current = PROJECT_ANALYSIS_STEPS[safeStep]
  const total = PROJECT_ANALYSIS_STEPS.length
  const progressPct = Math.round(((safeStep + 1) / total) * 100)
  const reducedMotion = useReducedMotion()

  return (
    <motion.div
      key="analyzing"
      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
      transition={{ duration: 0.24, ease: EASE_OUT }}
      className="flex flex-col gap-5 p-5 sm:p-7"
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <div className="relative flex size-11 shrink-0 items-center justify-center rounded-xl border border-emerald-200/90 bg-emerald-50/80 shadow-2xs">
            {!reducedMotion && (
              <motion.span
                aria-hidden="true"
                animate={{ rotate: 360 }}
                transition={{ duration: 5, repeat: Infinity, ease: 'linear' }}
                className="absolute inset-1 rounded-lg border border-dashed border-[#10A779]/45"
              />
            )}
            <span className="relative flex size-7 items-center justify-center rounded-lg bg-[#075B46] text-white shadow-2xs">
              <BriefReadyAiMark className="size-4 text-white" />
            </span>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#075B46]">
              Step {safeStep + 1} of {total} · AI project setup
            </p>
            <AnimatePresence mode="wait">
              <motion.h2
                key={current.id}
                initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: EASE_OUT }}
                className="mt-0.5 text-lg font-bold tracking-tight text-foreground"
              >
                {current.title}
              </motion.h2>
            </AnimatePresence>
          </div>
        </div>
        <span className="inline-flex items-center rounded-full border border-emerald-200/90 bg-emerald-50/85 px-3 py-1 text-xs font-semibold tabular-nums text-[#075B46]">
          {safeStep + 1} / {total} steps ({progressPct}%)
        </span>
      </div>

      <AnimatePresence mode="wait">
        <motion.p
          key={`${current.id}-detail`}
          initial={reducedMotion ? false : { opacity: 0, x: -4 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reducedMotion ? undefined : { opacity: 0, x: 4 }}
          transition={{ duration: 0.18, ease: EASE_OUT }}
          className="text-sm leading-relaxed text-muted-foreground"
        >
          {current.detail}
        </motion.p>
      </AnimatePresence>

      <div className="relative h-2 overflow-hidden rounded-full bg-emerald-950/[0.06]" aria-label={`Analyzing step ${safeStep + 1} of ${total}`}>
        <motion.div
          className="relative h-full rounded-full bg-gradient-to-r from-[#075B46] via-[#10A779] to-[#5ec499]"
          initial={reducedMotion ? false : { width: '12%' }}
          animate={{ width: `${progressPct}%` }}
          transition={{ duration: 0.42, ease: EASE_OUT }}
        >
          <span
            aria-hidden="true"
            className="absolute right-0.5 top-1/2 size-1 -translate-y-1/2 rounded-full bg-white/90 shadow-[0_0_6px_rgba(255,255,255,0.9)]"
          />
        </motion.div>
      </div>

      <ol className="grid gap-2.5 sm:grid-cols-5">
        {PROJECT_ANALYSIS_STEPS.map((step, index) => {
          const isDone = index < safeStep
          const isActive = index === safeStep
          return (
            <motion.li
              key={step.id}
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{
                opacity: 1,
                y: isActive && !reducedMotion ? -2 : 0,
              }}
              transition={{ duration: 0.24, delay: index * 0.035, ease: EASE_OUT }}
              aria-current={isActive ? 'step' : undefined}
              className={cn(
                'flex flex-col justify-between rounded-xl border p-3.5 text-left transition-colors duration-200',
                isDone && 'border-emerald-200/90 bg-emerald-50/75 text-emerald-950',
                isActive && 'border-[#10A779]/60 bg-white/95 shadow-[0_10px_24px_-10px_rgba(16,167,121,0.28)] ring-1 ring-[#10A779]/25',
                !isDone && !isActive && 'border-border/75 bg-white/50 text-muted-foreground',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={cn(
                  'text-[10px] font-bold uppercase tracking-wider tabular-nums',
                  isActive ? 'text-[#075B46]' : isDone ? 'text-emerald-800' : 'text-muted-foreground',
                )}>
                  Step {index + 1}
                </span>
                <span
                  className={cn(
                    'relative inline-flex size-5 items-center justify-center rounded-full text-[10px] font-bold tabular-nums transition-colors',
                    isDone && 'bg-[#075B46] text-white',
                    isActive && 'bg-[#10A779] text-white shadow-2xs',
                    !isDone && !isActive && 'bg-muted text-muted-foreground',
                  )}
                >
                  {isDone ? (
                    <motion.span
                      initial={reducedMotion ? false : { scale: 0.6, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: 0.18, ease: EASE_OUT }}
                      className="inline-flex"
                    >
                      <Check className="size-3" aria-hidden="true" />
                    </motion.span>
                  ) : isActive ? (
                    <Loader2 className={cn('size-3', !reducedMotion && 'animate-spin')} aria-hidden="true" />
                  ) : (
                    index + 1
                  )}
                </span>
              </div>
              <p className={cn(
                'mt-2.5 text-xs font-semibold leading-snug',
                isActive ? 'text-foreground' : isDone ? 'text-emerald-950' : 'text-muted-foreground',
              )}>
                {step.title}
              </p>
            </motion.li>
          )
        })}
      </ol>
    </motion.div>
  )
}

export function NewBriefForm() {
  const navigate = ReactRouterDom.useNavigate()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [analysisStep, setAnalysisStep] = useState(0)
  const [error, setError] = useState('')
  const [recentSessions, setRecentSessions] = useState<RecentClarificationSession[]>([])
  const tooShort = text.trim().length < MIN_LENGTH

  useEffect(() => setRecentSessions(getRecentClarificationSessions()), [])

  useEffect(() => {
    if (!busy) {
      setAnalysisStep(0)
      return
    }
    setAnalysisStep(0)
    const timer = window.setInterval(() => {
      setAnalysisStep((prev) => (prev < PROJECT_ANALYSIS_STEPS.length - 1 ? prev + 1 : prev))
    }, 1600)
    return () => window.clearInterval(timer)
  }, [busy])

  async function runSubmission() {
    if (tooShort || busy) return
    setBusy(true)
    setError('')
    try {
      const session = await createClarificationSession(text)
      rememberClarificationSession(session)
      setRecentSessions(getRecentClarificationSessions())
      navigate(`/dashboard/clarification-sessions/${session.session_id}`)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'The clarification session could not be created. Please try again.'
      setError(`${message}${cause instanceof ApiRequestError && cause.requestId ? ` (Request ID: ${cause.requestId})` : ''}`)
      setBusy(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    await runSubmission()
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <motion.header
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: EASE_OUT }}
        className="workflow-step-header p-5 md:p-6"
      >
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Step 1 of 6 · New project</p>
        <h1 className="mt-1 text-xl font-bold tracking-tight text-balance md:text-2xl">Describe your project</h1>
        <p className="mt-1 text-xs text-muted-foreground text-pretty">
          Share what you know so far. BriefReady will ask focused questions about decisions that are still open.
        </p>
      </motion.header>

      <ProjectWorkflowProgress activeStep={1} />

      <motion.form
        onSubmit={submit}
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.06, ease: EASE_OUT }}
        className="glass-panel relative overflow-hidden rounded-2xl border"
      >
        <div className="h-1 bg-gradient-to-r from-[#0b5d45] via-[#16a673] to-[#8fd3b5]" />

        <AnimatePresence mode="wait">
          {busy ? (
            <ProjectAnalysisStepper activeStep={analysisStep} />
          ) : (
            <motion.div
              key="form-body"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex flex-col gap-3.5 p-4 md:p-5"
            >
              <fieldset className="flex flex-col gap-1.5">
                <legend className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-foreground/80">
                  <FileText className="size-3.5 text-primary" aria-hidden="true" />
                  Quick-fill a sample client request:
                </legend>
                <motion.div
                  variants={staggerContainer}
                  initial="hidden"
                  animate="visible"
                  className="grid gap-2.5 md:grid-cols-3"
                >
                  {SAMPLE_REQUESTS.map((sample) => (
                    <motion.button
                      key={sample.title}
                      variants={staggerItem}
                      whileHover={{ y: -2, transition: { duration: 0.16 } }}
                      whileTap={{ scale: 0.985 }}
                      type="button"
                      onClick={() => setText(sample.text)}
                      className={cn(
                        'rounded-xl border bg-white/65 p-3 text-left backdrop-blur-xs transition-colors hover:border-brand/50 hover:bg-secondary/50',
                        text === sample.text && 'border-brand bg-secondary/70 shadow-xs',
                      )}
                    >
                      <span className="block text-xs font-semibold">{sample.title}</span>
                      <span className="mt-1 line-clamp-2 text-xs leading-snug text-muted-foreground">{sample.text}</span>
                    </motion.button>
                  ))}
                </motion.div>
              </fieldset>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="description" className="text-xs font-semibold">Project description</label>
                  <span className="rounded bg-white/80 px-2 py-0.5 text-[11px] tabular-nums text-foreground/80" aria-live="polite">
                    {text.length} characters
                  </span>
                </div>
                <textarea
                  id="description"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  rows={5}
                  maxLength={20000}
                  placeholder="For example: I need an ecommerce website for my clothing business..."
                  className="w-full resize-y rounded-xl border bg-white/80 p-3 text-sm leading-relaxed outline-none backdrop-blur-xs transition-shadow placeholder:text-muted-foreground focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <p className="flex items-start gap-2 rounded-xl border border-brand/25 bg-secondary/60 p-2.5 text-xs text-foreground/90 backdrop-blur-xs">
                <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                You do not need to have every detail figured out. Your answers will refine the project requirements.
              </p>

              {error && (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                  <p className="min-w-0 flex-1">{error}</p>
                  <button
                    type="button"
                    onClick={() => void runSubmission()}
                    disabled={tooShort || busy}
                    className="inline-flex h-8 shrink-0 items-center justify-center rounded-[9px] border border-destructive/30 bg-white px-3 text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"
                  >
                    Retry analysis
                  </button>
                </div>
              )}

              <div className="flex flex-col-reverse gap-2.5 border-t pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={() => { setText(''); setError('') }}
                  disabled={!text}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-control)] border bg-white/75 px-4 text-sm font-medium leading-none whitespace-nowrap text-foreground/85 hover:bg-muted disabled:pointer-events-none disabled:opacity-45"
                >
                  <Eraser className="size-4 shrink-0" aria-hidden="true" /> Clear input
                </motion.button>
                <motion.button
                  whileHover={{ y: -1, scale: 1.01 }}
                  whileTap={{ scale: 0.97 }}
                  type="submit"
                  disabled={tooShort || busy}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-control)] bg-primary px-4 text-sm font-semibold leading-none whitespace-nowrap text-primary-foreground shadow-sm transition-opacity hover:opacity-95 disabled:pointer-events-none disabled:opacity-50"
                >
                  Start AI clarification <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </motion.button>
              </div>
              {tooShort && text.length > 0 && (
                <p className="-mt-1 text-right text-xs text-muted-foreground">Add at least 20 characters to continue.</p>
              )}

              {recentSessions.length > 0 && (
                <section aria-labelledby="recent-sessions-heading" className="border-t pt-3">
                  <h2 id="recent-sessions-heading" className="text-xs font-semibold">Continue a saved AI session</h2>
                  <ul className="mt-2 flex flex-col gap-1.5">
                    {recentSessions.map((session) => (
                      <li key={session.sessionId}>
                        <button
                          type="button"
                          onClick={() => navigate(`/dashboard/clarification-sessions/${session.sessionId}`)}
                          className="w-full truncate rounded-lg px-2 py-2 text-left text-xs text-muted-foreground hover:bg-secondary hover:text-foreground"
                        >
                          {session.projectDescription}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.form>
    </div>
  )
}
