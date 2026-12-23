'use client'

import { motion, useReducedMotion } from 'framer-motion'
import { Check, type LucideIcon } from 'lucide-react'
import { EASE_OUT } from '@/components/motion/primitives'
import { cn } from '@/lib/utils'

export interface StepperItem {
  id: string
  title: string
  description?: string
  icon?: LucideIcon
}

interface StepperProps {
  steps: readonly StepperItem[]
  activeIndex: number
  orientation?: 'horizontal' | 'vertical'
  className?: string
  ariaLabel?: string
}

export function Stepper({
  steps,
  activeIndex,
  orientation = 'horizontal',
  className,
  ariaLabel = 'Progress steps',
}: StepperProps) {
  const prefersReducedMotion = useReducedMotion()
  const isVertical = orientation === 'vertical'

  return (
    <ol
      aria-label={ariaLabel}
      className={cn(
        isVertical
          ? 'flex flex-col gap-0'
          : 'grid grid-cols-1 gap-6 md:grid-cols-4 md:gap-4',
        className,
      )}
    >
      {steps.map((step, index) => {
        const Icon = step.icon
        const isDone = index < activeIndex
        const isCurrent = index === activeIndex
        const lineFilled = index < activeIndex
        const hasLine = index < steps.length - 1

        return (
          <li
            key={step.id}
            aria-current={isCurrent ? 'step' : undefined}
            className={cn(
              'relative flex',
              isVertical ? 'gap-4 pb-6 last:pb-0' : 'flex-col items-start md:items-center md:text-center',
            )}
          >
            {hasLine && isVertical && (
              <div
                aria-hidden="true"
                className="absolute left-5 top-11 bottom-1 w-0.5 overflow-hidden rounded-full bg-border"
              >
                <motion.div
                  initial={prefersReducedMotion ? { scaleY: lineFilled ? 1 : 0 } : { scaleY: 0 }}
                  whileInView={{ scaleY: lineFilled ? 1 : 0 }}
                  viewport={{ once: true, amount: 0.3 }}
                  transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.45, ease: EASE_OUT }}
                  style={{ transformOrigin: 'top center' }}
                  className="h-full w-full bg-primary"
                />
              </div>
            )}

            {hasLine && !isVertical && (
              <div
                aria-hidden="true"
                className="absolute left-[calc(50%+1.75rem)] right-[calc(-50%+1.75rem)] top-5 hidden h-0.5 overflow-hidden rounded-full bg-border md:block"
              >
                <motion.div
                  initial={prefersReducedMotion ? { scaleX: lineFilled ? 1 : 0 } : { scaleX: 0 }}
                  whileInView={{ scaleX: 1 }}
                  viewport={{ once: true, amount: 0.4 }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { duration: 0.5, delay: index * 0.08, ease: EASE_OUT }
                  }
                  style={{ transformOrigin: 'left center' }}
                  className={cn('h-full w-full', lineFilled ? 'bg-primary' : 'bg-brand/45')}
                />
              </div>
            )}

            <span
              className={cn(
                'relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full border text-sm font-semibold transition-colors',
                isDone && 'border-primary bg-primary text-primary-foreground',
                isCurrent && 'border-primary bg-secondary text-primary',
                !isDone && !isCurrent && 'border-border bg-card text-muted-foreground',
              )}
            >
              {isDone ? (
                <Check className="size-4" aria-hidden="true" />
              ) : Icon ? (
                <Icon className="size-4" aria-hidden="true" />
              ) : (
                <span className="tabular-nums">{index + 1}</span>
              )}
            </span>

            <div className={cn(isVertical ? 'min-w-0 pt-1' : 'mt-3 max-w-xs')}>
              <p className={cn('text-[15px] font-semibold', isCurrent || isDone ? 'text-foreground' : 'text-muted-foreground')}>
                {step.title}
              </p>
              {step.description && (
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  {step.description}
                </p>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
