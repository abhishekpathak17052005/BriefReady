'use client'

import type { HelpCategory } from '@/lib/help-center/types'
import { cn } from '@/lib/utils'
import { HELP_ICONS } from './icons'

interface HelpCategoryGridProps {
  categories: HelpCategory[]
  selectedCategoryId: string | 'all'
  onSelectCategory: (categoryId: string | 'all') => void
}

export function HelpCategoryGrid({
  categories,
  selectedCategoryId,
  onSelectCategory,
}: HelpCategoryGridProps) {
  return (
    <section aria-labelledby="help-categories-heading">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="help-categories-heading" className="text-sm font-semibold text-foreground">
            Browse by category
          </h2>
          <p className="text-xs text-muted-foreground">
            Select a topic to filter guides or clear to view all categories.
          </p>
        </div>
        {selectedCategoryId !== 'all' ? (
          <button
            type="button"
            onClick={() => onSelectCategory('all')}
            className="rounded-lg border border-border/80 bg-white/80 px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Show all categories
          </button>
        ) : null}
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {categories.map((category) => {
          const Icon = HELP_ICONS[category.icon]
          const isSelected = selectedCategoryId === category.id
          return (
            <button
              key={category.id}
              type="button"
              onClick={() => onSelectCategory(isSelected ? 'all' : category.id)}
              aria-pressed={isSelected}
              className={cn(
                'glass-panel flex flex-col justify-between rounded-xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                isSelected
                  ? 'border-brand bg-brand/[0.06] shadow-xs'
                  : 'hover:border-brand/40 hover:bg-white/95',
              )}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex size-8 items-center justify-center rounded-lg bg-brand/10 text-brand">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
                    {category.articles.length} guides
                  </span>
                </div>
                <h3 className="mt-3 text-sm font-semibold text-foreground">{category.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {category.description}
                </p>
              </div>
              <span className="mt-3 text-[11px] font-semibold text-brand">
                {isSelected ? 'Showing category' : 'View guides'}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

