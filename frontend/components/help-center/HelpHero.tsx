'use client'

import { HelpSearch } from './HelpSearch'

interface HelpHeroProps {
  eyebrow: string
  heading: string
  description: string
  searchPlaceholder: string
  query: string
  onQueryChange: (value: string) => void
  resultCount: number
  totalCount: number
}

export function HelpHero({
  eyebrow,
  heading,
  description,
  searchPlaceholder,
  query,
  onQueryChange,
  resultCount,
  totalCount,
}: HelpHeroProps) {
  return (
    <section className="glass-panel rounded-2xl border p-6 md:p-7">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand">
        {eyebrow}
      </p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground md:text-3xl text-balance">
        {heading}
      </h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground text-pretty">
        {description}
      </p>
      <HelpSearch
        value={query}
        onChange={onQueryChange}
        placeholder={searchPlaceholder}
        resultCount={resultCount}
        totalCount={totalCount}
      />
    </section>
  )
}

