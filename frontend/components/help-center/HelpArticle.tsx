'use client'

import { AlertTriangle, ArrowLeft, ArrowRight, ChevronRight } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import type { HelpArticle as HelpArticleType, HelpCategory } from '@/lib/help-center/types'

interface HelpArticleSectionProps {
  articles: HelpArticleType[]
  allArticlesMap: Map<string, HelpArticleType>
  categoryMap: Map<string, HelpCategory>
  selectedArticle: HelpArticleType | null
  selectedCategoryId: string | 'all'
  query: string
  onSelectArticle: (articleId: string | null) => void
  onSelectCategory: (categoryId: string | 'all') => void
  onClearSearch: () => void
  suggestedQueries: string[]
  onSelectSuggestedQuery: (value: string) => void
}

export function HelpArticleSection({
  articles,
  allArticlesMap,
  categoryMap,
  selectedArticle,
  selectedCategoryId,
  query,
  onSelectArticle,
  onSelectCategory,
  onClearSearch,
  suggestedQueries,
  onSelectSuggestedQuery,
}: HelpArticleSectionProps) {
  const activeCategory =
    selectedCategoryId !== 'all' ? categoryMap.get(selectedCategoryId) ?? null : null

  return (
    <section aria-labelledby="help-articles-heading" className="glass-panel rounded-2xl border p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-4">
        <div>
          <h2 id="help-articles-heading" className="text-base font-semibold text-foreground">
            {selectedArticle
              ? selectedArticle.title
              : activeCategory
                ? activeCategory.title
                : 'Knowledge base guides'}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {selectedArticle
              ? categoryMap.get(selectedArticle.category)?.title ?? 'Guide'
              : `${articles.length} ${articles.length === 1 ? 'guide' : 'guides'} matching your view`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedArticle ? (
            <button
              type="button"
              onClick={() => onSelectArticle(null)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-card/80 px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Back to {activeCategory ? activeCategory.title : 'all guides'}
            </button>
          ) : null}
          {selectedCategoryId !== 'all' && !selectedArticle ? (
            <button
              type="button"
              onClick={() => onSelectCategory('all')}
              className="rounded-lg border border-border/80 bg-card/80 px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              All categories
            </button>
          ) : null}
        </div>
      </div>

      {selectedArticle ? (
        <article className="mt-5 space-y-5">
          <p className="text-sm leading-relaxed text-muted-foreground">
            {selectedArticle.description}
          </p>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Step-by-step instructions
            </h3>
            <ol className="mt-3 space-y-2.5">
              {selectedArticle.steps.map((step, index) => (
                <li key={step} className="flex gap-3 text-sm leading-relaxed text-foreground">
                  <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[11px] font-semibold tabular-nums text-brand">
                    {index + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>

          {selectedArticle.example ? (
            <div className="rounded-xl border border-brand/25 bg-brand/[0.04] p-4">
              <p className="text-xs font-semibold text-foreground">
                {selectedArticle.example.title}
              </p>
              <dl className="mt-2.5 divide-y divide-border/50 text-xs">
                {selectedArticle.example.items.map((item) => (
                  <div key={item.label} className="flex items-center justify-between gap-4 py-2">
                    <dt className="text-muted-foreground">{item.label}</dt>
                    <dd className="font-semibold tabular-nums text-foreground">{item.value}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2.5 text-[11px] leading-relaxed text-muted-foreground">
                {selectedArticle.example.disclaimer}
              </p>
            </div>
          ) : null}

          {selectedArticle.warnings?.length ? (
            <div className="rounded-xl border border-warning/60 bg-warning-soft/70 p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-warning-foreground">
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                Important notes &amp; prerequisites
              </p>
              <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-warning-foreground/90">
                {selectedArticle.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {selectedArticle.actionRoute && selectedArticle.actionLabel ? (
            <div>
              <Link
                href={selectedArticle.actionRoute}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-foreground transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                {selectedArticle.actionLabel}
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          ) : null}

          {selectedArticle.relatedArticles.length ? (
            <div className="border-t border-border/60 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Related guides
              </h3>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {selectedArticle.relatedArticles.map((relatedId) => {
                  const related = allArticlesMap.get(relatedId)
                  if (!related) return null
                  return (
                    <button
                      key={related.id}
                      type="button"
                      onClick={() => onSelectArticle(related.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-border/80 bg-card/80 px-3 py-1.5 text-xs font-medium text-foreground transition hover:border-brand/40 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      {related.title}
                      <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}
        </article>
      ) : articles.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-border bg-card/60 p-6 text-center">
          <p className="text-sm font-semibold text-foreground">
            No guides matched &ldquo;{query.trim()}&rdquo;
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Try another keyword or clear your search to browse all categories.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {suggestedQueries.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => onSelectSuggestedQuery(term)}
                className="rounded-full border border-border/80 bg-card px-3 py-1 text-xs font-medium text-foreground transition hover:border-brand/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                {term}
              </button>
            ))}
            <button
              type="button"
              onClick={onClearSearch}
              className="rounded-full bg-brand px-3.5 py-1 text-xs font-semibold text-brand-foreground transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              Clear search
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 grid gap-2.5 md:grid-cols-2">
          {articles.map((article) => {
            const cat = categoryMap.get(article.category)
            return (
              <button
                key={article.id}
                type="button"
                onClick={() => onSelectArticle(article.id)}
                className="group flex items-start justify-between gap-3 rounded-xl border border-border/70 bg-card/75 p-4 text-left transition hover:border-brand/40 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <div>
                  <span className="text-[11px] font-medium text-brand">
                    {cat?.title ?? 'Guide'}
                  </span>
                  <h3 className="mt-0.5 text-sm font-semibold text-foreground group-hover:text-brand">
                    {article.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {article.description}
                  </p>
                </div>
                <ChevronRight
                  className="mt-1 size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-brand"
                  aria-hidden="true"
                />
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}

