'use client'

import { motion } from 'framer-motion'
import { ArrowLeft, CheckCircle2, Quote, ShieldCheck, Sparkles, TrendingUp } from 'lucide-react'
import { Logo } from '@/components/brand/logo'
import { AnimatedCounter, EASE_OUT, staggerContainer, staggerItem } from '@/components/motion/primitives'
import { Link } from '@/components/navigation/link'
import { cn } from '@/lib/utils'

interface AuthShellProps {
  mode: 'sign-in' | 'sign-up'
  title: string
  subtitle: string
  children: React.ReactNode
}

const HIGHLIGHTS = [
  'Exact client quotes linked to every confirmed requirement',
  'Ambiguous phrasing and missing decisions flagged before quoting',
  'Dedicated views for both clients and freelancers',
]

export function AuthShell({ mode, title, subtitle, children }: AuthShellProps) {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-hidden bg-gradient-to-br from-[#f6faf8] via-[#edf5f0] to-[#dff0e7] text-foreground">
      <div
        className="pointer-events-none fixed -top-32 right-[-6rem] size-[30rem] rounded-full bg-brand/14 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none fixed -bottom-32 left-[-6rem] size-[26rem] rounded-full bg-primary/10 blur-3xl"
        aria-hidden="true"
      />

      <motion.header
        initial={{ y: -12, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.35, ease: EASE_OUT }}
        className="glass-chrome sticky top-0 z-30 border-b border-white/75"
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 md:px-8">
          <Link href="/" aria-label="BriefReady home">
            <Logo />
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-white/60 hover:text-foreground"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back to home
            </Link>
            <Link
              href={mode === 'sign-in' ? '/sign-up' : '/sign-in'}
              className="hidden rounded-full border border-border bg-white/80 px-4 py-1.5 text-sm font-semibold text-foreground transition-colors hover:bg-white sm:inline-flex"
            >
              {mode === 'sign-in' ? 'Create account' : 'Sign in'}
            </Link>
          </div>
        </div>
      </motion.header>

      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 items-center px-5 py-10 md:px-8 md:py-14">
        <div className="grid w-full items-stretch gap-8 lg:grid-cols-[1.05fr_0.95fr]">
          <motion.section
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, ease: EASE_OUT }}
            className="glass-panel relative overflow-hidden rounded-3xl border shadow-xl shadow-primary/5"
          >
            <div className="h-1.5 bg-gradient-to-r from-[#0b5d45] via-[#16a673] to-[#8fd3b5]" />

            <div className="p-6 sm:p-8 md:p-10">
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="inline-grid grid-cols-2 rounded-xl border border-border/80 bg-muted/75 p-1"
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
                        'relative rounded-lg px-4 py-1.5 text-center text-sm font-semibold transition-colors',
                        active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="auth-mode-pill"
                          transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                          className="absolute inset-0 rounded-lg bg-white shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </Link>
                  )
                })}
              </div>

              <div className="mt-6">
                <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{title}</h1>
                <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>
              </div>

              <div className="mt-6">{children}</div>
            </div>
          </motion.section>

          <motion.aside
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.48, delay: 0.08, ease: EASE_OUT }}
            className="glass-panel relative hidden flex-col justify-between overflow-hidden rounded-3xl border p-8 shadow-xl shadow-primary/5 lg:flex"
          >
            <div
              className="pointer-events-none absolute -top-20 -right-20 size-64 rounded-full bg-brand/15 blur-2xl"
              aria-hidden="true"
            />
            <div className="relative">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-brand/30 bg-secondary px-3 py-1 text-xs font-semibold text-primary">
                <Sparkles className="size-3.5" aria-hidden="true" />
                Evidence-backed scoping
              </span>
              <h2 className="mt-5 text-2xl leading-snug font-bold tracking-tight text-balance">
                Turn messy client ideas into briefs you can actually build.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                BriefReady separates confirmed requirements from vague phrasing and missing decisions—linking every requirement back to the client&apos;s own words.
              </p>

              <div className="mt-7 grid gap-3.5">
                <motion.div
                  animate={{ y: [0, -4, 0] }}
                  transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
                  className="rounded-2xl border border-white/80 bg-white/85 p-4 shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                      <Quote className="size-3.5" aria-hidden="true" /> Source evidence
                    </span>
                    <span className="rounded-md bg-secondary px-2 py-0.5 text-[11px] font-semibold text-primary">
                      Confirmed
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-medium">&ldquo;pay online with a card and manage bookings&rdquo;</p>
                </motion.div>

                <div className="grid grid-cols-2 gap-3.5">
                  <div className="rounded-2xl border border-white/80 bg-white/85 p-4 shadow-sm">
                    <p className="text-2xl font-bold text-foreground">
                      +<AnimatedCounter value={64} suffix="%" />
                    </p>
                    <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                      <TrendingUp className="size-3.5 text-brand" aria-hidden="true" /> Scope clarity
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/80 bg-white/85 p-4 shadow-sm">
                    <p className="text-2xl font-bold text-foreground">
                      <AnimatedCounter value={0} />
                    </p>
                    <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                      <ShieldCheck className="size-3.5 text-brand" aria-hidden="true" /> Invented scope
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <motion.ul
              variants={staggerContainer}
              initial="hidden"
              animate="visible"
              className="relative mt-8 space-y-3 border-t border-border/70 pt-6 text-sm"
            >
              {HIGHLIGHTS.map((item) => (
                <motion.li key={item} variants={staggerItem} className="flex items-start gap-2.5 text-foreground/85">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                  <span>{item}</span>
                </motion.li>
              ))}
            </motion.ul>
          </motion.aside>
        </div>
      </main>
    </div>
  )
}
