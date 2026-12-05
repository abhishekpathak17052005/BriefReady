'use client'

import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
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
import {
  AnimatedCounter,
  EASE_OUT,
  SkeletonGlassCard,
  staggerContainer,
  staggerItem,
  useShimmerReveal,
} from '@/components/motion/primitives'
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
  const ready = useShimmerReveal(refreshKey, 360)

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
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: EASE_OUT }}
        className="relative flex min-h-[132px] flex-col justify-center overflow-hidden rounded-2xl border border-white/20 bg-gradient-to-r from-[#094e3a] via-[#0b5d45] to-[#117254] px-6 py-6 text-primary-foreground shadow-[0_14px_34px_rgba(11,93,69,0.2)] md:px-8 md:py-7"
      >
        <div className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full border border-primary-foreground/10" aria-hidden="true" />
        <motion.div
          animate={{ scale: [1, 1.04, 1], opacity: [0.1, 0.18, 0.1] }}
          transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
          className="pointer-events-none absolute -right-8 top-10 size-56 rounded-full border border-primary-foreground/15"
          aria-hidden="true"
        />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-primary-foreground/80">
              Operations overview
              <span className="size-1.5 animate-pulse rounded-full bg-chart-4" aria-hidden="true" />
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
            <motion.button
              type="button"
              onClick={() => setRefreshKey((k) => k + 1)}
              whileHover={{ y: -1, scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              className="flex items-center gap-1.5 rounded-lg border border-white/60 bg-white/90 px-4 py-2 text-xs font-semibold text-primary shadow-sm backdrop-blur-md transition hover:bg-white"
            >
              <motion.span
                key={refreshKey}
                initial={{ rotate: 0 }}
                animate={{ rotate: refreshKey > 0 ? 360 : 0 }}
                transition={{ duration: 0.5, ease: EASE_OUT }}
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
              </motion.span>
              Refresh
            </motion.button>
          </div>
        </div>
      </motion.section>

      <AnimatePresence mode="wait">
        {!ready ? (
          <motion.section
            key={`skeleton-${refreshKey}`}
            initial={{ opacity: 0.5 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            aria-label="Loading key metrics"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
          >
            {Array.from({ length: 6 }).map((_, idx) => (
              <SkeletonGlassCard key={idx} className="min-h-[142px]" />
            ))}
          </motion.section>
        ) : (
          <motion.section
            key={`metrics-${refreshKey}`}
            aria-label="Key metrics"
            variants={staggerContainer}
            initial="hidden"
            animate="visible"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
          >
            {stats.map((s) => (
              <motion.article
                key={s.title}
                variants={staggerItem}
                whileHover={{ y: -3, transition: { duration: 0.18, ease: EASE_OUT } }}
                className={cn(
                  'glass-panel relative flex min-h-[142px] flex-col overflow-hidden rounded-2xl border border-t-[3px] p-5 transition-shadow hover:shadow-[0_14px_34px_rgba(11,93,69,0.12)]',
                  s.tone === 'brand' ? 'border-t-brand' : 'border-t-warning',
                )}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <h2 className="text-xs font-semibold">{s.title}</h2>
                  <span
                    className={cn(
                      'flex size-8 items-center justify-center rounded-lg backdrop-blur-xs',
                      s.tone === 'brand' ? 'bg-secondary/90 text-brand' : 'bg-warning-soft/90 text-warning',
                    )}
                  >
                    <s.icon className="size-4" aria-hidden="true" />
                  </span>
                </div>
                <p className="mt-2 text-[26px] leading-none font-bold tabular-nums">
                  <AnimatedCounter value={s.value} duration={0.7} />
                </p>
                <p className="mt-2 text-xs text-muted-foreground">{s.description}</p>
                <p className="mt-auto pt-3 text-[11px] text-muted-foreground">{s.footnote}</p>
              </motion.article>
            ))}
          </motion.section>
        )}
      </AnimatePresence>

      <motion.section
        aria-label="Analytics"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: ready ? 1 : 0.35, y: ready ? 0 : 8 }}
        transition={{ duration: 0.4, delay: 0.12, ease: EASE_OUT }}
        className="grid gap-4 lg:grid-cols-3"
      >
        <RequirementMixChart briefs={scoped} />
        <ClarityChart briefs={scoped} />
        <DeliverableProgress briefs={scoped} />
      </motion.section>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: ready ? 1 : 0.35, y: ready ? 0 : 8 }}
        transition={{ duration: 0.4, delay: 0.18, ease: EASE_OUT }}
      >
        <ScopeTimelineChart briefs={scoped} />
      </motion.div>
    </div>
  )
}
