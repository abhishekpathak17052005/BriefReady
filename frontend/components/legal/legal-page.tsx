'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { CheckCircle2, ShieldAlert } from 'lucide-react'
import { LandingNav } from '@/components/landing/hero'
import { CtaFooter } from '@/components/landing/sections'
import { Link } from '@/components/navigation/link'
import { cn } from '@/lib/utils'

export interface LegalMetaItem {
  label: string
  value: string
}

export interface LegalTocItem {
  id: string
  number: string
  title: string
}

export interface LegalBulletItem {
  label?: string
  text: string
}

export interface LegalSubsectionItem {
  title: string
  body: string
}

export interface LegalContactField {
  label: string
  value: string
}

export interface LegalCrossLink {
  label: string
  href: string
}

export function LegalPageHeader({
  eyebrow,
  title,
  subtitle,
  meta,
  introParagraphs,
  principle,
}: {
  eyebrow: string
  title: string
  subtitle: string
  meta: LegalMetaItem[]
  introParagraphs?: readonly string[]
  principle?: string
}) {
  return (
    <>
      <header className="max-w-3xl border-b border-border/80 pb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{eyebrow}</p>
        <h1 className="mt-2.5 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          {title}
        </h1>
        <p className="mt-2 text-lg text-muted-foreground">{subtitle}</p>
        <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted-foreground">
          {meta.map((item) => (
            <div key={item.label} className="flex items-center gap-1.5">
              <dt className="font-semibold text-foreground">{item.label}:</dt>
              <dd className="font-mono">{item.value}</dd>
            </div>
          ))}
        </dl>
      </header>

      {(introParagraphs?.length || principle) && (
        <section aria-labelledby="legal-intro-heading" className="mt-8 max-w-3xl space-y-4">
          <h2 id="legal-intro-heading" className="sr-only">
            Introduction
          </h2>
          {introParagraphs?.map((paragraph) => (
            <p key={paragraph} className="text-base leading-relaxed text-foreground/90">
              {paragraph}
            </p>
          ))}
          {principle && (
            <div className="rounded-xl border border-primary/20 bg-secondary/55 px-4 py-3.5">
              <p className="text-sm font-medium leading-relaxed text-primary">{principle}</p>
            </div>
          )}
        </section>
      )}
    </>
  )
}

export function LegalTableOfContents({
  items,
  activeId,
  variant,
}: {
  items: LegalTocItem[]
  activeId: string
  variant: 'mobile' | 'desktop'
}) {
  if (variant === 'mobile') {
    return (
      <nav aria-label="On this page" className="mt-8 lg:hidden">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Sections
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {items.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground/85 transition-colors hover:border-primary/40 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {section.number}. {section.title}
            </a>
          ))}
        </div>
      </nav>
    )
  }

  return (
    <aside className="hidden lg:block" aria-label="Section navigation">
      <div className="sticky top-24 max-h-[calc(100dvh-7.5rem)] overflow-y-auto rounded-xl border border-border/80 bg-card p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          On this page
        </p>
        <nav aria-label="Document sections" className="mt-3">
          <ul className="space-y-1">
            {items.map((section) => {
              const isActive = activeId === section.id
              return (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    aria-current={isActive ? 'location' : undefined}
                    className={cn(
                      'block rounded-lg px-2.5 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      isActive
                        ? 'bg-secondary font-semibold text-primary'
                        : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                    )}
                  >
                    <span className="mr-1.5 font-mono text-[10px]">{section.number}</span>
                    {section.title}
                  </a>
                </li>
              )
            })}
          </ul>
        </nav>
      </div>
    </aside>
  )
}

export function LegalSection({
  id,
  number,
  title,
  intro,
  paragraphs,
  bullets,
  subsections,
  callout,
  highlighted = false,
  children,
}: {
  id: string
  number: string
  title: string
  intro?: string
  paragraphs?: readonly string[]
  bullets?: readonly LegalBulletItem[]
  subsections?: readonly LegalSubsectionItem[]
  callout?: string
  highlighted?: boolean
  children?: ReactNode
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className={cn(
        'scroll-mt-24 border-t border-border/70 pt-8 first:border-t-0 first:pt-0',
        highlighted && 'rounded-2xl border border-primary/15 bg-card/70 p-5 sm:p-6',
      )}
    >
      <div className="flex items-baseline gap-2.5">
        <span className="font-mono text-xs font-semibold text-primary">{number}</span>
        <h2
          id={`${id}-heading`}
          className="text-xl font-bold tracking-tight text-foreground sm:text-2xl"
        >
          {title}
        </h2>
      </div>

      {intro && (
        <p className="mt-3 text-sm leading-relaxed text-foreground/90 sm:text-base">{intro}</p>
      )}

      {subsections && subsections.length > 0 && (
        <div className="mt-5 space-y-4">
          {subsections.map((sub) => (
            <div key={sub.title} className="rounded-xl border border-border/80 bg-card/80 p-4">
              <h3 className="text-sm font-semibold text-foreground">{sub.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{sub.body}</p>
            </div>
          ))}
        </div>
      )}

      {bullets && bullets.length > 0 && (
        <ul className="mt-4 space-y-2.5">
          {bullets.map((bullet) => (
            <li
              key={bullet.text}
              className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground/90 sm:text-base"
            >
              <CheckCircle2 className="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>
                {bullet.label && (
                  <strong className="font-semibold text-foreground">{bullet.label}: </strong>
                )}
                {bullet.text}
              </span>
            </li>
          ))}
        </ul>
      )}

      {paragraphs && paragraphs.length > 0 && (
        <div className="mt-4 space-y-3">
          {paragraphs.map((paragraph) => (
            <p
              key={paragraph}
              className="text-sm leading-relaxed text-foreground/90 sm:text-base"
            >
              {paragraph}
            </p>
          ))}
        </div>
      )}

      {children}

      {callout && (
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-warning-soft/60 px-4 py-3 text-sm text-warning-foreground">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">{callout}</p>
        </div>
      )}
    </section>
  )
}

export function LegalContactSection({
  fields,
  links,
  tagline,
}: {
  fields: readonly LegalContactField[]
  links: readonly LegalCrossLink[]
  tagline?: string
}) {
  return (
    <div className="mt-5 rounded-xl border border-border bg-card p-5">
      <dl className="grid gap-4 sm:grid-cols-2">
        {fields.map((field) => (
          <div key={field.label}>
            <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {field.label}
            </dt>
            <dd className="mt-1 font-mono text-sm text-foreground">{field.value}</dd>
          </div>
        ))}
      </dl>
      {tagline && (
        <p className="mt-4 text-xs font-medium text-muted-foreground">{tagline}</p>
      )}
      <div className="mt-5 flex flex-wrap gap-4 border-t border-border/70 pt-4 text-xs font-semibold">
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {link.label}
          </Link>
        ))}
      </div>
    </div>
  )
}

export function LegalPageLayout({
  title,
  description,
  header,
  beforeContent,
  tocItems,
  children,
}: {
  title: string
  description: string
  header: ReactNode
  beforeContent?: ReactNode
  tocItems: LegalTocItem[]
  children: ReactNode
}) {
  const [activeId, setActiveId] = useState<string>(tocItems[0]?.id ?? '')

  useEffect(() => {
    const previousTitle = document.title
    document.title = title

    let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    const previousDescription = meta?.getAttribute('content') ?? null
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'description'
      document.head.appendChild(meta)
    }
    meta.content = description

    return () => {
      document.title = previousTitle
      if (meta && previousDescription !== null) {
        meta.content = previousDescription
      }
    }
  }, [title, description])

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const elements = tocItems
      .map((s) => document.getElementById(s.id))
      .filter((el): el is HTMLElement => el !== null)
    if (elements.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]?.target.id) {
          setActiveId(visible[0].target.id)
        }
      },
      { rootMargin: '-96px 0px -65% 0px', threshold: 0 },
    )

    elements.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [tocItems])

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <LandingNav />
      <main className="mx-auto max-w-6xl px-5 py-12 md:px-8 md:py-16">
        {header}
        {beforeContent}
        <LegalTableOfContents items={tocItems} activeId={activeId} variant="mobile" />
        <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1fr)_240px]">
          <div className="min-w-0 space-y-10">{children}</div>
          <LegalTableOfContents items={tocItems} activeId={activeId} variant="desktop" />
        </div>
      </main>
      <CtaFooter />
    </div>
  )
}
