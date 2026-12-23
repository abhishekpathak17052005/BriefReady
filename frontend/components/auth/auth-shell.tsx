'use client'

import { useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  CheckCircle2,
  CircleDashed,
  Quote,
  User,
} from 'lucide-react'
import { Logo } from '@/components/brand/logo'
import { buttonVariants } from '@/components/ui/button'
import { Link } from '@/components/navigation/link'
import { EASE_OUT } from '@/components/motion/primitives'
import { cn } from '@/lib/utils'

interface AuthShellProps {
  mode: 'sign-in' | 'sign-up'
  title: string
  subtitle: string
  children: React.ReactNode
}

type TriageKey = 'confirmed' | 'unclear' | 'missing'

interface TriageCardItem {
  key: TriageKey
  label: string
  quote: string
  note: string
  outcome: string
  pillClass: string
  outcomeClass: string
  activeCardClass: string
  icon: typeof CheckCircle2
}

const TRIAGE_ITEMS: TriageCardItem[] = [
  {
    key: 'confirmed',
    label: 'Confirmed',
    quote: '“pay online with a card and manage bookings”',
    note: 'Direct client requirement tied to their exact message.',
    outcome: 'Added to scope as Stripe checkout and a booking calendar.',
    pillClass: 'bg-success-soft text-success',
    outcomeClass: 'text-success',
    activeCardClass: 'border-primary/40 bg-success-soft/35 dark:bg-accent/50',
    icon: CheckCircle2,
  },
  {
    key: 'unclear',
    label: 'Unclear',
    quote: '“a clean, modern look that works well on phones”',
    note: 'Subjective phrasing flagged before anyone estimates hours.',
    outcome: 'Queued a clarification asking for two reference screens.',
    pillClass: 'bg-warning-soft text-warning-foreground',
    outcomeClass: 'text-warning-foreground',
    activeCardClass: 'border-warning/40 bg-warning-soft/35 dark:bg-warning-soft/30',
    icon: AlertTriangle,
  },
  {
    key: 'missing',
    label: 'Missing',
    quote: 'No refund or cancellation rules specified',
    note: 'Common gap that causes disputes after launch.',
    outcome: 'Needs a decision on cancellation window and fees.',
    pillClass: 'bg-destructive-soft text-destructive',
    outcomeClass: 'text-destructive',
    activeCardClass: 'border-destructive/40 bg-destructive-soft/35 dark:bg-destructive-soft/25',
    icon: CircleDashed,
  },
]

const ROLE_CARDS = [
  {
    id: 'client',
    title: 'Client workspace',
    detail: 'Scope ideas, check feasibility, and approve milestones.',
    accentClass: 'bg-primary',
    iconWrapClass: 'bg-success-soft text-success',
    icon: User,
  },
  {
    id: 'freelancer',
    title: 'Freelancer workspace',
    detail: 'Review requests, negotiate terms, and track delivery.',
    accentClass: 'bg-info',
    iconWrapClass: 'bg-info-soft text-info',
    icon: Briefcase,
  },
] as const

export function AuthShell({ mode, title, subtitle, children }: AuthShellProps) {
  const prefersReducedMotion = useReducedMotion()
  const [activeTriage, setActiveTriage] = useState<TriageKey>('confirmed')

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-hidden bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6 md:px-8">
          <Link href="/" aria-label="BriefReady home">
            <Logo />
          </Link>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/"
              className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'min-h-10 text-muted-foreground hover:text-foreground')}
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              <span className="hidden min-[400px]:inline">Back to home</span>
            </Link>
            <Link
              href={mode === 'sign-in' ? '/sign-up' : '/sign-in'}
              className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'hidden min-h-10 rounded-full sm:inline-flex')}
            >
              {mode === 'sign-in' ? 'Create account' : 'Sign in'}
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-lg flex-1 items-center px-4 py-6 sm:px-6 sm:py-10 lg:max-w-6xl lg:px-8 lg:py-12">
        <div className="grid w-full min-w-0 items-stretch gap-6 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)] lg:gap-8">
          <motion.section
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.35, ease: EASE_OUT }}
            className="relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
          >
            <div className="h-1.5 bg-primary" />

            <div className="flex flex-1 flex-col p-5 sm:p-8">
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="inline-grid w-fit grid-cols-2 rounded-xl border border-border bg-muted p-1"
              >
                {[
                  { id: 'sign-in', label: 'Sign in', href: '/sign-in' },
                  { id: 'sign-up', label: 'Sign up', href: '/sign-up' },
                ].map((tab) => {
                  const active = mode === tab.id
                  return (
                    <Link
                      key={tab.id}
                      href={tab.href}
                      role="tab"
                      aria-selected={active}
                      className={cn(
                        'relative min-h-9 rounded-lg px-4 py-1.5 text-center text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="auth-mode-pill"
                          transition={
                            prefersReducedMotion
                              ? { duration: 0 }
                              : { type: 'spring', stiffness: 400, damping: 34 }
                          }
                          className="absolute inset-0 rounded-lg bg-card shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </Link>
                  )
                })}
              </div>

              <div className="mt-6">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground md:text-[28px]">
                  {title}
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {subtitle}
                </p>
              </div>

              <div className="mt-6 flex-1">{children}</div>
            </div>
          </motion.section>

          <motion.aside
            initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.4, delay: 0.06, ease: EASE_OUT }}
            aria-label="How BriefReady structures project briefs"
            className="hidden flex-col justify-between overflow-hidden rounded-2xl border border-border bg-card shadow-sm lg:flex"
          >
            <div className="h-1.5 bg-foreground" />

            <div className="flex flex-1 flex-col justify-between p-8">
              <div>
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground">
                    <CheckCircle2 className="size-3.5 text-primary" aria-hidden="true" />
                    Evidence-backed scoping
                  </span>
                  <span className="text-xs text-muted-foreground">Click a card to inspect</span>
                </div>

                <h2 className="mt-5 max-w-md text-2xl leading-snug font-semibold text-balance text-foreground xl:text-[28px]">
                  Turn messy client ideas into briefs you can build.
                </h2>
                <p className="mt-2.5 max-w-lg text-sm leading-relaxed text-muted-foreground">
                  Every requirement links back to the client&apos;s words. Confirmed scope stays separate from vague wording and missing decisions.
                </p>

                <div className="mt-7 space-y-2.5">
                  {TRIAGE_ITEMS.map((item) => {
                    const Icon = item.icon
                    const isActive = activeTriage === item.key
                    return (
                      <motion.button
                        key={item.key}
                        type="button"
                        layout
                        onClick={() => setActiveTriage(item.key)}
                        aria-expanded={isActive}
                        transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.22, ease: EASE_OUT }}
                        className={cn(
                          'w-full rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          isActive
                            ? item.activeCardClass
                            : 'border-border bg-muted/40 hover:border-foreground/20 hover:bg-muted/70',
                        )}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                            <Quote className="size-3.5 shrink-0" aria-hidden="true" />
                            Source evidence
                          </span>
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                              item.pillClass,
                            )}
                          >
                            <Icon className="size-3" aria-hidden="true" />
                            {item.label}
                          </span>
                        </div>

                        <p className="mt-2 text-sm font-medium text-foreground">
                          {item.quote}
                        </p>

                        <AnimatePresence initial={false}>
                          {isActive && (
                            <motion.div
                              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                              transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.2, ease: EASE_OUT }}
                              className="overflow-hidden"
                            >
                              <div className="mt-3 border-t border-border pt-2.5">
                                <p className="text-xs text-muted-foreground">{item.note}</p>
                                <p className={cn('mt-1 text-xs font-semibold', item.outcomeClass)}>
                                  {item.outcome}
                                </p>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.button>
                    )
                  })}
                </div>
              </div>

              <div className="mt-7 grid grid-cols-2 gap-3 border-t border-border pt-6">
                {ROLE_CARDS.map((roleCard) => {
                  const Icon = roleCard.icon
                  return (
                    <div
                      key={roleCard.id}
                      className="relative overflow-hidden rounded-xl border border-border bg-muted/35 p-3.5"
                    >
                      <span className={cn('absolute inset-x-0 top-0 h-0.5', roleCard.accentClass)} aria-hidden="true" />
                      <div className="flex items-center gap-2">
                        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg', roleCard.iconWrapClass)}>
                          <Icon className="size-3.5" aria-hidden="true" />
                        </span>
                        <p className="text-xs font-semibold text-foreground">{roleCard.title}</p>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                        {roleCard.detail}
                      </p>
                    </div>
                  )
                })}
              </div>
            </div>
          </motion.aside>
        </div>
      </main>
    </div>
  )
}
