'use client'

import { Link } from '@/components/navigation/link'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { clarityScore } from '@/lib/brief-engine'
import type { Brief } from '@/lib/types'

const COLORS = {
  primary: 'var(--chart-1)',
  brand: 'var(--chart-2)',
  warning: 'var(--chart-3)',
  soft: 'var(--chart-4)',
  muted: 'var(--chart-5)',
  grid: 'var(--border)',
}

const tooltipStyle = {
  contentStyle: {
    background: 'var(--popover)',
    border: '1px solid var(--border)',
    borderRadius: 12,
    fontSize: 13,
    boxShadow: '0 8px 24px -12px rgb(16 35 28 / 0.25)',
  },
  labelStyle: { fontWeight: 600, color: 'var(--foreground)' },
}

function ChartCard({ title, description, children, className }: { title: string; description: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`@container flex min-w-0 flex-col rounded-xl border border-border bg-card p-4 shadow-xs ${className ?? ''}`}>
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      <div className="mt-3 flex-1">{children}</div>
    </section>
  )
}

export function RequirementMixChart({ briefs }: { briefs: Brief[] }) {
  const all = briefs.flatMap((b) => b.requirements)
  const data = [
    { name: 'Confirmed', value: all.filter((r) => r.status === 'confirmed').length, color: COLORS.brand },
    { name: 'Unclear', value: all.filter((r) => r.status === 'unclear').length, color: COLORS.warning },
    { name: 'Missing', value: all.filter((r) => r.status === 'missing').length, color: COLORS.soft },
  ]
  const total = all.length
  const confirmedPct = total ? Math.round((data[0].value / total) * 100) : 0

  return (
    <ChartCard title="Requirement evidence mix" description="How much of your scope is backed by a source quote.">
      <div className="flex flex-col items-center gap-4 @md:flex-row @md:gap-6">
        <div className="relative size-44 shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={data} dataKey="value" innerRadius={56} outerRadius={80} paddingAngle={3} stroke="none" startAngle={90} endAngle={-270}>
                {data.map((d) => (
                  <Cell key={d.name} fill={d.color} />
                ))}
              </Pie>
              <Tooltip {...tooltipStyle} />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-3xl font-bold">{confirmedPct}%</span>
            <span className="text-xs text-muted-foreground">evidence-backed</span>
          </div>
        </div>
        <ul className="flex w-full min-w-0 flex-col gap-3 @md:w-auto @md:flex-1">
          {data.map((d) => (
            <li key={d.name} className="flex min-w-0 items-center justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span className="size-3 rounded-full" style={{ background: d.color }} aria-hidden="true" />
                {d.name}
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{d.value}</span>
            </li>
          ))}
          <li className="flex min-w-0 items-center justify-between gap-3 border-t border-border pt-3 text-sm text-muted-foreground">
            <span className="min-w-0">Total requirements</span>
            <span className="shrink-0 font-semibold tabular-nums text-foreground">{total}</span>
          </li>
        </ul>
      </div>
    </ChartCard>
  )
}

export function ClarityChart({ briefs }: { briefs: Brief[] }) {
  const data = briefs.map((b) => ({ name: b.id, title: b.title, clarity: clarityScore(b) }))
  return (
    <ChartCard title="Clarity score by brief" description="Confirmed scope and answered questions, weighted.">
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ left: -20, right: 8, top: 4 }}>
            <CartesianGrid vertical={false} stroke={COLORS.grid} />
            <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={12} tick={{ fill: 'var(--muted-foreground)' }} />
            <YAxis domain={[0, 100]} tickLine={false} axisLine={false} fontSize={12} tick={{ fill: 'var(--muted-foreground)' }} />
            <Tooltip
              {...tooltipStyle}
              cursor={{ fill: 'var(--muted)' }}
              formatter={(v: number) => [`${v}%`, 'Clarity']}
              labelFormatter={(_, p) => p?.[0]?.payload?.title ?? ''}
            />
            <Bar dataKey="clarity" radius={[8, 8, 0, 0]} maxBarSize={48}>
              {data.map((d) => (
                <Cell key={d.name} fill={d.clarity >= 80 ? COLORS.primary : d.clarity >= 60 ? COLORS.brand : COLORS.warning} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  )
}

export function ScopeTimelineChart({ briefs }: { briefs: Brief[] }) {
  const now = new Date()
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const end = new Date(now.getTime() - (7 - i) * 7 * 86400000)
    return { end, label: end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) }
  })
  const data = weeks.map(({ end, label }) => {
    const upTo = briefs.filter((b) => new Date(b.createdAt) <= end)
    const reqs = upTo.flatMap((b) => b.requirements)
    return {
      label,
      confirmed: reqs.filter((r) => r.status === 'confirmed').length,
      open: reqs.filter((r) => r.status !== 'confirmed').length,
    }
  })

  return (
    <ChartCard title="Scope captured over time" description="Cumulative requirements across all briefs, last 8 weeks." className="lg:col-span-2">
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ left: -20, right: 8, top: 4 }}>
            <defs>
              <linearGradient id="fillConfirmed" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={COLORS.brand} stopOpacity={0.35} />
                <stop offset="100%" stopColor={COLORS.brand} stopOpacity={0} />
              </linearGradient>
              <linearGradient id="fillOpen" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={COLORS.warning} stopOpacity={0.3} />
                <stop offset="100%" stopColor={COLORS.warning} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke={COLORS.grid} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} tick={{ fill: 'var(--muted-foreground)' }} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={12} tick={{ fill: 'var(--muted-foreground)' }} />
            <Tooltip {...tooltipStyle} />
            <Area type="monotone" dataKey="confirmed" name="Confirmed" stroke={COLORS.brand} strokeWidth={2.5} fill="url(#fillConfirmed)" />
            <Area type="monotone" dataKey="open" name="Unclear + missing" stroke={COLORS.warning} strokeWidth={2.5} fill="url(#fillOpen)" />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  )
}

export function DeliverableProgress({ briefs }: { briefs: Brief[] }) {
  return (
    <ChartCard title="Deliverable progress" description="Outputs checked off per brief.">
      <ul className="flex flex-col gap-5">
        {briefs.map((b) => {
          const done = b.deliverables.filter((d) => d.done).length
          const pct = b.deliverables.length ? Math.round((done / b.deliverables.length) * 100) : 0
          return (
            <li key={b.id}>
              <Link href={`/dashboard/briefs/${b.id}`} className="group block">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="truncate font-medium group-hover:text-primary">{b.title}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {done}/{b.deliverables.length}
                  </span>
                </div>
                <div
                  className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${b.title} deliverables`}
                >
                  <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${pct}%` }} />
                </div>
              </Link>
            </li>
          )
        })}
        {briefs.length === 0 && <li className="text-sm text-muted-foreground">No briefs yet.</li>}
      </ul>
    </ChartCard>
  )
}
