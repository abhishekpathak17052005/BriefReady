'use client'

import { motion, useReducedMotion } from 'framer-motion'
import { Calendar, CheckCircle2, Clock, Flag } from 'lucide-react'
import { EASE_OUT } from '@/components/motion/primitives'
import { cn } from '@/lib/utils'

export interface TimelineEntry {
  id: string
  title: string
  subtitle?: string
  dueLabel?: string
  progress?: number
  status: 'completed' | 'active' | 'pending'
}

interface TimelineProps {
  items: readonly TimelineEntry[]
  className?: string
  ariaLabel?: string
}

export function Timeline({ items, className, ariaLabel = 'Project timeline' }: TimelineProps) {
  const prefersReducedMotion = useReducedMotion()

  return (
    <ol aria-label={ariaLabel} className={cn('flex flex-col', className)}>
      {items.map((item, index) => {
        const hasNext = index < items.length - 1
        const pct = Math.max(0, Math.min(100, item.progress ?? (item.status === 'completed' ? 100 : 0)))

        return (
          <li key={item.id} className="relative flex gap-4 pb-6 last:pb-0">
            {hasNext && (
              <span
                aria-hidden="true"
                className="absolute left-[15px] top-9 bottom-1 w-0.5 bg-border"
              />
            )}

            <span
              className={cn(
                'relative z-10 mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border',
                item.status === 'completed' && 'border-primary bg-primary text-primary-foreground',
                item.status === 'active' && 'border-primary bg-secondary text-primary',
                item.status === 'pending' && 'border-border bg-card text-muted-foreground',
              )}
            >
              {item.status === 'completed' ? (
                <motion.span
                  initial={prefersReducedMotion ? { scale: 1 } : { scale: 0.5, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.25, ease: EASE_OUT }}
                >
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                </motion.span>
              ) : item.status === 'active' ? (
                <Flag className="size-3.5" aria-hidden="true" />
              ) : (
                <Clock className="size-3.5" aria-hidden="true" />
              )}
            </span>

            <div className="min-w-0 flex-1 rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[15px] font-semibold text-foreground">{item.title}</p>
                {item.dueLabel && (
                  <span className="tabular-nums inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                    <Calendar className="size-3.5" aria-hidden="true" />
                    {item.dueLabel}
                  </span>
                )}
              </div>

              {item.subtitle && (
                <p className="mt-1 text-sm text-muted-foreground">{item.subtitle}</p>
              )}

              {typeof item.progress === 'number' && (
                <div className="mt-3 flex items-center gap-3">
                  <div
                    role="progressbar"
                    aria-label={`${item.title} progress`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(pct)}
                    className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                  >
                    <motion.div
                      initial={prefersReducedMotion ? { scaleX: pct / 100 } : { scaleX: 0 }}
                      animate={{ scaleX: pct / 100 }}
                      transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.45, ease: EASE_OUT }}
                      style={{ transformOrigin: 'left center' }}
                      className="h-full w-full rounded-full bg-primary"
                    />
                  </div>
                  <span className="tabular-nums text-xs font-semibold text-foreground">
                    {Math.round(pct)}%
                  </span>
                </div>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
