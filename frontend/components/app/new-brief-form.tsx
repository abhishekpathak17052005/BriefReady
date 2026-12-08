'use client'

import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Eraser, FileText, Info, Loader2 } from 'lucide-react'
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

export function NewBriefForm() {
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [recentSessions, setRecentSessions] = useState<RecentClarificationSession[]>([])
  const tooShort = text.trim().length < MIN_LENGTH

  useEffect(() => setRecentSessions(getRecentClarificationSessions()), [])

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
            <motion.div
              key="analyzing"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="flex min-h-56 flex-col items-center justify-center gap-4 p-8 text-center"
              role="status"
              aria-live="polite"
            >
              <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/20">
                <Loader2 className="size-5 animate-spin" />
              </span>
              <div>
                <h2 className="text-base font-semibold">Reviewing your project</h2>
                <p className="mt-1 text-sm text-muted-foreground">Finding requirements and preparing clarification questions.</p>
              </div>
            </motion.div>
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
