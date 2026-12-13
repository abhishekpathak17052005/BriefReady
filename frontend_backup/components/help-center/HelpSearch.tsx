'use client'

import { Search, X } from 'lucide-react'

interface HelpSearchProps {
  value: string
  onChange: (value: string) => void
  placeholder: string
  resultCount: number
  totalCount: number
}

export function HelpSearch({
  value,
  onChange,
  placeholder,
  resultCount,
  totalCount,
}: HelpSearchProps) {
  const hasQuery = value.trim().length > 0

  return (
    <div className="mt-5">
      <label htmlFor="dashboard-help-search" className="sr-only">
        {placeholder}
      </label>
      <div className="relative flex items-center">
        <Search
          className="pointer-events-none absolute left-3.5 size-4 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          id="dashboard-help-search"
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="h-11 w-full rounded-xl border border-border/80 bg-white/90 pl-10 pr-24 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        />
        {hasQuery ? (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Clear search"
            className="absolute right-2.5 inline-flex items-center gap-1 rounded-lg border border-border/70 bg-secondary/70 px-2.5 py-1 text-xs font-medium text-foreground transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <X className="size-3.5" aria-hidden="true" />
            Clear
          </button>
        ) : null}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span role="status" aria-live="polite" className="tabular-nums">
          {hasQuery
            ? `${resultCount} ${resultCount === 1 ? 'result' : 'results'} found`
            : `${totalCount} guides available`}
        </span>
        <span>Searches titles, descriptions, keywords, steps, and FAQs</span>
      </div>
    </div>
  )
}

