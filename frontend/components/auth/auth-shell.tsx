'use client'

import { motion } from 'framer-motion'
import { ArrowLeft, CheckCircle2, Quote } from 'lucide-react'
import { Logo } from '@/components/brand/logo'
import { buttonVariants } from '@/components/ui/button'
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
    <div className="relative flex min-h-dvh flex-col overflow-x-hidden bg-background text-foreground">
      <header className="glass-chrome sticky top-0 z-30 border-b border-border/80">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-5 md:px-8">
          <Link href="/" aria-label="BriefReady home">
            <Logo />
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'text-muted-foreground')}
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back to home
            </Link>
            <Link
              href={mode === 'sign-in' ? '/sign-up' : '/sign-in'}
              className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'hidden rounded-full sm:inline-flex')}
            >
              {mode === 'sign-in' ? 'Create account' : 'Sign in'}
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-lg flex-1 items-center px-3 py-5 sm:px-5 sm:py-10 lg:max-w-6xl lg:px-8 lg:py-14">
        <div className="grid w-full min-w-0 items-stretch gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
          <section className="relative overflow-hidden rounded-3xl border border-border bg-card shadow-sm">
            <div className="h-1 bg-primary" />

            <div className="p-4 sm:p-8 md:p-10">
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="inline-grid grid-cols-2 rounded-xl border border-border bg-muted p-1"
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
                        'relative rounded-lg px-4 py-1.5 text-center text-[15px] font-semibold transition-colors',
                        active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="auth-mode-pill"
                          transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                          className="absolute inset-0 rounded-lg bg-card shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </Link>
                  )
                })}
              </div>

              <div className="mt-6">
                <h1 className="text-2xl font-semibold md:text-3xl">{title}</h1>
                <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>
              </div>

              <div className="mt-6">{children}</div>
            </div>
          </section>

          <aside className="hidden flex-col justify-between rounded-3xl border border-border bg-card p-8 shadow-sm lg:flex">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-brand/30 bg-secondary px-3 py-1 text-xs font-semibold text-primary">
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                Evidence-backed scoping
              </span>
              <h2 className="mt-5 text-2xl leading-snug font-semibold text-balance">
                Turn messy client ideas into briefs you can actually build.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                BriefReady separates confirmed requirements from vague phrasing and missing decisions—linking every requirement back to the client&apos;s own words.
              </p>

              <div className="mt-7 rounded-2xl border border-border bg-background p-4">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                    <Quote className="size-3.5" aria-hidden="true" /> Source evidence
                  </span>
                  <span className="rounded-md bg-secondary px-2 py-0.5 text-xs font-semibold text-primary">
                    Confirmed
                  </span>
                </div>
                <p className="mt-2 text-sm font-medium">&ldquo;pay online with a card and manage bookings&rdquo;</p>
              </div>
            </div>

            <ul className="mt-8 space-y-3 border-t border-border pt-6 text-sm">
              {HIGHLIGHTS.map((item) => (
                <li key={item} className="flex items-start gap-2.5 text-foreground/85">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      </main>
    </div>
  )
}
