'use client'

import { useEffect, useRef, useState } from 'react'
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
} from 'framer-motion'
import {
  ArrowLeftRight,
  CheckCircle2,
  FileSignature,
  Flag,
  MessageSquareText,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { EXAMPLE_REQUEST, LANDING_MOTION, SCOPE_STATES } from './motion'
import { cn } from '@/lib/utils'

interface StoryStep {
  id: string
  label: string
  summary: string
  icon: LucideIcon
}

const STORY_STEPS: readonly StoryStep[] = [
  {
    id: 'scope',
    label: 'Scope',
    summary: 'Unclear wording like “modern” turns into a confirmed layout and payment requirement.',
    icon: MessageSquareText,
  },
  {
    id: 'match',
    label: 'Match',
    summary: 'A matching freelancer profile appears alongside the approved brief (example profile).',
    icon: Users,
  },
  {
    id: 'propose',
    label: 'Propose',
    summary: 'Example budget and timeline move between offer and counter-offer until both sides align.',
    icon: ArrowLeftRight,
  },
  {
    id: 'sign',
    label: 'Sign',
    summary: 'Both parties sign the same agreement version before work begins.',
    icon: FileSignature,
  },
  {
    id: 'deliver',
    label: 'Deliver',
    summary: 'Work is submitted and approved phase by phase. Live milestone payments are still in progress.',
    icon: Flag,
  },
]

function StatePill({ state }: { state: keyof typeof SCOPE_STATES }) {
  const meta = SCOPE_STATES[state]
  const Icon = meta.icon
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold',
        meta.bgClass,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {meta.label}
    </span>
  )
}

function StageCard({ stepIndex, reduced }: { stepIndex: number; reduced: boolean }) {
  const transition = reduced
    ? { duration: 0 }
    : { duration: LANDING_MOTION.slow, ease: LANDING_MOTION.ease }

  return (
    <div
      aria-hidden="true"
      className="flex min-h-[290px] w-full flex-col justify-between rounded-2xl border border-border bg-card p-6 sm:min-h-[320px] sm:p-8"
    >
      <AnimatePresence mode="wait">
        {stepIndex === 0 && (
          <motion.div
            key="stage-scope"
            initial={reduced ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, y: -8 }}
            transition={transition}
            className="flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-muted-foreground">Example request</p>
              <StatePill state="confirmed" />
            </div>
            <p className="rounded-xl border border-border bg-background p-4 text-sm leading-relaxed text-foreground">
              “{EXAMPLE_REQUEST}”
            </p>
            <div className="space-y-2.5 border-t border-border pt-4">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span>Online card checkout</span>
                <StatePill state="confirmed" />
              </div>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span>Visual style &amp; layout direction</span>
                <StatePill state="confirmed" />
              </div>
            </div>
          </motion.div>
        )}

        {stepIndex === 1 && (
          <motion.div
            key="stage-match"
            initial={reduced ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, y: -8 }}
            transition={transition}
            className="grid gap-4 sm:grid-cols-2"
          >
            <div className="rounded-xl border border-border bg-background p-4">
              <p className="text-xs font-semibold text-muted-foreground">Approved brief (example)</p>
              <p className="mt-2 font-semibold text-foreground">Online store with card checkout</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <StatePill state="confirmed" />
              </div>
            </div>
            <motion.div
              initial={reduced ? false : { opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              transition={transition}
              className="rounded-xl border border-primary/25 bg-secondary/40 p-4"
            >
              <p className="text-xs font-semibold text-primary">Example profile</p>
              <p className="mt-2 font-semibold text-foreground">Storefront specialist</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Matched to catalog, checkout, and responsive UI scope
              </p>
            </motion.div>
          </motion.div>
        )}

        {stepIndex === 2 && (
          <motion.div
            key="stage-propose"
            initial={reduced ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, y: -8 }}
            transition={transition}
            className="space-y-3"
          >
            <p className="text-xs font-semibold text-muted-foreground">
              Example proposal &amp; counter-offer (illustrative figures)
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-background p-4">
                <p className="text-xs font-semibold text-muted-foreground">Initial offer</p>
                <p className="tabular-nums mt-1 text-xl font-semibold text-foreground">₹60,000</p>
                <p className="mt-0.5 text-xs text-muted-foreground">4 weeks · 2 milestones</p>
              </div>
              <motion.div
                initial={reduced ? false : { opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                transition={transition}
                className="rounded-xl border border-primary/30 bg-secondary/40 p-4"
              >
                <p className="text-xs font-semibold text-primary">Counter-offer aligned</p>
                <p className="tabular-nums mt-1 text-xl font-semibold text-foreground">₹68,000</p>
                <p className="mt-0.5 text-xs text-muted-foreground">5 weeks · includes QA pass</p>
              </motion.div>
            </div>
          </motion.div>
        )}

        {stepIndex === 3 && (
          <motion.div
            key="stage-sign"
            initial={reduced ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, y: -8 }}
            transition={transition}
            className="space-y-5"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-muted-foreground">Project Services Agreement</p>
              <StatePill state="agreed" />
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <p className="text-xs font-medium text-muted-foreground">Client signature</p>
                <svg viewBox="0 0 180 48" className="mt-2 h-12 w-full border-b border-border">
                  <motion.path
                    d="M12 34 C 34 8, 46 38, 66 20 C 84 6, 92 38, 118 24 C 134 16, 150 26, 166 22"
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    initial={reduced ? { pathLength: 1 } : { pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={reduced ? { duration: 0 } : { duration: LANDING_MOTION.story, ease: LANDING_MOTION.ease }}
                  />
                </svg>
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground">Freelancer signature</p>
                <svg viewBox="0 0 180 48" className="mt-2 h-12 w-full border-b border-border">
                  <motion.path
                    d="M14 30 C 30 14, 52 38, 74 18 C 94 2, 108 38, 132 22 C 146 12, 156 28, 168 20"
                    fill="none"
                    stroke="var(--brand)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    initial={reduced ? { pathLength: 1 } : { pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={
                      reduced
                        ? { duration: 0 }
                        : { duration: LANDING_MOTION.story, delay: 0.2, ease: LANDING_MOTION.ease }
                    }
                  />
                </svg>
              </div>
            </div>
          </motion.div>
        )}

        {stepIndex === 4 && (
          <motion.div
            key="stage-deliver"
            initial={reduced ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, y: -8 }}
            transition={transition}
            className="space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-muted-foreground">Phase delivery tracking</p>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand">
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                Submitted &amp; approved
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
              <motion.div
                initial={reduced ? { scaleX: 1 } : { scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={reduced ? { duration: 0 } : { duration: LANDING_MOTION.story, ease: LANDING_MOTION.ease }}
                style={{ transformOrigin: 'left center' }}
                className="h-full w-full rounded-full bg-primary"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Milestone tracking is active; automated live payment release is only partly built.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export function HowItWorksStory() {
  const prefersReducedMotion = useReducedMotion()
  const sectionRef = useRef<HTMLElement>(null)
  const [stepIndex, setStepIndex] = useState(0)
  const [canUseSticky, setCanUseSticky] = useState(false)

  useEffect(() => {
    const check = () => {
      setCanUseSticky(window.innerWidth >= 1024 && window.innerHeight >= 640 && !prefersReducedMotion)
    }
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [prefersReducedMotion])

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start start', 'end end'],
  })

  const lineScale = useTransform(scrollYProgress, [0, 1], [0, 1])

  useMotionValueEvent(scrollYProgress, 'change', (latest) => {
    if (!canUseSticky) return
    const next = Math.min(
      STORY_STEPS.length - 1,
      Math.max(0, Math.floor(latest * STORY_STEPS.length)),
    )
    setStepIndex((prev) => (prev === next ? prev : next))
  })

  const scrollToStep = (targetIdx: number) => {
    setStepIndex(targetIdx)
    const section = sectionRef.current
    if (!section || !canUseSticky) return
    const top = section.offsetTop
    const scrollable = Math.max(1, section.offsetHeight - window.innerHeight)
    const y = top + (targetIdx / (STORY_STEPS.length - 1)) * scrollable
    window.scrollTo({ top: y, behavior: prefersReducedMotion ? 'auto' : 'smooth' })
  }

  return (
    <section
      ref={sectionRef}
      id="process"
      style={{ paddingBlock: canUseSticky ? undefined : 'clamp(4rem, 10vw, 8rem)' }}
      className={cn(
        'scroll-mt-20 bg-card',
        canUseSticky && 'min-h-[360svh]',
      )}
    >
      {canUseSticky ? (
        <div className="sticky top-16 flex min-h-[calc(100svh-4rem)] items-center py-12">
          <div className="mx-auto w-full max-w-7xl px-5 md:px-8">
            <div className="mb-10 max-w-2xl">
              <h2 className="text-3xl font-semibold md:text-4xl">How it works</h2>
              <p className="mt-2 text-muted-foreground">
                Scroll through one example request as it moves from draft note to delivered phases.
              </p>
            </div>

            <div className="grid grid-cols-12 items-start gap-10">
              <div className="relative col-span-4">
                <span
                  aria-hidden="true"
                  className="absolute left-5 top-5 bottom-5 w-0.5 bg-border"
                />
                <motion.span
                  aria-hidden="true"
                  style={{ scaleY: lineScale, transformOrigin: 'top center' }}
                  className="absolute left-5 top-5 bottom-5 w-0.5 bg-primary"
                />

                <ol className="relative space-y-5">
                  {STORY_STEPS.map((step, idx) => {
                    const Icon = step.icon
                    const isActive = idx === stepIndex
                    const isDone = idx < stepIndex
                    return (
                      <li key={step.id}>
                        <button
                          type="button"
                          onClick={() => scrollToStep(idx)}
                          aria-current={isActive ? 'step' : undefined}
                          className="flex w-full items-start gap-4 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span
                            className={cn(
                              'relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full border transition-colors',
                              isActive || isDone
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-border bg-card text-muted-foreground',
                            )}
                          >
                            <Icon className="size-4" aria-hidden="true" />
                          </span>
                          <span className="pt-1">
                            <span
                              className={cn(
                                'block text-[15px] font-semibold',
                                isActive ? 'text-primary' : 'text-foreground',
                              )}
                            >
                              {step.label}
                            </span>
                            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                              {step.summary}
                            </span>
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ol>
              </div>

              <div className="col-span-8">
                <StageCard stepIndex={stepIndex} reduced={Boolean(prefersReducedMotion)} />
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-4xl px-5 md:px-8">
          <div className="mb-10 max-w-2xl">
            <h2 className="text-3xl font-semibold md:text-4xl">How it works</h2>
            <p className="mt-2 text-muted-foreground">
              One example request moving from draft note to delivered phases.
            </p>
          </div>

          <ol className="space-y-8">
            {STORY_STEPS.map((step, idx) => {
              const Icon = step.icon
              return (
                <li key={step.id} className="space-y-3">
                  <div className="flex items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="text-lg font-semibold text-foreground">{step.label}</h3>
                      <p className="mt-0.5 text-sm text-muted-foreground">{step.summary}</p>
                    </div>
                  </div>
                  <StageCard stepIndex={idx} reduced={true} />
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </section>
  )
}
