'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  Compass,
  Copy,
  FilePlus2,
  FileSearch,
  MessageSquare,
  MessageSquareText,
  Search,
  ShieldAlert,
  Users,
  Wrench,
  X,
} from 'lucide-react'
import { LandingNav } from '@/components/landing/hero'
import { CtaFooter } from '@/components/landing/sections'
import { Link } from '@/components/navigation/link'
import { cn } from '@/lib/utils'
import {
  HELP_ARTICLES,
  HELP_CATEGORIES,
  HELP_CENTER_METADATA,
  HELP_FAQS,
  HELP_QUICK_START_STEPS,
  HELP_SUPPORT_CONTACTS,
  type HelpArticle,
  type HelpCategory,
  type HelpCategoryId,
} from '@/lib/help-center-content'

const CATEGORY_ICONS = {
  Compass,
  FilePlus2,
  FileSearch,
  MessageSquareText,
  Users,
  Wrench,
} as const

const ISSUE_TEMPLATE = [
  'Page or feature:',
  'Error message:',
  'Steps to reproduce:',
  'Reproducible? (Yes / No):',
  '(Do not include passwords, API keys, or session tokens.)',
].join('\n')

export default function HelpCenterPage() {
  const [query, setQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<HelpCategoryId | 'all'>('all')
  const [openArticleId, setOpenArticleId] = useState<string | null>(null)
  const [openFaqId, setOpenFaqId] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const articlesSectionRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const previousTitle = document.title
    document.title = HELP_CENTER_METADATA.title

    let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    const previousDescription = meta?.getAttribute('content') ?? null
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'description'
      document.head.appendChild(meta)
    }
    meta.content = HELP_CENTER_METADATA.description

    return () => {
      document.title = previousTitle
      if (meta && previousDescription !== null) {
        meta.content = previousDescription
      }
    }
  }, [])

  const normalizedQuery = query.trim().toLowerCase()

  const articleCountsByCategory = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const article of HELP_ARTICLES) {
      counts[article.category] = (counts[article.category] ?? 0) + 1
    }
    return counts
  }, [])

  const filteredArticles = useMemo<HelpArticle[]>(() => {
    return HELP_ARTICLES.filter((article) => {
      if (selectedCategory !== 'all' && article.category !== selectedCategory) return false
      if (!normalizedQuery) return true
      const haystack = [
        article.title,
        article.description,
        article.content.summary,
        ...(article.keywords ?? []),
        ...(article.content.steps ?? []),
        ...(article.content.notes ?? []),
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(normalizedQuery)
    })
  }, [normalizedQuery, selectedCategory])

  const filteredFaqs = useMemo(() => {
    if (!normalizedQuery) return HELP_FAQS
    return HELP_FAQS.filter((faq) => `${faq.question} ${faq.answer}`.toLowerCase().includes(normalizedQuery))
  }, [normalizedQuery])

  const categoryMap = useMemo(() => {
    const map = new Map<HelpCategoryId, HelpCategory>()
    for (const cat of HELP_CATEGORIES) map.set(cat.id, cat)
    return map
  }, [])

  function handleSelectCategory(categoryId: HelpCategoryId) {
    setSelectedCategory(categoryId)
    const first = HELP_ARTICLES.find((a) => a.category === categoryId)
    setOpenArticleId(first?.id ?? null)
    articlesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function clearSearch() {
    setQuery('')
    setSelectedCategory('all')
    setOpenArticleId(null)
  }

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000)
    } catch {
      // Ignore clipboard errors in restricted environments.
    }
  }

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <LandingNav />

      <main>
        {/* Compact Hero & Search */}
        <section className="border-b border-border/70 bg-gradient-to-b from-secondary/45 via-background to-background">
          <div className="mx-auto max-w-4xl px-5 py-10 text-center md:px-8 md:py-14">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              {HELP_CENTER_METADATA.eyebrow}
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
              {HELP_CENTER_METADATA.heading}
            </h1>
            <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground sm:text-base">
              {HELP_CENTER_METADATA.subtitle}
            </p>

            <div className="mx-auto mt-6 max-w-xl">
              <label htmlFor="help-center-search" className="sr-only">
                Search Help Center articles and FAQs
              </label>
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-4 size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  id="help-center-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={HELP_CENTER_METADATA.searchPlaceholder}
                  className="h-11 w-full rounded-xl border border-border bg-card pl-11 pr-11 text-sm text-foreground shadow-xs placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              {normalizedQuery && (
                <p role="status" className="mt-2 text-xs text-muted-foreground">
                  {filteredArticles.length} {filteredArticles.length === 1 ? 'guide' : 'guides'} and{' '}
                  {filteredFaqs.length} {filteredFaqs.length === 1 ? 'FAQ' : 'FAQs'} matched.
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Quick-Start Strip */}
        <section aria-labelledby="quick-start-heading" className="mx-auto max-w-5xl px-5 pt-8 md:px-8">
          <div className="rounded-2xl border border-border bg-card p-5 shadow-xs">
            <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center">
              <div>
                <h2 id="quick-start-heading" className="text-base font-bold tracking-tight">
                  Quick start: 4 steps to a structured brief
                </h2>
              </div>
              <Link
                href="/dashboard/new"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Create your first brief
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>

            <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {HELP_QUICK_START_STEPS.map((step) => (
                <li key={step.number} className="rounded-xl border border-border/70 bg-muted/30 p-3.5">
                  <span className="font-mono text-[11px] font-bold text-primary">{step.number}</span>
                  <h3 className="mt-1 text-xs font-semibold text-foreground">{step.title}</h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                    {step.description}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Topic Categories */}
        <section aria-labelledby="categories-heading" className="mx-auto max-w-5xl px-5 pt-8 md:px-8">
          <h2 id="categories-heading" className="text-lg font-bold tracking-tight">
            Browse by topic
          </h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {HELP_CATEGORIES.map((category) => {
              const Icon = CATEGORY_ICONS[category.icon]
              const count = articleCountsByCategory[category.id] ?? 0
              const isSelected = selectedCategory === category.id
              return (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => handleSelectCategory(category.id)}
                  aria-pressed={isSelected}
                  className={cn(
                    'flex items-start gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isSelected
                      ? 'border-primary bg-secondary/55'
                      : 'border-border bg-card hover:border-primary/40',
                  )}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-foreground">{category.title}</span>
                      <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                        {count}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                      {category.description}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        {/* Compact Knowledge Base */}
        <section
          ref={articlesSectionRef}
          aria-labelledby="articles-heading"
          className="mx-auto max-w-5xl scroll-mt-20 px-5 pt-8 md:px-8"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="articles-heading" className="text-lg font-bold tracking-tight">
              Guides &amp; troubleshooting
            </h2>
            {(selectedCategory !== 'all' || normalizedQuery) && (
              <button
                type="button"
                onClick={clearSearch}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-3.5" aria-hidden="true" />
                Show all ({HELP_ARTICLES.length})
              </button>
            )}
          </div>

          {filteredArticles.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-border bg-card p-8 text-center">
              <p className="text-sm font-semibold text-foreground">No matching guides found</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Try another keyword or clear filters to browse all {HELP_ARTICLES.length} guides.
              </p>
              <button
                type="button"
                onClick={clearSearch}
                className="mt-3 inline-flex items-center rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-95"
              >
                Clear search
              </button>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              {filteredArticles.map((article) => {
                const isOpen = openArticleId === article.id
                const categoryInfo = categoryMap.get(article.category)
                return (
                  <article
                    key={article.id}
                    id={article.slug}
                    className="rounded-xl border border-border bg-card"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenArticleId(isOpen ? null : article.id)}
                      aria-expanded={isOpen}
                      aria-controls={`article-panel-${article.id}`}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-secondary/80 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                            {categoryInfo?.title ?? article.category}
                          </span>
                          <h3 className="text-sm font-semibold text-foreground">{article.title}</h3>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">{article.description}</p>
                      </div>
                      <ChevronDown
                        className={cn(
                          'size-4 shrink-0 text-muted-foreground transition-transform duration-200',
                          isOpen && 'rotate-180 text-primary',
                        )}
                        aria-hidden="true"
                      />
                    </button>

                    {isOpen && (
                      <div
                        id={`article-panel-${article.id}`}
                        className="border-t border-border/70 px-4 py-3.5 text-xs leading-relaxed text-foreground/90 sm:text-sm"
                      >
                        <p>{article.content.summary}</p>
                        {article.content.steps && article.content.steps.length > 0 && (
                          <ol className="mt-2.5 list-decimal space-y-1 pl-5 text-muted-foreground">
                            {article.content.steps.map((step) => (
                              <li key={step}>{step}</li>
                            ))}
                          </ol>
                        )}
                        {article.content.notes && article.content.notes.length > 0 && (
                          <ul className="mt-2.5 space-y-1 border-l-2 border-primary/30 pl-3 text-xs text-muted-foreground">
                            {article.content.notes.map((note) => (
                              <li key={note}>{note}</li>
                            ))}
                          </ul>
                        )}
                        {article.content.actionHref && article.content.actionLabel && (
                          <Link
                            href={article.content.actionHref}
                            className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary underline-offset-4 hover:underline"
                          >
                            {article.content.actionLabel}
                            <ArrowRight className="size-3.5" aria-hidden="true" />
                          </Link>
                        )}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </section>

        {/* Concise FAQ */}
        <section aria-labelledby="help-faq-heading" className="mx-auto max-w-5xl px-5 pt-8 md:px-8">
          <h2 id="help-faq-heading" className="text-lg font-bold tracking-tight">
            Common questions
          </h2>
          <div className="mt-3 space-y-2">
            {filteredFaqs.map((faq) => {
              const isOpen = openFaqId === faq.id
              return (
                <div key={faq.id} className="rounded-xl border border-border bg-card">
                  <button
                    type="button"
                    onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                    aria-expanded={isOpen}
                    aria-controls={`faq-panel-${faq.id}`}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>{faq.question}</span>
                    <ChevronDown
                      className={cn(
                        'size-4 shrink-0 text-muted-foreground transition-transform duration-200',
                        isOpen && 'rotate-180 text-primary',
                      )}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <div
                      id={`faq-panel-${faq.id}`}
                      className="border-t border-border/70 px-4 py-3 text-xs leading-relaxed text-muted-foreground sm:text-sm"
                    >
                      <p>{faq.answer}</p>
                      {faq.linkHref && faq.linkLabel && (
                        <Link
                          href={faq.linkHref}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary underline-offset-4 hover:underline"
                        >
                          {faq.linkLabel}
                          <ArrowRight className="size-3.5" aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>

        {/* Easy Communication & Direct Support */}
        <section aria-labelledby="contact-support-heading" className="mx-auto max-w-5xl px-5 py-10 md:px-8">
          <div className="rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6">
            <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center">
              <div>
                <h2 id="contact-support-heading" className="text-lg font-bold tracking-tight">
                  Still need a hand? Easy ways to reach us
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">
                  Copy a support address, use project chat for active work, or copy an issue checklist.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <MessageSquare className="size-3.5 text-primary" aria-hidden="true" />
                  Open Project Chat
                </Link>
                <button
                  type="button"
                  onClick={() => void copyText('template', ISSUE_TEMPLATE)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {copiedKey === 'template' ? (
                    <Check className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3.5" aria-hidden="true" />
                  )}
                  {copiedKey === 'template' ? 'Issue template copied' : 'Copy issue template'}
                </button>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {[
                { key: 'support', label: 'General & Account Support', email: HELP_SUPPORT_CONTACTS.supportEmail },
                { key: 'privacy', label: 'Privacy Enquiries', email: HELP_SUPPORT_CONTACTS.privacyEmail, href: '/privacy-ai', linkText: 'Privacy & AI' },
                { key: 'security', label: 'Security Reports', email: HELP_SUPPORT_CONTACTS.securityEmail },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex flex-col justify-between rounded-xl border border-border/80 bg-muted/30 p-3.5"
                >
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {item.label}
                    </p>
                    <p className="mt-1 font-mono text-xs text-foreground">{item.email}</p>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void copyText(item.key, item.email)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {copiedKey === item.key ? (
                        <>
                          <Check className="size-3" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="size-3" aria-hidden="true" />
                          Copy address
                        </>
                      )}
                    </button>
                    {item.href && item.linkText && (
                      <Link
                        href={item.href}
                        className="text-xs font-semibold text-muted-foreground hover:text-primary hover:underline"
                      >
                        {item.linkText}
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-warning-soft/60 px-3 py-2 text-[11px] text-warning-foreground">
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>
                Never share passwords, API keys, session tokens, or private client project data in
                a public support request.
              </span>
            </div>
          </div>
        </section>
      </main>

      <CtaFooter />
    </div>
  )
}
