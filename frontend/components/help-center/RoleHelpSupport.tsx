'use client'

import { useMemo, useRef, useState } from 'react'
import type { HelpArticle, HelpCategory, HelpRoleConfig } from '@/lib/help-center/types'
import { HelpArticleSection } from './HelpArticle'
import { HelpCategoryGrid } from './HelpCategoryGrid'
import { HelpContact } from './HelpContact'
import { HelpFAQ } from './HelpFAQ'
import { HelpHero } from './HelpHero'
import { HelpQuickActions } from './HelpQuickActions'

interface RoleHelpSupportProps {
  config: HelpRoleConfig
}

export function RoleHelpSupport({ config }: RoleHelpSupportProps) {
  const [query, setQuery] = useState('')
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | 'all'>('all')
  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(null)
  const [openFaqId, setOpenFaqId] = useState<string | null>(null)
  const articlesAnchorRef = useRef<HTMLDivElement>(null)

  const { allArticles, allArticlesMap, categoryMap } = useMemo(() => {
    const articles: HelpArticle[] = []
    const articleMap = new Map<string, HelpArticle>()
    const catMap = new Map<string, HelpCategory>()
    for (const category of config.categories) {
      catMap.set(category.id, category)
      for (const article of category.articles) {
        articles.push(article)
        articleMap.set(article.id, article)
      }
    }
    return {
      allArticles: articles,
      allArticlesMap: articleMap,
      categoryMap: catMap,
    }
  }, [config.categories])

  const normalizedQuery = query.trim().toLowerCase()

  const filteredArticles = useMemo(() => {
    return allArticles.filter((article) => {
      if (selectedCategoryId !== 'all' && article.category !== selectedCategoryId) {
        return false
      }
      if (!normalizedQuery) return true
      const haystack = [
        article.title,
        article.description,
        ...article.keywords,
        ...article.steps,
        ...(article.warnings ?? []),
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(normalizedQuery)
    })
  }, [allArticles, normalizedQuery, selectedCategoryId])

  const filteredFaqs = useMemo(() => {
    return config.faqs.filter((faq) => {
      if (selectedCategoryId !== 'all' && faq.category !== selectedCategoryId) {
        return false
      }
      if (!normalizedQuery) return true
      return `${faq.question} ${faq.answer}`.toLowerCase().includes(normalizedQuery)
    })
  }, [config.faqs, normalizedQuery, selectedCategoryId])

  const selectedArticle = selectedArticleId ? allArticlesMap.get(selectedArticleId) ?? null : null

  const suggestedQueries =
    config.role === 'FREELANCER'
      ? ['quotation', 'advance', 'milestones', 'scope']
      : ['create project', 'freelancer', 'clarification', 'agreement']

  function handleQueryChange(next: string) {
    setQuery(next)
    if (selectedArticleId) setSelectedArticleId(null)
  }

  function handleSelectCategory(categoryId: string | 'all') {
    setSelectedCategoryId(categoryId)
    setSelectedArticleId(null)
    articlesAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  function handleToggleFaq(faqId: string) {
    setOpenFaqId((prev) => (prev === faqId ? null : faqId))
  }

  return (
    <div className="flex w-full flex-col gap-5 pb-4" data-help-role={config.role}>
      <HelpHero
        eyebrow={config.eyebrow}
        heading={config.heading}
        description={config.description}
        searchPlaceholder={config.searchPlaceholder}
        query={query}
        onQueryChange={handleQueryChange}
        resultCount={filteredArticles.length + filteredFaqs.length}
        totalCount={allArticles.length}
      />

      <HelpQuickActions actions={config.quickActions} />

      <HelpCategoryGrid
        categories={config.categories}
        selectedCategoryId={selectedCategoryId}
        onSelectCategory={handleSelectCategory}
      />

      <div ref={articlesAnchorRef}>
        <HelpArticleSection
          articles={filteredArticles}
          allArticlesMap={allArticlesMap}
          categoryMap={categoryMap}
          selectedArticle={selectedArticle}
          selectedCategoryId={selectedCategoryId}
          query={query}
          onSelectArticle={setSelectedArticleId}
          onSelectCategory={handleSelectCategory}
          onClearSearch={() => setQuery('')}
          suggestedQueries={suggestedQueries}
          onSelectSuggestedQuery={(term) => {
            setQuery(term)
            setSelectedCategoryId('all')
            setSelectedArticleId(null)
          }}
        />
      </div>

      <HelpFAQ
        faqs={filteredFaqs}
        openFaqId={openFaqId}
        onToggleFaq={handleToggleFaq}
      />

      <HelpContact
        title={config.supportTitle}
        description={config.supportDescription}
        contacts={config.contacts}
      />
    </div>
  )
}

