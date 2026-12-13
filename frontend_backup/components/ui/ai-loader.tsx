'use client'

import { motion, useReducedMotion } from 'framer-motion'
import { EASE_OUT } from '@/components/motion/primitives'
import { BriefReadyAiMark } from './briefready-ai-mark'

interface AiAnalysisLoaderProps {
  heading?: string
  description?: string
}

/**
 * Calm, indeterminate analysis loader for project review.
 * Avoids artificial progress percentages or fake step completion timers.
 */
export function AiAnalysisLoader({
  heading = 'Reviewing your project',
  description = 'Understanding your requirements and preparing relevant clarification questions.',
}: AiAnalysisLoaderProps) {
  const reducedMotion = useReducedMotion()

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reducedMotion ? undefined : { opacity: 0 }}
      transition={{ duration: 0.22, ease: EASE_OUT }}
      className="flex flex-col items-center justify-center gap-4 px-6 py-10 text-center"
      role="status"
      aria-live="polite"
    >
      <div className="relative flex size-14 items-center justify-center rounded-2xl border border-emerald-200/80 bg-emerald-50/70 shadow-xs">
        {!reducedMotion && (
          <motion.span
            aria-hidden="true"
            animate={{ rotate: 360 }}
            transition={{ duration: 4.5, repeat: Infinity, ease: 'linear' }}
            className="absolute inset-1.5 rounded-xl border border-dashed border-[#10A779]/45"
          />
        )}
        <span className="relative flex size-9 items-center justify-center rounded-xl bg-[#075B46] text-white shadow-xs">
          <BriefReadyAiMark className="size-4.5 text-white" />
        </span>
      </div>

      <div className="max-w-md space-y-1.5">
        <h2 className="text-base font-semibold tracking-tight text-foreground">
          {heading}
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
      </div>
    </motion.div>
  )
}

export default AiAnalysisLoader
