'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Loader2, X } from 'lucide-react'
import { BriefReadyAiMark } from '@/components/ui/briefready-ai-mark'
import { EASE_OUT } from '@/components/motion/primitives'
import { cn } from '@/lib/utils'

export interface ExplanationContent {
  meaning: string
  example: string
  why_it_matters?: string
}

interface RequirementExplanationPopoverProps {
  term: string
  explanation: ExplanationContent | null
  loading: boolean
  error: string
  open: boolean
  onToggle: () => void
  onClose: () => void
  onRetry: () => void
}

export function RequirementExplanationPopover({
  term,
  explanation,
  loading,
  error,
  open,
  onToggle,
  onClose,
  onRetry,
}: RequirementExplanationPopoverProps) {
  const triggerRef = useRef<HTMLSpanElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const reducedMotion = useReducedMotion()
  const [openAbove, setOpenAbove] = useState(false)
  const [offsetX, setOffsetX] = useState(0)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return
      onClose()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return
    const triggerRect = triggerRef.current.getBoundingClientRect()
    const panelWidth = Math.min(400, window.innerWidth - 32)
    const panelHeight = panelRef.current?.offsetHeight || 260

    const spaceBelow = window.innerHeight - triggerRect.bottom - 16
    const spaceAbove = triggerRect.top - 16
    setOpenAbove(spaceBelow < panelHeight && spaceAbove > spaceBelow)

    const minLeft = 16
    const maxLeft = Math.max(minLeft, window.innerWidth - panelWidth - 16)
    const clampedLeft = Math.min(Math.max(triggerRect.left, minLeft), maxLeft)
    setOffsetX(clampedLeft - triggerRect.left)
  }, [open, explanation, loading, error])

  return (
    <span ref={triggerRef} className="relative inline-flex shrink-0 align-middle">
      <button
        type="button"
        aria-label={`Explain in plain language: ${term}`}
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        title="Explain in plain language"
        onClick={onToggle}
        className={cn(
          'inline-flex size-7 items-center justify-center rounded-lg text-[#075B46]/80 transition-colors hover:bg-secondary hover:text-[#075B46] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          open && 'bg-secondary text-[#075B46]',
        )}
      >
        <BriefReadyAiMark className="size-3.5" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-label="Plain-language explanation"
            initial={reducedMotion ? false : { opacity: 0, y: openAbove ? 4 : -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: openAbove ? 4 : -4, scale: 0.98 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            style={{ left: `${offsetX}px` }}
            className={cn(
              'br-popup-surface absolute z-[var(--z-popover)] max-h-[min(560px,calc(100vh-2rem))] w-[min(400px,calc(100vw-2rem))] overflow-y-auto p-4 text-left text-sm leading-relaxed break-words',
              openAbove ? 'bottom-full mb-2' : 'top-full mt-2',
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-[#075B46]">
                  <BriefReadyAiMark className="size-3.5" />
                </span>
                <h3 className="text-sm font-semibold text-foreground">A simpler explanation</h3>
              </div>
              <button
                type="button"
                aria-label="Close explanation"
                onClick={onClose}
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            {loading ? (
              <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground" role="status">
                <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
                Preparing a plain-language explanation…
              </p>
            ) : error ? (
              <div className="mt-3 text-xs text-destructive" role="alert">
                <p>{error}</p>
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-2 font-semibold text-primary underline underline-offset-2"
                >
                  Try again
                </button>
              </div>
            ) : explanation ? (
              <div className="mt-3 space-y-2.5 text-[13px] leading-relaxed text-foreground/90">
                <p>{explanation.meaning}</p>
                <p className="rounded-lg border border-emerald-200/70 bg-emerald-50/55 px-3 py-2 text-xs text-foreground">
                  <span className="font-semibold text-[#075B46]">Example: </span>
                  {explanation.example}
                </p>
                {explanation.why_it_matters && (
                  <p className="text-xs text-muted-foreground">{explanation.why_it_matters}</p>
                )}
              </div>
            ) : null}

            <p className="mt-3 border-t border-border/70 pt-2.5 text-[11px] text-muted-foreground">
              For understanding only. This explanation does not change your requirements or decisions.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  )
}

export default RequirementExplanationPopover
