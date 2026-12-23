'use client'

import { useEffect, useMemo, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileSignature,
  FolderKanban,
  RefreshCw,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { Button, buttonVariants } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { useAuth } from '@/components/auth/auth-provider'
import { EASE_OUT } from '@/components/motion/primitives'
import {
  ApiRequestError,
  listClarificationSessions,
  listClientProposals,
  PROJECT_REQUESTS_UPDATED_EVENT,
  type ClientProposalSummaryItem,
  type ProjectListResponse,
} from '@/lib/clarification-api'
import { formatWorkflowStatusBadge, getClientProposalResumeTarget } from '@/lib/proposal-resume'
import { useAppState } from '@/lib/store'
import { cn } from '@/lib/utils'
import {
  AtAGlanceBlock,
  NeedsYouBlock,
  RowsSkeleton,
  ScaleProgressBar,
  SectionError,
} from './dashboard-shared'
import {
  buildClientNeedsYou,
  dashboardGreeting,
  formatMoney,
  formatRelativeDate,
  isWithinPeriod,
} from './priority'
import {
  FiveStepIndicator,
  mapStatusToStageIndex,
  ProjectsByStageChart,
  WORKFLOW_STAGES,
  type StageDatum,
} from './stage-indicator'

function ProposalStageIcon({ tone }: { tone: string }) {
  if (tone === 'emerald') return <CheckCircle2 className="size-3.5 text-brand" aria-hidden="true" />
  if (tone === 'amber') return <Clock className="size-3.5 text-warning" aria-hidden="true" />
  if (tone === 'rose') return <AlertCircle className="size-3.5 text-destructive" aria-hidden="true" />
  return <FileSignature className="size-3.5 text-primary" aria-hidden="true" />
}

export function ClientOverview() {
  const { user, refreshSession } = useAuth()
  const { period } = useAppState()
  const prefersReducedMotion = useReducedMotion()

  const [projectsResult, setProjectsResult] = useState<ProjectListResponse | null>(null)
  const [projectsLoading, setProjectsLoading] = useState(true)
  const [projectsError, setProjectsError] = useState('')

  const [proposals, setProposals] = useState<ClientProposalSummaryItem[]>([])
  const [proposalsLoaded, setProposalsLoaded] = useState(false)
  const [proposalsLoading, setProposalsLoading] = useState(true)
  const [proposalsError, setProposalsError] = useState('')

  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let active = true
    setProjectsLoading(true)
    setProjectsError('')
    listClarificationSessions({ offset: 0, limit: 100 })
      .then((page) => {
        if (active) setProjectsResult(page)
      })
      .catch((cause) => {
        if (!active) return
        if (cause instanceof ApiRequestError && cause.status === 401) {
          void refreshSession()
          return
        }
        setProjectsError(cause instanceof Error ? cause.message : 'Projects could not be loaded.')
      })
      .finally(() => {
        if (active) setProjectsLoading(false)
      })
    return () => {
      active = false
    }
  }, [reloadTick, refreshSession])

  useEffect(() => {
    let active = true
    const loadProposals = () => {
      setProposalsLoading(true)
      setProposalsError('')
      listClientProposals()
        .then((res) => {
          if (active) {
            setProposals(res.items)
            setProposalsLoaded(true)
          }
        })
        .catch((cause) => {
          if (!active) return
          if (cause instanceof ApiRequestError && cause.status === 401) {
            void refreshSession()
            return
          }
          setProposalsError(
            cause instanceof Error ? cause.message : 'Proposals could not be loaded.',
          )
        })
        .finally(() => {
          if (active) setProposalsLoading(false)
        })
    }

    loadProposals()
    window.addEventListener(PROJECT_REQUESTS_UPDATED_EVENT, loadProposals)
    return () => {
      active = false
      window.removeEventListener(PROJECT_REQUESTS_UPDATED_EVENT, loadProposals)
    }
  }, [reloadTick, refreshSession])

  const now = useMemo(() => new Date(), [reloadTick])
  const allProjects = projectsResult?.items ?? []
  const isPartial = (projectsResult?.total ?? 0) > allProjects.length

  const needsYou = useMemo(
    () => buildClientNeedsYou(proposals, allProjects, now),
    [proposals, allProjects, now],
  )

  const filteredProposals = useMemo(
    () => proposals.filter((item) => isWithinPeriod(item.last_activity_at || item.updated_at, period, now)),
    [proposals, period, now],
  )

  const filteredProjects = useMemo(
    () => allProjects.filter((item) => isWithinPeriod(item.updated_at || item.created_at, period, now)),
    [allProjects, period, now],
  )

  const activeCount = allProjects.filter((p) => p.status !== 'complete').length
  const briefsCount = allProjects.filter((p) => p.has_brief).length
  const unansweredCount = allProjects.reduce(
    (sum, p) => sum + Math.max(0, p.progress.total_questions - p.progress.answered_questions),
    0,
  )

  const stageData = useMemo<StageDatum[]>(() => {
    const counts = [0, 0, 0, 0, 0]
    for (const p of allProjects) {
      const idx = mapStatusToStageIndex(p.has_brief ? 'BRIEF_READY' : p.status)
      if (idx !== null) counts[idx] += 1
    }
    for (const prop of proposals) {
      const idx = mapStatusToStageIndex(prop.workflow_status || prop.status)
      if (idx !== null) counts[idx] += 1
    }
    return WORKFLOW_STAGES.map((stage, idx) => ({ stage, count: counts[idx] }))
  }, [allProjects, proposals])

  const firstName = user?.full_name?.trim().split(/\s+/)[0] || 'there'
  const summaryLine =
    needsYou.length > 0
      ? unansweredCount > 0
        ? `${unansweredCount} ${unansweredCount === 1 ? 'question needs' : 'questions need'} your answer`
        : `${needsYou.length} ${needsYou.length === 1 ? 'item needs' : 'items need'} your attention`
      : 'Everything is up to date across your workspace'

  const enterProps = (delay: number) =>
    prefersReducedMotion
      ? {}
      : {
          initial: { opacity: 0, y: 8 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.32, delay, ease: EASE_OUT },
        }

  const periodLabel =
    period === 'this-month' ? 'this month' : period === 'last-30' ? 'in the last 30 days' : 'all time'

  return (
    <div className="flex w-full flex-col gap-6 pb-8">
      {/* Plain Swiss Header */}
      <motion.header
        {...enterProps(0)}
        className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between"
      >
        <div className="min-w-0">
          <h1
            className="font-semibold text-foreground"
            style={{ fontSize: 'clamp(1.65rem, 2.8vw, 2.25rem)', lineHeight: 1.15 }}
          >
            {dashboardGreeting(now)}, {firstName}
          </h1>
          <p className="mt-1 text-[15px] text-muted-foreground">{summaryLine}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setReloadTick((tick) => tick + 1)}
            disabled={projectsLoading || proposalsLoading}
            aria-label="Refresh overview"
          >
            <RefreshCw
              className={cn('size-4', (projectsLoading || proposalsLoading) && 'animate-spin')}
              aria-hidden="true"
            />
            Refresh
          </Button>
          <Link
            href="/dashboard/new"
            className={cn(buttonVariants({ variant: 'default' }), 'w-full sm:w-auto')}
          >
            Create project
          </Link>
        </div>
      </motion.header>

      {/* 12-column Priority Grid */}
      <motion.div
        {...enterProps(0.04)}
        className="grid grid-cols-1 gap-6 lg:grid-cols-12"
      >
        <div className="lg:col-span-8">
          <NeedsYouBlock
            items={needsYou}
            loading={(projectsLoading && !projectsResult) || (proposalsLoading && !proposalsLoaded)}
            error={projectsError || proposalsError || undefined}
            onRetry={() => setReloadTick((tick) => tick + 1)}
            emptyActionLabel="Create project"
            emptyActionHref="/dashboard/new"
            seeAllHref="/dashboard/projects"
          />
        </div>

        <div className="lg:col-span-4">
          <AtAGlanceBlock
            loading={projectsLoading && !projectsResult}
            items={[
              {
                label: 'Active',
                value: projectsResult ? activeCount : '—',
                note: isPartial ? `In latest ${allProjects.length} projects` : 'In progress',
                href: '/dashboard/projects',
                icon: Activity,
              },
              {
                label: 'Briefs ready',
                value: projectsResult ? briefsCount : '—',
                note: isPartial ? `In latest ${allProjects.length} projects` : 'Structured scope ready',
                href: '/dashboard/briefs',
                icon: FileCheck2,
              },
              {
                label: 'Projects',
                value: projectsResult ? projectsResult.total : '—',
                note: isPartial && projectsResult ? `Showing latest ${allProjects.length} of ${projectsResult.total}` : 'Total accessible',
                href: '/dashboard/projects',
                icon: FolderKanban,
              },
            ]}
          />
        </div>
      </motion.div>

      {/* Projects by stage chart (hidden when empty) */}
      {!projectsLoading && !proposalsLoading && (
        <ProjectsByStageChart data={stageData} title="Projects by stage" />
      )}

      {/* Proposals and Agreements */}
      <motion.section
        {...enterProps(0.08)}
        aria-labelledby="proposals-heading"
        className="rounded-2xl border border-border bg-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-3">
          <div>
            <h2 id="proposals-heading" className="text-lg font-semibold text-foreground">
              Proposals and agreements
            </h2>
            <p className="text-xs text-muted-foreground">Showing activity for {periodLabel}</p>
          </div>
          <Link
            href="/dashboard/find-freelancers"
            className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            Find freelancers
          </Link>
        </div>

        {proposalsError && (
          <div className="mt-4">
            <SectionError
              message={proposalsError}
              onRetry={() => setReloadTick((tick) => tick + 1)}
            />
          </div>
        )}

        {proposalsLoading && !proposalsLoaded ? (
          <RowsSkeleton count={2} />
        ) : filteredProposals.length === 0 ? (
          <Empty className="border-0 py-8">
            <img
              src="/images/illustrations/stage-propose.svg"
              alt=""
              width={140}
              height={88}
              className="mx-auto h-auto w-36"
            />
            <EmptyHeader>
              <EmptyTitle>No proposals yet</EmptyTitle>
              <EmptyDescription>
                {periodLabel === 'all time'
                  ? 'Select a freelancer on a scoped project to send your first proposal.'
                  : `No proposals or agreements were updated ${periodLabel}.`}
              </EmptyDescription>
            </EmptyHeader>
            <Link href="/dashboard/find-freelancers" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              Find freelancers
            </Link>
          </Empty>
        ) : (
          <ul className="divide-y divide-border">
            {filteredProposals.map((item) => {
              const badge = formatWorkflowStatusBadge(item.workflow_status)
              const resume = getClientProposalResumeTarget(item)
              const stageIdx = mapStatusToStageIndex(item.workflow_status || item.status)
              return (
                <li
                  key={item.request_id}
                  className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold text-foreground">
                      {item.project_title}
                    </p>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {item.freelancer_name || 'Freelancer'}
                      {' · '}
                      <span className="tabular-nums text-foreground">
                        {formatMoney(item.latest_budget, item.latest_currency)}
                      </span>
                      {' · '}
                      <span className="tabular-nums">
                        {formatRelativeDate(item.latest_completion_date || item.last_activity_at, now, item.latest_completion_date ? 'Due' : 'Updated')}
                      </span>
                    </p>
                    {stageIdx !== null && (
                      <div className="mt-2">
                        <FiveStepIndicator stageIndex={stageIdx} />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-foreground">
                      <ProposalStageIcon tone={badge.tone} />
                      {badge.label}
                    </span>
                    <Link
                      href={resume.path}
                      className={cn(
                        buttonVariants({ variant: 'outline', size: 'sm' }),
                        'min-h-11 w-full sm:min-h-9 sm:w-auto',
                      )}
                    >
                      {resume.label}
                    </Link>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </motion.section>

      {/* Recent Projects */}
      <motion.section
        {...enterProps(0.12)}
        aria-labelledby="recent-projects-heading"
        className="rounded-2xl border border-border bg-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-3">
          <div>
            <h2 id="recent-projects-heading" className="text-lg font-semibold text-foreground">
              Recent projects
            </h2>
            <p className="text-xs text-muted-foreground">
              {isPartial
                ? `Latest ${allProjects.length} of ${projectsResult?.total} projects · filtered by ${periodLabel}`
                : `Filtered by ${periodLabel}`}
            </p>
          </div>
          <Link
            href="/dashboard/projects"
            className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            View all
          </Link>
        </div>

        {projectsError && (
          <div className="mt-4">
            <SectionError
              message={projectsError}
              onRetry={() => setReloadTick((tick) => tick + 1)}
            />
          </div>
        )}

        {projectsLoading && !projectsResult ? (
          <RowsSkeleton count={3} />
        ) : filteredProjects.length === 0 ? (
          <Empty className="border-0 py-8">
            <img
              src="/images/illustrations/stage-scope.svg"
              alt=""
              width={140}
              height={88}
              className="mx-auto h-auto w-36"
            />
            <EmptyHeader>
              <EmptyTitle>No projects yet</EmptyTitle>
              <EmptyDescription>
                {periodLabel === 'all time'
                  ? 'Start a new project to turn a client request into a structured brief.'
                  : `No projects were updated ${periodLabel}.`}
              </EmptyDescription>
            </EmptyHeader>
            <Link href="/dashboard/new" className={buttonVariants({ variant: 'default', size: 'sm' })}>
              Create project
            </Link>
          </Empty>
        ) : (
          <ul className="divide-y divide-border">
            {filteredProjects.slice(0, 6).map((project) => {
              const total = project.progress.total_questions
              const answered = project.progress.answered_questions
              const pct = total > 0 ? Math.round((answered / total) * 100) : 0
              const stageIdx = mapStatusToStageIndex(project.has_brief ? 'BRIEF_READY' : project.status)
              return (
                <li
                  key={project.session_id}
                  className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 text-[15px] font-semibold text-foreground">
                      {project.original_request}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <ScaleProgressBar
                        value={pct}
                        label={`Clarification progress for ${project.original_request}`}
                        className="max-w-xs"
                      />
                      <span className="tabular-nums text-xs text-muted-foreground">
                        {answered}/{total} answered
                      </span>
                      <span className="tabular-nums text-xs text-muted-foreground">
                        {formatRelativeDate(project.updated_at, now, 'Updated')}
                      </span>
                    </div>
                    {stageIdx !== null && (
                      <div className="mt-2">
                        <FiveStepIndicator stageIndex={stageIdx} />
                      </div>
                    )}
                  </div>

                  <Link
                    href={`/dashboard/clarification-sessions/${encodeURIComponent(project.session_id)}`}
                    className={cn(
                      buttonVariants({ variant: 'outline', size: 'sm' }),
                      'min-h-11 w-full shrink-0 sm:min-h-9 sm:w-auto',
                    )}
                  >
                    Open
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </motion.section>
    </div>
  )
}
