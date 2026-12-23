'use client'

import { AnimatePresence, motion } from 'framer-motion'
import { Check, AlertCircle, HelpCircle } from 'lucide-react'
import { EASE_OUT } from '@/components/motion/primitives'
import type { RequirementStatus, ScopeRow, SpeakerRole } from './scope-story'

interface ScopeCardProps {
  rows: readonly ScopeRow[]
  highlightRowId: string
  speaker: SpeakerRole
  stepIndex: number
  allConfirmed: boolean
}

function StatusBadge({ status }: { status: RequirementStatus }) {
  if (status === 'confirmed') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-semibold text-success">
        <Check className="size-3.5 text-success" strokeWidth={2.4} />
        Confirmed
      </span>
    )
  }

  if (status === 'unclear') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-semibold text-warning">
        <HelpCircle className="size-3.5" strokeWidth={2.2} />
        Unclear
      </span>
    )
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-destructive-soft px-2.5 py-0.5 text-xs font-semibold text-destructive">
      <AlertCircle className="size-3.5" strokeWidth={2.2} />
      Missing
    </span>
  )
}

export function ScopeCard({
  rows,
  highlightRowId,
  speaker,
  stepIndex,
  allConfirmed,
}: ScopeCardProps) {
  const activeIndex = Math.max(
    0,
    rows.findIndex((row) => row.id === highlightRowId)
  )
  const connectorY = 74 + activeIndex * 84
  const isFromLeft = speaker === 'client'

  return (
    <div className="relative w-full">
      {/* Hand-drawn SVG connector from the active speaker toward the changed row (desktop) */}
      <svg
        key={`connector-${stepIndex}`}
        aria-hidden="true"
        viewBox="0 0 120 300"
        className={`pointer-events-none absolute top-4 hidden h-[280px] w-14 overflow-visible lg:block ${
          isFromLeft ? '-left-12' : '-right-12 -scale-x-100'
        }`}
      >
        <motion.path
          d={`M 0 ${Math.max(36, connectorY - 26)} C 32 ${connectorY - 28}, 52 ${connectorY - 4}, 96 ${connectorY}`}
          fill="none"
          stroke="var(--brand)"
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeDasharray="4 4"
          initial={{ pathLength: 0, opacity: 0.25 }}
          animate={{ pathLength: 1, opacity: 0.8 }}
          transition={{ duration: 0.42, ease: EASE_OUT }}
        />
        <motion.circle
          cx="98"
          cy={connectorY}
          r="3.5"
          fill="var(--brand)"
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.26, duration: 0.2, ease: EASE_OUT }}
        />
      </svg>

      <div className="glass-panel relative overflow-hidden rounded-2xl border p-4 shadow-sm sm:p-5">
        {/* Card header */}
        <div className="flex items-center justify-between gap-3 border-b border-border/80 pb-3">
          <div>
            <p className="text-sm font-semibold text-foreground">
              Example brief: online store
            </p>
            <p className="text-xs text-muted-foreground">
              Requirements update as details are confirmed
            </p>
          </div>

          <AnimatePresence mode="wait">
            {allConfirmed ? (
              <motion.span
                key="ready"
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.92 }}
                transition={{ duration: 0.25, ease: EASE_OUT }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground"
              >
                <Check className="size-3.5" strokeWidth={2.5} />
                Ready to brief
              </motion.span>
            ) : (
              <motion.span
                key="scoping"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground"
              >
                Step {stepIndex + 1} of 6
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        {/* Fixed-height rows container so the card never jumps */}
        <div className="mt-3 flex min-h-[252px] flex-col justify-between gap-2.5">
          {rows.map((row) => {
            const isHighlighted = row.id === highlightRowId
            return (
              <motion.div
                key={row.id}
                layout
                transition={{ duration: 0.28, ease: EASE_OUT }}
                className={`relative rounded-xl border px-3.5 py-3 transition-colors ${
                  isHighlighted
                    ? 'border-brand/40 bg-card shadow-xs'
                    : 'border-border/70 bg-card/75'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{row.label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{row.detail}</p>
                  </div>

                  <AnimatePresence mode="wait">
                    <motion.div
                      key={`${row.id}-${row.status}`}
                      initial={{ opacity: 0, y: 3 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -3 }}
                      transition={{ duration: 0.2, ease: EASE_OUT }}
                      className="shrink-0"
                    >
                      <StatusBadge status={row.status} />
                    </motion.div>
                  </AnimatePresence>
                </div>

                {/* Highlighter sweep across extracted quote */}
                {row.quote && (
                  <div className="relative mt-2 inline-block overflow-hidden rounded px-1.5 py-0.5 text-xs font-medium text-primary">
                    <motion.span
                      key={`sweep-${row.id}-${stepIndex}`}
                      aria-hidden="true"
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.45, ease: EASE_OUT }}
                      style={{ transformOrigin: 'left center' }}
                      className="absolute inset-0 bg-secondary"
                    />
                    <span className="relative">“{row.quote}”</span>
                  </div>
                )}
              </motion.div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
