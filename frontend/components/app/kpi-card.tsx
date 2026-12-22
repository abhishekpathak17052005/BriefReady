'use client'

import type { LucideIcon } from 'lucide-react'
import { AnimatedCounter } from '@/components/motion/primitives'
import { cn } from '@/lib/utils'

export type KpiTone = 'brand' | 'warning'

export interface KpiCardProps {
  label: string
  value: string | number
  numericValue?: number
  valueSuffix?: string
  description: string
  footnote: string
  tone?: KpiTone
  icon: LucideIcon
}

export function KpiCard({
  label,
  value,
  numericValue,
  valueSuffix,
  description,
  footnote,
  tone = 'brand',
  icon: Icon,
}: KpiCardProps) {
  return (
    <article
      className={cn(
        'relative flex min-h-[142px] flex-col overflow-hidden rounded-2xl border border-border border-t-[3px] bg-card p-5',
        tone === 'brand' ? 'border-t-brand' : 'border-t-warning',
      )}
    >
      <div className="flex items-start justify-between gap-2.5">
        <h2 className="text-xs font-semibold">{label}</h2>
        <span
          className={cn(
            'flex size-8 items-center justify-center rounded-lg',
            tone === 'brand' ? 'bg-secondary text-brand' : 'bg-warning-soft text-warning',
          )}
        >
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-2 text-[26px] leading-none font-bold tabular-nums">
        {typeof numericValue === 'number' ? (
          <AnimatedCounter value={numericValue} duration={0.7} />
        ) : (
          value
        )}
        {valueSuffix && (
          <span className="ml-1 text-sm font-semibold text-muted-foreground tabular-nums">
            {valueSuffix}
          </span>
        )}
      </p>
      <p className="mt-2 text-xs text-muted-foreground">{description}</p>
      <p className="mt-auto pt-3 text-[11px] text-muted-foreground">{footnote}</p>
    </article>
  )
}
