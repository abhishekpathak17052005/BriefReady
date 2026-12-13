'use client'

import { AlertCircle, CheckCircle2, Loader2, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'

export type MutationStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'failed' | 'retrying'

export interface MutationFeedbackProps {
  status: MutationStatus
  message?: string
  onRetry?: () => void
  retryLabel?: string
  className?: string
  compact?: boolean
}

export function MutationFeedback({
  status,
  message,
  onRetry,
  retryLabel = 'Retry',
  className,
  compact = false,
}: MutationFeedbackProps) {
  if (status === 'idle') return null

  const isError = status === 'failed'
  const isBusy = status === 'pending' || status === 'saving' || status === 'retrying'
  const defaultLabel =
    status === 'saving'
      ? 'Saving changes…'
      : status === 'pending'
        ? 'Pending sync…'
        : status === 'retrying'
          ? 'Retrying…'
          : status === 'saved'
            ? 'Changes saved'
            : 'Unable to save.'

  const text = message || defaultLabel

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      className={cn(
        'inline-flex items-center gap-2 rounded-lg border text-xs font-medium',
        compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5',
        isError && 'border-destructive/30 bg-destructive/10 text-destructive',
        status === 'saved' && 'border-primary/25 bg-secondary/80 text-primary',
        isBusy && 'border-border bg-white/80 text-muted-foreground',
        className,
      )}
    >
      {isBusy && <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" aria-hidden="true" />}
      {status === 'saved' && <CheckCircle2 className="size-3.5 shrink-0 text-primary" aria-hidden="true" />}
      {isError && <AlertCircle className="size-3.5 shrink-0 text-destructive" aria-hidden="true" />}
      <span>{text}</span>
      {isError && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1 rounded-md border border-destructive/30 bg-white/85 px-2 py-0.5 text-[11px] font-semibold text-destructive transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RefreshCw className="size-3" aria-hidden="true" />
          {retryLabel}
        </button>
      )}
    </div>
  )
}
