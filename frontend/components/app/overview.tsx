'use client'

import { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  HelpCircle,
  MessageSquareText,
  PackageCheck,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react'
import { filterByPeriod, openClarifications, useAppState } from '@/lib/store'
import { cn } from '@/lib/utils'
import { ClarityChart, DeliverableProgress, RequirementMixChart, ScopeTimelineChart } from './overview-charts'

function greeting(date: Date) {
  const h = date.getHours()
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}

const fmt = (d: Date) => d.toISOString().slice(0, 10)

interface Stat {
  title: string
  value: number
  description: string
  footnote: string
  icon: LucideIcon
  tone: 'brand' | 'warning'
}

export function Overview() {
  const { briefs, period, profile } = useAppState()
  const [refreshKey, setRefreshKey] = useState(0)
  const scoped = filterByPeriod(briefs, period)
  const reqs = scoped.flatMap((b) => b.requirements)
  const now = new Date()
  const start =
    period === 'this-month'
      ? new Date(now.getFullYear(), now.getMonth(), 1)
      : period === 'last-30'
        ? new Date(now.getTime() - 30 * 86400000)
        : new Date(Math.min(...briefs.map((b) => +new Date(b.createdAt)), +now))

  const stats: Stat[] = [
    { title: 'Total Briefs', value: scoped.length, description: 'Project briefs in your workspace', footnote: 'Across this reporting period', icon: FileText, tone: 'brand' },
    { title: 'Confirmed Requirements', value: reqs.filter((r) => r.status === 'confirmed').length, description: 'Verified in the source request', footnote: 'Evidence-backed scope', icon: CheckCircle2, tone: 'brand' },
    { title: 'Unclear Requirements', value: reqs.filter((r) => r.status === 'unclear').length, description: 'Need a client decision', footnote: 'Review before kickoff', icon: AlertTriangle, tone: 'warning' },
    { title: 'Missing Requirements', value: reqs.filter((r) => r.status === 'missing').length, description: 'Important details not specified', footnote: 'No source evidence available', icon: HelpCircle, tone: 'warning' },
    { title: 'Pending Clarifications', value: scoped.reduce((n, b) => n + openClarifications(b), 0), description: 'Questions waiting for answers', footnote: 'Keep decisions moving', icon: MessageSquareText, tone: 'warning' },
    { title: 'Completed Deliverables', value: scoped.flatMap((b) => b.deliverables).filter((d) => d.done).length, description: 'Outputs checked off as done', footnote: 'Across your saved briefs', icon: PackageCheck, tone: 'brand' },
  ]

  return (
    <div className="flex w-full flex-col gap-5">
      <section className="relative flex min-h-[132px] flex-col justify-center overflow-hidden rounded-2xl bg-primary px-6 py-6 text-primary-foreground md:px-8 md:py-7">
        <div className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full border border-primary-foreground/10" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-8 top-10 size-56 rounded-full border border-primary-foreground/10" aria-hidden="true" />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-primary-foreground/80">
              Operations overview
              <span className="size-1.5 rounded-full bg-brand" aria-hidden="true" />
            </p>
            <h1 className="mt-2 text-balance text-2xl font-bold tracking-tight md:text-[32px]">
              {greeting(now)}, {profile.name.split(' ')[0]}
            </h1>
            <p className="mt-1.5 text-pretty text-sm text-primary-foreground/85">
              Transform unclear client ideas into structured, evidence-backed project briefs.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs font-medium whitespace-nowrap text-primary-foreground/90">
              {fmt(start)} – {fmt(now)}
            </span>
            <button
              type="button"
              onClick={() => setRefreshKey((k) => k + 1)}
              className="flex items-center gap-1.5 rounded-lg bg-card px-4 py-2 text-xs font-semibold text-primary shadow-sm transition-transform hover:scale-[1.02]"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Refresh
            </button>
          </div>
        </div>
      </section>

      <section key={refreshKey} aria-label="Key metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {stats.map((s, i) => (
          <article
            key={s.title}
            className={cn(
              'animate-rise flex min-h-[142px] flex-col rounded-2xl border border-border border-t-[3px] bg-card p-5 shadow-xs',
              s.tone === 'brand' ? 'border-t-brand' : 'border-t-warning',
            )}
            style={{ animationDelay: `${i * 60}ms` }}
          >
            <div className="flex items-start justify-between gap-2.5">
              <h2 className="text-xs font-semibold">{s.title}</h2>
              <span
                className={cn(
                  'flex size-8 items-center justify-center rounded-lg',
                  s.tone === 'brand' ? 'bg-secondary text-brand' : 'bg-warning-soft text-warning',
                )}
              >
                <s.icon className="size-4" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 text-[26px] leading-none font-bold tabular-nums">{s.value}</p>
            <p className="mt-2 text-xs text-muted-foreground">{s.description}</p>
            <p className="mt-auto pt-3 text-[11px] text-muted-foreground">{s.footnote}</p>
          </article>
        ))}
      </section>

      <section aria-label="Analytics" className="grid gap-4 lg:grid-cols-3">
        <ScopeTimelineChart briefs={briefs} />
        <RequirementMixChart briefs={scoped.length ? scoped : briefs} />
        <ClarityChart briefs={briefs} />
        <div className="lg:col-span-2">
          <DeliverableProgress briefs={briefs} />
        </div>
      </section>
    </div>
  )
}
