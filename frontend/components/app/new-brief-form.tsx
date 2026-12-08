'use client'

import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import * as ReactRouterDom from 'react-router-dom'
import { ArrowRight, Check, Eraser, FileText, Info, Loader2, Sparkles } from 'lucide-react'
import { EASE_OUT, staggerContainer, staggerItem } from '@/components/motion/primitives'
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

  return (
    <motion.div
      key="analyzing"
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0 }}
      className="flex flex-col gap-5 p-6 sm:p-8"
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/20">
            <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          </span>
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-primary">
              <Sparkles className="size-3.5" aria-hidden="true" />
              Step {safeStep + 1} of {total} · AI project setup
            </p>
            <AnimatePresence mode="wait">
              <motion.h2
                key={current.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: EASE_OUT }}
                className="text-lg font-bold tracking-tight text-foreground"
              >
                {current.title}
              </motion.h2>
            </AnimatePresence>
          </div>
        </div>
        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-mono text-xs font-semibold text-emerald-900">
          {safeStep + 1} / {total} steps ({progressPct}%)
        </span>
      </div>

      <AnimatePresence mode="wait">
        <motion.p
          key={`${current.id}-detail`}
          initial={{ opacity: 0, x: -6 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 6 }}
          transition={{ duration: 0.2, ease: EASE_OUT }}
          className="text-sm text-muted-foreground"
        >
          {current.detail}
        </motion.p>
      </AnimatePresence>

      <div className="h-2 overflow-hidden rounded-full bg-slate-100" aria-label={`Analyzing step ${safeStep + 1} of ${total}`}>
        <motion.div
          className="h-full rounded-full bg-gradient-to-r from-[#0b5d45] via-[#16a673] to-[#5ec499]"
          initial={{ width: '15%' }}
          animate={{ width: `${progressPct}%` }}
          transition={{ duration: 0.35, ease: EASE_OUT }}
        />
      </div>

      <ol className="grid gap-2.5 sm:grid-cols-5">
        {PROJECT_ANALYSIS_STEPS.map((step, index) => {
          const isDone = index < safeStep
          const isActive = index === safeStep
          return (
            <motion.li
              key={step.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: index * 0.04, ease: EASE_OUT }}
              aria-current={isActive ? 'step' : undefined}
              className={cn(
                'flex flex-col justify-between rounded-xl border p-3 text-left transition',
                isDone && 'border-emerald-200 bg-emerald-50/70 text-emerald-950',
                isActive && 'border-primary bg-white shadow-sm ring-2 ring-primary/20',
                !isDone && !isActive && 'border-slate-200 bg-white/55 text-slate-500',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider">
                  Step {index + 1}
                </span>
                <span
                  className={cn(
                    'inline-flex size-5 items-center justify-center rounded-full text-[10px] font-bold',
                    isDone && 'bg-emerald-700 text-white',
                    isActive && 'bg-primary text-primary-foreground',
                    !isDone && !isActive && 'bg-slate-200 text-slate-600',
                  )}
                >
                  {isDone ? (
                    <Check className="size-3" aria-hidden="true" />
                  ) : isActive ? (
                    <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                  ) : (
                    index + 1
                  )}
                </span>
              </div>
              <p className={cn('mt-2 text-xs font-semibold leading-snug', isActive && 'text-slate-950')}>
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

  async function submit(e: React.FormEvent) {
    e.preventDefault()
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

  return (
    <div className="flex w-full flex-col gap-4">
      <motion.header
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: EASE_OUT }}
      >
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Step 1 of 4 · New project</p>
        <h1 className="mt-1 text-xl font-bold tracking-tight text-balance md:text-2xl">Describe your project</h1>
        <p className="mt-1 text-xs text-muted-foreground text-pretty">
          Share what you know so far. BriefReady will ask focused questions about decisions that are still open.
        </p>
      </motion.header>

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
                <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                  {error}
                </p>
              )}

              <div className="flex flex-col-reverse gap-2.5 border-t pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={() => { setText(''); setError('') }}
                  disabled={!text}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border bg-white/75 px-4 py-2 text-xs font-medium text-foreground/80 hover:bg-muted disabled:opacity-40"
                >
                  <Eraser className="size-3.5" aria-hidden="true" /> Clear input
                </motion.button>
                <motion.button
                  whileHover={{ y: -1, scale: 1.01 }}
                  whileTap={{ scale: 0.97 }}
                  type="submit"
                  disabled={tooShort || busy}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-95 disabled:opacity-50"
                >
                  Start AI clarification <ArrowRight className="size-4" aria-hidden="true" />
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
