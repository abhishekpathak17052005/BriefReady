import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { cn } from '@/lib/utils'

export const WORKFLOW_STAGES = ['Scope', 'Match', 'Propose', 'Sign', 'Deliver'] as const
export type StageName = (typeof WORKFLOW_STAGES)[number]

/**
 * Maps a real backend workflow/project status to a 0-based stage index (0..4).
 * Returns null if the status has no clear mapping.
 */
export function mapStatusToStageIndex(status: string | null | undefined): number | null {
  if (!status) return null
  const s = status.toUpperCase()
  if (s === 'IN_PROGRESS' || s === 'DRAFT' || s === 'CLARIFYING') return 0
  if (s === 'COMPLETE' || s === 'BRIEF_READY' || s === 'FEASIBILITY_READY') return 1
  if (s === 'PENDING' || s === 'NEGOTIATING' || s === 'COUNTER_OFFER' || s === 'SUBMITTED') return 2
  if (
    s === 'READY_FOR_AGREEMENT' ||
    s === 'AGREEMENT_DRAFT' ||
    s === 'AWAITING_SIGNATURES' ||
    s === 'PENDING_SIGNATURE' ||
    s === 'ACCEPTED'
  ) {
    return 3
  }
  if (
    s === 'EXECUTED' ||
    s === 'FULLY_EXECUTED' ||
    s === 'ACTIVE' ||
    s === 'UNDER_REVIEW' ||
    s === 'COMPLETED'
  ) {
    return 4
  }
  return null
}

export function FiveStepIndicator({
  stageIndex,
  label,
}: {
  stageIndex: number
  label?: string
}) {
  return (
    <div
      className="flex items-center gap-1"
      aria-label={label ?? `Stage ${stageIndex + 1} of 5: ${WORKFLOW_STAGES[stageIndex]}`}
    >
      {WORKFLOW_STAGES.map((stage, idx) => {
        const done = idx < stageIndex
        const current = idx === stageIndex
        return (
          <span
            key={stage}
            title={stage}
            className={cn(
              'h-1.5 w-6 rounded-full transition-colors duration-200',
              done && 'bg-primary',
              current && 'bg-brand',
              !done && !current && 'bg-muted',
            )}
          />
        )
      })}
      <span className="ml-1.5 text-[11px] font-medium text-muted-foreground">
        {WORKFLOW_STAGES[stageIndex]}
      </span>
    </div>
  )
}

export interface StageDatum {
  stage: StageName
  count: number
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

export function ProjectsByStageChart({
  data,
  title = 'Projects by stage',
}: {
  data: StageDatum[]
  title?: string
}) {
  const total = data.reduce((sum, d) => sum + d.count, 0)
  if (total === 0) return null

  const summary = data
    .filter((d) => d.count > 0)
    .map((d) => `${d.stage}: ${d.count}`)
    .join(', ')

  return (
    <section
      aria-label={title}
      className="rounded-2xl border border-border bg-card p-5 sm:p-6"
    >
      <div className="flex items-baseline justify-between gap-2 border-b border-border pb-3">
        <h2 className="text-lg font-semibold text-foreground">{title}</h2>
        <span className="tabular-nums text-xs font-semibold text-muted-foreground">
          {total} total
        </span>
      </div>
      <p className="sr-only">
        {title}. {summary}.
      </p>
      <div className="mt-4 h-52 w-full" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} strokeDasharray="3 3" />
            <XAxis
              dataKey="stage"
              tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              allowDecimals={false}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip {...tooltipStyle} cursor={{ fill: 'var(--muted)', opacity: 0.4 }} />
            <Bar dataKey="count" radius={[8, 8, 0, 0]} maxBarSize={44}>
              {data.map((entry, idx) => (
                <Cell
                  key={entry.stage}
                  fill={`var(--chart-${idx + 1})`}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}
