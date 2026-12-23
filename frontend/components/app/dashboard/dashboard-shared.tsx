'use client'

import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  AlertCircle,
  CheckCircle2,
  FileSignature,
  HelpCircle,
  MessageSquare,
  RefreshCw,
  Scale,
  type LucideIcon,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { Button, buttonVariants } from '@/components/ui/button'
import { EASE_OUT } from '@/components/motion/primitives'
import { cn } from '@/lib/utils'
import type { NeedsYouItem, NeedsYouKind } from './priority'

export function useCountFromPrevious(target: number): number {
  const prefersReducedMotion = useReducedMotion()
  const [display, setDisplay] = useState(target)
  const prevRef = useRef(target)

  useEffect(() => {
    const start = prevRef.current
    prevRef.current = target
    if (prefersReducedMotion || start === target) {
      setDisplay(target)
      return
    }
    const durationMs = 360
    const startTime = performance.now()
    let rafId = 0

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs)
      const eased = 1 - Math.pow(1 - progress, 3)
      setDisplay(Math.round(start + (target - start) * eased))
      if (progress < 1) {
        rafId = requestAnimationFrame(tick)
      }
    }

    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [prefersReducedMotion, target])

  return display
}

export function GlanceValue({ value }: { value: number | string }) {
  if (typeof value === 'number') {
    return <AnimatedInt value={value} />
  }
  return <span className="tabular-nums">{value}</span>
}

function AnimatedInt({ value }: { value: number }) {
  const displayed = useCountFromPrevious(value)
  return <span className="tabular-nums">{displayed}</span>
}

export function ScaleProgressBar({
  value,
  label,
  className,
}: {
  value: number
  label: string
  className?: string
}) {
  const prefersReducedMotion = useReducedMotion()
  const ratio = Math.max(0, Math.min(1, value / 100))

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', className)}
    >
      <motion.div
        initial={prefersReducedMotion ? { scaleX: ratio } : { scaleX: 0 }}
        animate={{ scaleX: ratio }}
        transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.45, ease: EASE_OUT }}
        style={{ transformOrigin: 'left center' }}
        className="h-full w-full rounded-full bg-primary"
      />
    </div>
  )
}

function NeedsYouIcon({ kind }: { kind: NeedsYouKind }) {
  switch (kind) {
    case 'overdue':
      return <AlertCircle className="size-4 text-destructive" aria-hidden="true" />
    case 'signature':
    case 'decision':
      return <FileSignature className="size-4 text-primary" aria-hidden="true" />
    case 'counter_offer':
      return <Scale className="size-4 text-warning" aria-hidden="true" />
    case 'questions':
      return <HelpCircle className="size-4 text-warning" aria-hidden="true" />
    case 'messages':
      return <MessageSquare className="size-4 text-primary" aria-hidden="true" />
  }
}

export function SectionError({
  message,
  onRetry,
}: {
  message: string
  onRetry: () => void
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
    >
      <p className="min-w-0 flex-1">{message}</p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onRetry}
        className="border-destructive/30 text-destructive hover:bg-destructive/10"
      >
        <RefreshCw className="size-3.5" aria-hidden="true" />
        Try again
      </Button>
    </div>
  )
}

export function RowsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="divide-y divide-border" aria-hidden="true">
      {Array.from({ length: count }, (_, idx) => (
        <div key={idx} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-4 w-48 max-w-full animate-pulse rounded bg-muted" />
            <div className="h-3.5 w-64 max-w-full animate-pulse rounded bg-muted/70" />
          </div>
          <div className="h-10 w-full animate-pulse rounded-lg bg-muted sm:w-24" />
        </div>
      ))}
    </div>
  )
}

export function NeedsYouBlock({
  items,
  loading,
  error,
  onRetry,
  emptyActionLabel,
  emptyActionHref,
  seeAllHref,
}: {
  items: NeedsYouItem[]
  loading: boolean
  error?: string
  onRetry: () => void
  emptyActionLabel: string
  emptyActionHref: string
  seeAllHref?: string
}) {
  const prefersReducedMotion = useReducedMotion()
  const visible = items.slice(0, 5)
  const hasMore = items.length > 5

  return (
    <section
      aria-labelledby="needs-you-heading"
      className="rounded-2xl border border-primary/25 bg-card p-5 sm:p-6"
    >
      <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2.5">
          <h2 id="needs-you-heading" className="text-lg font-semibold text-foreground">
            Needs you
          </h2>
          {!loading && items.length > 0 && (
            <span className="tabular-nums rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-primary">
              <GlanceValue value={items.length} />
            </span>
          )}
        </div>
        {hasMore && seeAllHref && (
          <Link
            href={seeAllHref}
            className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            See all
          </Link>
        )}
      </div>

      {error && (
        <div className="mt-4">
          <SectionError message={error} onRetry={onRetry} />
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="mt-2">
          <RowsSkeleton count={3} />
        </div>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-start gap-3 py-8 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
            <div>
              <p className="font-semibold text-foreground">You&apos;re all caught up</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Nothing is waiting for your reply or decision right now.
              </p>
            </div>
          </div>
          <Link
            href={emptyActionHref}
            className={cn(buttonVariants({ variant: 'outline' }), 'w-full sm:w-auto')}
          >
            {emptyActionLabel}
          </Link>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          <AnimatePresence initial={false}>
            {visible.map((item) => (
              <motion.li
                key={item.id}
                layout={!prefersReducedMotion}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? undefined : { opacity: 0, height: 0, overflow: 'hidden' }}
                transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.24, ease: EASE_OUT }}
                className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5 text-foreground">
                      <NeedsYouIcon kind={item.kind} />
                      {item.statusLabel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{item.context}</span>
                    {item.meta && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{item.meta}</span>
                      </>
                    )}
                  </div>
                  <p className="mt-1 truncate text-[15px] font-semibold text-foreground">
                    {item.title}
                  </p>
                </div>

                <Link
                  href={item.href}
                  className={cn(
                    buttonVariants({ variant: 'outline', size: 'sm' }),
                    'min-h-11 w-full shrink-0 sm:min-h-9 sm:w-auto',
                  )}
                >
                  {item.actionLabel}
                </Link>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </section>
  )
}

export interface GlanceRow {
  label: string
  value: number | string
  note?: string
  href: string
  icon?: LucideIcon
}

export function AtAGlanceBlock({
  items,
  loading,
}: {
  items: GlanceRow[]
  loading: boolean
}) {
  return (
    <aside
      aria-labelledby="at-a-glance-heading"
      className="flex flex-col justify-between rounded-2xl border border-border bg-card p-5 sm:p-6"
    >
      <div>
        <h2
          id="at-a-glance-heading"
          className="border-b border-border pb-3 text-lg font-semibold text-foreground"
        >
          At a glance
        </h2>

        {loading && items.every((item) => item.value === '—') ? (
          <div className="divide-y divide-border" aria-hidden="true">
            {items.map((item) => (
              <div key={item.label} className="flex items-center justify-between py-4">
                <div className="h-4 w-28 animate-pulse rounded bg-muted" />
                <div className="h-6 w-10 animate-pulse rounded bg-muted" />
              </div>
            ))}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {items.map((item) => {
              const Icon = item.icon
              return (
                <li key={item.label}>
                  <Link
                    href={item.href}
                    className="flex min-h-11 items-center justify-between gap-3 py-3.5 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      {Icon && (
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
                          <Icon className="size-4" aria-hidden="true" />
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block text-[15px] font-medium text-foreground">
                          {item.label}
                        </span>
                        {item.note && (
                          <span className="block text-xs text-muted-foreground">{item.note}</span>
                        )}
                      </span>
                    </span>
                    <span className="shrink-0 text-2xl font-semibold text-foreground">
                      <GlanceValue value={item.value} />
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </aside>
  )
}
