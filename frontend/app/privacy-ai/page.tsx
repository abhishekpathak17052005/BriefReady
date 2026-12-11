'use client'

import { useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, FileCheck2, ShieldAlert } from 'lucide-react'
import { LandingNav } from '@/components/landing/hero'
import { CtaFooter } from '@/components/landing/sections'
import { Link } from '@/components/navigation/link'
import { cn } from '@/lib/utils'
import {
  PRIVACY_AI_CONTACT,
  PRIVACY_AI_INTRO,
  PRIVACY_AI_METADATA,
  PRIVACY_AI_PROVIDER_NOTE,
  PRIVACY_AI_PROVIDERS,
  PRIVACY_AI_REGIONS,
  PRIVACY_AI_SECTIONS,
  PRIVACY_AI_WORKFLOW_STEPS,
  type PrivacyAiProviderItem,
} from '@/lib/legal/privacy-ai-content'

function providerStatusBadge(status: PrivacyAiProviderItem['status']): string {
  switch (status) {
    case 'Active':
      return 'border-emerald-200 bg-emerald-50 text-emerald-900'
    case 'When configured':
      return 'border-sky-200 bg-sky-50 text-sky-900'
    case 'Optional':
      return 'border-amber-200 bg-amber-50 text-amber-900'
    case 'Disabled by default':
      return 'border-slate-200 bg-slate-100 text-slate-700'
  }
}

export default function PrivacyAiPage() {
  const [activeId, setActiveId] = useState<string>(PRIVACY_AI_SECTIONS[0].id)

  useEffect(() => {
    const previousTitle = document.title
    document.title = PRIVACY_AI_METADATA.title

    let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    const previousDescription = meta?.getAttribute('content') ?? null
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'description'
      document.head.appendChild(meta)
    }
    meta.content = PRIVACY_AI_METADATA.description

    return () => {
      document.title = previousTitle
      if (meta && previousDescription !== null) {
        meta.content = previousDescription
      }
    }
  }, [])

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const elements = PRIVACY_AI_SECTIONS.map((s) => document.getElementById(s.id)).filter(
      (el): el is HTMLElement => el !== null,
    )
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
  }, [])

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <LandingNav />

      <main className="mx-auto max-w-6xl px-5 py-12 md:px-8 md:py-16">
        {/* Compact Editorial Header */}
        <header className="max-w-3xl border-b border-border/80 pb-8">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            {PRIVACY_AI_METADATA.eyebrow}
          </p>
          <h1 className="mt-2.5 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            {PRIVACY_AI_METADATA.heading}
          </h1>
          <p className="mt-2 text-lg text-muted-foreground">{PRIVACY_AI_METADATA.subtitle}</p>
          <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted-foreground">
            <div className="flex items-center gap-1.5">
              <dt className="font-semibold text-foreground">Effective date:</dt>
              <dd className="font-mono">{PRIVACY_AI_METADATA.effectiveDate}</dd>
            </div>
            <div className="flex items-center gap-1.5">
              <dt className="font-semibold text-foreground">Last updated:</dt>
              <dd className="font-mono">{PRIVACY_AI_METADATA.lastUpdatedDate}</dd>
            </div>
          </dl>
        </header>

        {/* Introduction & Core Principle */}
        <section aria-labelledby="intro-heading" className="mt-8 max-w-3xl space-y-4">
          <h2 id="intro-heading" className="sr-only">
            Introduction
          </h2>
          {PRIVACY_AI_INTRO.paragraphs.map((paragraph) => (
            <p key={paragraph} className="text-base leading-relaxed text-foreground/90">
              {paragraph}
            </p>
          ))}
          <div className="rounded-xl border border-primary/20 bg-secondary/55 px-4 py-3.5">
            <p className="text-sm font-medium leading-relaxed text-primary">
              {PRIVACY_AI_INTRO.principle}
            </p>
          </div>
        </section>

        {/* Compact AI Workflow Diagram */}
        <section
          aria-labelledby="workflow-heading"
          className="mt-8 rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="workflow-heading" className="text-sm font-semibold text-foreground">
              How BriefReady processes project scope
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
              <FileCheck2 className="size-3.5" aria-hidden="true" />
              Human review required before approval
            </span>
          </div>
          <ol className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
            {PRIVACY_AI_WORKFLOW_STEPS.map((step, index) => (
              <li
                key={step.id}
                className="relative flex flex-col rounded-xl border border-border/80 bg-muted/40 p-3"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-[11px] font-semibold text-primary">
                    0{index + 1}
                  </span>
                  {index < PRIVACY_AI_WORKFLOW_STEPS.length - 1 && (
                    <ArrowRight
                      className="hidden size-3.5 text-muted-foreground/70 lg:block"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <p className="mt-1.5 text-xs font-semibold text-foreground">{step.label}</p>
                <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{step.detail}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Mobile/Tablet Section Jump Links */}
        <nav aria-label="On this page" className="mt-8 lg:hidden">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Sections
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PRIVACY_AI_SECTIONS.map((section) => (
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

        {/* Main Content + Desktop Sticky TOC */}
        <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1fr)_240px]">
          <div className="min-w-0 space-y-12">
            {PRIVACY_AI_SECTIONS.map((section) => (
              <section
                key={section.id}
                id={section.id}
                aria-labelledby={`${section.id}-heading`}
                className="scroll-mt-24 border-t border-border/70 pt-8 first:border-t-0 first:pt-0"
              >
                <div className="flex items-baseline gap-2.5">
                  <span className="font-mono text-xs font-semibold text-primary">
                    {section.number}
                  </span>
                  <h2
                    id={`${section.id}-heading`}
                    className="text-xl font-bold tracking-tight text-foreground sm:text-2xl"
                  >
                    {section.title}
                  </h2>
                </div>

                {section.intro && (
                  <p className="mt-3 text-sm leading-relaxed text-foreground/90 sm:text-base">
                    {section.intro}
                  </p>
                )}

                {section.subsections && (
                  <div className="mt-5 space-y-4">
                    {section.subsections.map((sub) => (
                      <div
                        key={sub.title}
                        className="rounded-xl border border-border/80 bg-card/80 p-4"
                      >
                        <h3 className="text-sm font-semibold text-foreground">{sub.title}</h3>
                        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                          {sub.body}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {section.bullets && (
                  <ul className="mt-4 space-y-2.5">
                    {section.bullets.map((bullet) => (
                      <li
                        key={bullet.text}
                        className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground/90 sm:text-base"
                      >
                        <CheckCircle2
                          className="mt-1 size-4 shrink-0 text-primary"
                          aria-hidden="true"
                        />
                        <span>
                          {bullet.label && (
                            <strong className="font-semibold text-foreground">
                              {bullet.label}:{' '}
                            </strong>
                          )}
                          {bullet.text}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                {section.paragraphs && (
                  <div className="mt-4 space-y-3">
                    {section.paragraphs.map((paragraph) => (
                      <p
                        key={paragraph}
                        className="text-sm leading-relaxed text-foreground/90 sm:text-base"
                      >
                        {paragraph}
                      </p>
                    ))}
                  </div>
                )}

                {/* Section 03: Providers Table (Desktop) + Cards (Mobile) */}
                {section.id === 'providers' && (
                  <div className="mt-5 space-y-4">
                    <div className="hidden overflow-hidden rounded-xl border border-border bg-card md:block">
                      <table className="w-full border-collapse text-left text-sm">
                        <thead className="border-b border-border bg-muted/60 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          <tr>
                            <th scope="col" className="px-4 py-3">
                              Provider / service
                            </th>
                            <th scope="col" className="px-4 py-3">
                              Purpose
                            </th>
                            <th scope="col" className="px-4 py-3">
                              Information that may be processed
                            </th>
                            <th scope="col" className="px-4 py-3">
                              Status
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/80">
                          {PRIVACY_AI_PROVIDERS.map((item) => (
                            <tr key={item.provider} className="align-top">
                              <td className="px-4 py-3.5 font-semibold text-foreground">
                                {item.provider}
                              </td>
                              <td className="px-4 py-3.5 text-muted-foreground">{item.purpose}</td>
                              <td className="px-4 py-3.5 text-muted-foreground">
                                {item.dataProcessed}
                              </td>
                              <td className="px-4 py-3.5">
                                <span
                                  className={cn(
                                    'inline-block whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                                    providerStatusBadge(item.status),
                                  )}
                                >
                                  {item.status}
                                </span>
                                <p className="mt-1.5 text-xs text-muted-foreground">
                                  {item.statusNote}
                                </p>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="space-y-3 md:hidden">
                      {PRIVACY_AI_PROVIDERS.map((item) => (
                        <article
                          key={item.provider}
                          className="rounded-xl border border-border bg-card p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-foreground">
                              {item.provider}
                            </h3>
                            <span
                              className={cn(
                                'rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                                providerStatusBadge(item.status),
                              )}
                            >
                              {item.status}
                            </span>
                          </div>
                          <p className="mt-2 text-xs font-medium text-foreground">Purpose</p>
                          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                            {item.purpose}
                          </p>
                          <p className="mt-2.5 text-xs font-medium text-foreground">
                            Information that may be processed
                          </p>
                          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                            {item.dataProcessed}
                          </p>
                          <p className="mt-2 text-[11px] text-muted-foreground">
                            {item.statusNote}
                          </p>
                        </article>
                      ))}
                    </div>

                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {PRIVACY_AI_PROVIDER_NOTE}
                    </p>
                  </div>
                )}

                {/* Section 05: Storage & Processing Region Placeholders */}
                {section.id === 'storage-and-processing' && (
                  <dl className="mt-5 divide-y divide-border/80 rounded-xl border border-border bg-card">
                    {PRIVACY_AI_REGIONS.map((region) => (
                      <div
                        key={region.label}
                        className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <dt className="text-sm font-medium text-foreground">{region.label}</dt>
                        <dd className="font-mono text-xs text-muted-foreground">{region.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}

                {/* Section 11: Contact BriefReady */}
                {section.id === 'contact' && (
                  <div className="mt-5 rounded-xl border border-border bg-card p-5">
                    <dl className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Privacy enquiries
                        </dt>
                        <dd className="mt-1 font-mono text-sm text-foreground">
                          {PRIVACY_AI_CONTACT.privacyEmail}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Security reports
                        </dt>
                        <dd className="mt-1 font-mono text-sm text-foreground">
                          {PRIVACY_AI_CONTACT.securityEmail}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Grievance contact
                        </dt>
                        <dd className="mt-1 font-mono text-sm text-foreground">
                          {PRIVACY_AI_CONTACT.grievanceContact}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Legal entity
                        </dt>
                        <dd className="mt-1 font-mono text-sm text-foreground">
                          {PRIVACY_AI_CONTACT.legalEntity}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Registered address
                        </dt>
                        <dd className="mt-1 font-mono text-sm text-foreground">
                          {PRIVACY_AI_CONTACT.registeredAddress}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Website
                        </dt>
                        <dd className="mt-1 font-mono text-sm text-foreground">
                          {PRIVACY_AI_CONTACT.websiteUrl}
                        </dd>
                      </div>
                    </dl>
                    <div className="mt-5 flex flex-wrap gap-3 border-t border-border/70 pt-4 text-xs font-semibold">
                      <Link
                        href="/"
                        className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Back to BriefReady home
                      </Link>
                      <Link
                        href="/dashboard/help"
                        className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Help &amp; Support
                      </Link>
                    </div>
                  </div>
                )}

                {section.callout && (
                  <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-warning-soft/60 px-4 py-3 text-sm text-warning-foreground">
                    <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <p className="leading-relaxed">{section.callout}</p>
                  </div>
                )}
              </section>
            ))}
          </div>

          {/* Desktop Sticky Section Navigation */}
          <aside className="hidden lg:block" aria-label="Section navigation">
            <div className="sticky top-24 rounded-xl border border-border/80 bg-card p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                On this page
              </p>
              <nav aria-label="Privacy & AI sections" className="mt-3">
                <ul className="space-y-1">
                  {PRIVACY_AI_SECTIONS.map((section) => {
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
        </div>
      </main>

      <CtaFooter />
    </div>
  )
}
