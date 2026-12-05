'use client'

import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Check, Eraser, Info, Loader2, Sparkles } from 'lucide-react'
import { EASE_OUT, staggerContainer, staggerItem } from '@/components/motion/primitives'
import { actions } from '@/lib/store'
import { SAMPLE_REQUESTS } from '@/lib/sample-data'
import { cn } from '@/lib/utils'

const MIN_LENGTH = 20

const ANALYSIS_STEPS = [
  'Reading client request…',
  'Extracting atomic requirements & quotes…',
  'Flagging unclear wording & missing decisions…',
  'Preparing deliverables & structured brief…',
]

export function NewBriefForm() {
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [stepIdx, setStepIdx] = useState(0)
  const tooShort = text.trim().length < MIN_LENGTH

  useEffect(() => {
    if (!busy) {
      setStepIdx(0)
      return
    }
    const timer = window.setInterval(() => {
      setStepIdx((prev) => (prev < ANALYSIS_STEPS.length - 1 ? prev + 1 : prev))
    }, 320)
    return () => window.clearInterval(timer)
  }, [busy])

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (tooShort || busy) return
    setBusy(true)
    window.setTimeout(() => {
      const brief = actions.addBrief(text)
      navigate(`/dashboard/briefs/${brief.id}`)
    }, 1350)
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <motion.header
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: EASE_OUT }}
      >
        <h1 className="text-xl font-bold tracking-tight text-balance md:text-2xl">Create a New Project Brief</h1>
        <p className="mt-1 text-xs text-muted-foreground text-pretty">
          Describe your project idea. Let BriefReady organize the requirements.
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
              transition={{ duration: 0.25 }}
              className="flex flex-col gap-5 p-6 md:p-8"
              role="status"
              aria-live="polite"
            >
              <div className="flex items-center gap-3.5">
                <span className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/20">
                  <Loader2 className="size-5 animate-spin" />
                </span>
                <div>
                  <h2 className="text-base font-semibold">{ANALYSIS_STEPS[stepIdx]}</h2>
                  <p className="text-xs text-muted-foreground">
                    Mapping evidence quotes and identifying missing decisions.
                  </p>
                </div>
              </div>

              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <motion.div
                  className="h-full rounded-full bg-gradient-to-r from-primary to-brand"
                  initial={{ width: '15%' }}
                  animate={{ width: `${((stepIdx + 1) / ANALYSIS_STEPS.length) * 100}%` }}
                  transition={{ duration: 0.3, ease: EASE_OUT }}
                />
              </div>

              <ul className="space-y-2.5">
                {ANALYSIS_STEPS.map((label, idx) => {
                  const done = idx < stepIdx
                  const current = idx === stepIdx
                  return (
                    <li key={label} className="flex items-center gap-2.5 text-xs">
                      {done ? (
                        <span className="flex size-5 items-center justify-center rounded-full bg-secondary text-primary">
                          <Check className="size-3" />
                        </span>
                      ) : current ? (
                        <span className="flex size-5 items-center justify-center rounded-full bg-primary/15 text-primary">
                          <Loader2 className="size-3 animate-spin" />
                        </span>
                      ) : (
                        <span className="size-5 rounded-full border border-border bg-white/60" />
                      )}
                      <span className={current ? 'font-semibold text-foreground' : done ? 'text-muted-foreground' : 'text-muted-foreground/60'}>
                        {label}
                      </span>
                    </li>
                  )
                })}
              </ul>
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
                  <Sparkles className="size-3.5 text-brand" aria-hidden="true" />
                  Quick-fill a sample client request:
                </legend>
                <motion.div
                  variants={staggerContainer}
                  initial="hidden"
                  animate="visible"
                  className="grid gap-2.5 md:grid-cols-3"
                >
                  {SAMPLE_REQUESTS.map((s) => (
                    <motion.button
                      key={s.title}
                      variants={staggerItem}
                      whileHover={{ y: -2, transition: { duration: 0.16 } }}
                      whileTap={{ scale: 0.985 }}
                      type="button"
                      onClick={() => setText(s.text)}
                      className={cn(
                        'rounded-xl border bg-white/65 p-3 text-left backdrop-blur-xs transition-colors hover:border-brand/50 hover:bg-secondary/50',
                        text === s.text && 'border-brand bg-secondary/70 shadow-xs',
                      )}
                    >
                      <span className="block text-xs font-semibold">{s.title}</span>
                      <span className="mt-1 line-clamp-2 text-xs leading-snug text-muted-foreground">{s.text}</span>
                    </motion.button>
                  ))}
                </motion.div>
              </fieldset>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="description" className="text-xs font-semibold">Project Description</label>
                  <span className="rounded bg-white/80 px-2 py-0.5 text-[11px] text-foreground/80" aria-live="polite">
                    {text.length} characters
                  </span>
                </div>
                <textarea
                  id="description"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  rows={4}
                  placeholder="Describe your project idea in a few sentences..."
                  className="w-full resize-y rounded-xl border bg-white/80 p-3 text-sm leading-relaxed outline-none backdrop-blur-xs transition-shadow placeholder:text-muted-foreground focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <p className="flex items-start gap-2 rounded-xl border border-brand/25 bg-secondary/60 p-2.5 text-xs text-foreground/90 backdrop-blur-xs">
                <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                Don&apos;t worry if your idea isn&apos;t fully defined. BriefReady will identify what&apos;s clear and what needs clarification.
              </p>

              <div className="flex flex-col-reverse gap-2.5 border-t pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={() => setText('')}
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
                  Generate Brief <ArrowRight className="size-4" aria-hidden="true" />
                </motion.button>
              </div>
              {tooShort && text.length > 0 && (
                <p className="-mt-1 text-right text-xs text-muted-foreground">Add at least {MIN_LENGTH} characters to generate a brief.</p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.form>
    </div>
  )
}
