'use client'

import { useEffect, useMemo, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Activity, Calendar, CheckCircle2, Clock, Inbox, RefreshCw } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { Button, buttonVariants } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { useAuth } from '@/components/auth/auth-provider'
import { EASE_OUT } from '@/components/motion/primitives'
import {
  ApiRequestError,
  listFreelancerProjectRequests,
  listProjectProgress,
  PROJECT_REQUESTS_UPDATED_EVENT,
  type FreelancerProjectRequestListResponse,
  type ProjectProgressListResponse,
} from '@/lib/clarification-api'
import { cn } from '@/lib/utils'
import {
  AtAGlanceBlock,
  NeedsYouBlock,
  RowsSkeleton,
  ScaleProgressBar,
  SectionError,
} from './dashboard-shared'
import {
  buildFreelancerNeedsYou,
  dashboardGreeting,
  formatMoney,
  formatRelativeDate,
} from './priority'
import {
  FiveStepIndicator,
  mapStatusToStageIndex,
  ProjectsByStageChart,
  WORKFLOW_STAGES,
  type StageDatum,
} from './stage-indicator'

export function FreelancerOverview() {
  const { user, refreshSession } = useAuth()
  const prefersReducedMotion = useReducedMotion()

  const [requestsResult, setRequestsResult] =
    useState<FreelancerProjectRequestListResponse | null>(null)
  const [requestsLoading, setRequestsLoading] = useState(true)
  const [requestsError, setRequestsError] = useState('')

  const [progressResult, setProgressResult] = useState<ProjectProgressListResponse | null>(null)
  const [progressLoading, setProgressLoading] = useState(true)
  const [progressError, setProgressError] = useState('')

  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let active = true
    const load = () => {
      setRequestsLoading(true)
      setRequestsError('')
      listFreelancerProjectRequests()
        .then((res) => {
          if (active) setRequestsResult(res)
        })
        .catch((cause) => {
          if (!active) return
          if (cause instanceof ApiRequestError && cause.status === 401) {
            void refreshSession()
            return
          }
          setRequestsError(
            cause instanceof Error ? cause.message : 'Project requests could not be loaded.',
          )
        })
        .finally(() => {
          if (active) setRequestsLoading(false)
        })
    }
    load()
    window.addEventListener(PROJECT_REQUESTS_UPDATED_EVENT, load)
    return () => {
      active = false
      window.removeEventListener(PROJECT_REQUESTS_UPDATED_EVENT, load)
    }
  }, [reloadTick, refreshSession])

  useEffect(() => {
    let active = true
    setProgressLoading(true)
    setProgressError('')
    listProjectProgress({ page: 1, page_size: 50 })
      .then((res) => {
        if (active) setProgressResult(res)
      })
      .catch((cause) => {
        if (!active) return
        if (cause instanceof ApiRequestError && cause.status === 401) {
          void refreshSession()
          return
        }
        setProgressError(
          cause instanceof Error ? cause.message : 'Assigned projects could not be loaded.',
        )
      })
      .finally(() => {
        if (active) setProgressLoading(false)
      })
    return () => {
      active = false
    }
  }, [reloadTick, refreshSession])

  const now = useMemo(() => new Date(), [reloadTick])
  const requests = requestsResult?.items ?? []
  const progressItems = progressResult?.items ?? []

  const needsYou = useMemo(
    () => buildFreelancerNeedsYou(requests, progressItems, now),
    [requests, progressItems, now],
  )

  const openRequestsCount =
    (requestsResult?.pending_count ?? 0) + (requestsResult?.negotiating_count ?? 0)

  const nextDeadlineItem = useMemo(() => {
    const withDeadline = progressItems
      .filter((item) => item.next_deadline && item.status !== 'COMPLETED' && item.status !== 'CANCELLED')
      .sort(
        (a, b) =>
          new Date(a.next_deadline!).getTime() - new Date(b.next_deadline!).getTime(),
      )
    return withDeadline[0] ?? null
  }, [progressItems])

  const stageData = useMemo<StageDatum[]>(() => {
    const counts = [0, 0, 0, 0, 0]
    for (const r of requests) {
      const idx = mapStatusToStageIndex(r.status)
      if (idx !== null) counts[idx] += 1
    }
    for (const p of progressItems) {
      const idx = mapStatusToStageIndex(p.status)
      if (idx !== null) counts[idx] += 1
    }
    return WORKFLOW_STAGES.map((stage, idx) => ({ stage, count: counts[idx] }))
  }, [requests, progressItems])

  const firstName = user?.full_name?.trim().split(/\s+/)[0] || 'there'
  const summaryLine =
    openRequestsCount > 0
      ? `${openRequestsCount} ${openRequestsCount === 1 ? 'request is' : 'requests are'} waiting for your reply`
      : needsYou.length > 0
        ? `${needsYou.length} ${needsYou.length === 1 ? 'item needs' : 'items need'} your attention`
        : 'All requests and deadlines are up to date'

  const enterProps = (delay: number) =>
    prefersReducedMotion
      ? {}
      : {
          initial: { opacity: 0, y: 8 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.32, delay, ease: EASE_OUT },
        }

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
            disabled={requestsLoading || progressLoading}
            aria-label="Refresh overview"
          >
            <RefreshCw
              className={cn('size-4', (requestsLoading || progressLoading) && 'animate-spin')}
              aria-hidden="true"
            />
            Refresh
          </Button>
          <Link
            href="/dashboard/availability"
            className={cn(buttonVariants({ variant: 'default' }), 'w-full sm:w-auto')}
          >
            Manage availability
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
            loading={
              (requestsLoading && !requestsResult) || (progressLoading && !progressResult)
            }
            error={requestsError || progressError || undefined}
            onRetry={() => setReloadTick((tick) => tick + 1)}
            emptyActionLabel="View assigned projects"
            emptyActionHref="/dashboard/assigned"
            seeAllHref="/dashboard/project-requests"
          />
        </div>

        <div className="lg:col-span-4">
          <AtAGlanceBlock
            loading={(requestsLoading && !requestsResult) || (progressLoading && !progressResult)}
            items={[
              {
                label: 'Active projects',
                value: progressResult ? progressResult.total : '—',
                note: 'In execution',
                href: '/dashboard/project-progress',
                icon: Activity,
              },
              {
                label: 'Open requests',
                value: requestsResult ? openRequestsCount : '—',
                note: 'Pending & negotiating',
                href: '/dashboard/project-requests',
                icon: Inbox,
              },
              {
                label: 'Next deadline',
                value: nextDeadlineItem
                  ? formatRelativeDate(nextDeadlineItem.next_deadline, now, 'Due')
                  : 'None',
                note: nextDeadlineItem?.project_title,
                href: nextDeadlineItem
                  ? `/dashboard/project-progress/${encodeURIComponent(nextDeadlineItem.session_id)}`
                  : '/dashboard/project-progress',
                icon: Calendar,
              },
            ]}
          />
        </div>
      </motion.div>

      {/* Projects by stage chart (hidden when empty) */}
      {!requestsLoading && !progressLoading && (
        <ProjectsByStageChart data={stageData} title="Projects by stage" />
      )}

      {/* Delivery Timeline */}
      <motion.section
        {...enterProps(0.08)}
        aria-labelledby="delivery-timeline-heading"
        className="rounded-2xl border border-border bg-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-3">
          <h2 id="delivery-timeline-heading" className="text-lg font-semibold text-foreground">
            Delivery timeline
          </h2>
          <Link
            href="/dashboard/project-progress"
            className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            Open progress
          </Link>
        </div>

        {progressError && (
          <div className="mt-4">
            <SectionError
              message={progressError}
              onRetry={() => setReloadTick((tick) => tick + 1)}
            />
          </div>
        )}

        {progressLoading && !progressResult ? (
          <RowsSkeleton count={2} />
        ) : progressItems.length === 0 ? (
          <Empty className="border-0 py-8">
            <img
              src="/images/illustrations/stage-scope.svg"
              alt=""
              width={140}
              height={88}
              className="mx-auto h-auto w-36"
            />
            <EmptyHeader>
              <EmptyTitle>No active timelines yet</EmptyTitle>
              <EmptyDescription>
                Accept a project request and start execution to see delivery phases here.
              </EmptyDescription>
            </EmptyHeader>
            <Link href="/dashboard/project-requests" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              View requests
            </Link>
          </Empty>
        ) : (
          <ul className="divide-y divide-border">
            {progressItems.map((item) => {
              const stageIdx = mapStatusToStageIndex(item.status)
              return (
                <li
                  key={item.execution_id}
                  className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold text-foreground">
                      {item.project_title}
                    </p>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {item.current_active_phase || 'Phase planning'}
                      {' · '}
                      <span className="tabular-nums">
                        {formatRelativeDate(item.next_deadline, now, 'Due')}
                      </span>
                    </p>
                    <div className="mt-2 flex items-center gap-3">
                      <ScaleProgressBar
                        value={item.total_progress}
                        label={`Delivery progress for ${item.project_title}`}
                        className="max-w-xs"
                      />
                      <span className="tabular-nums text-xs font-semibold text-foreground">
                        {Math.round(item.total_progress)}%
                      </span>
                    </div>
                    {stageIdx !== null && (
                      <div className="mt-2">
                        <FiveStepIndicator stageIndex={stageIdx} />
                      </div>
                    )}
                  </div>

                  <Link
                    href={`/dashboard/project-progress/${encodeURIComponent(item.session_id)}`}
                    className={cn(
                      buttonVariants({ variant: 'outline', size: 'sm' }),
                      'min-h-11 w-full shrink-0 sm:min-h-9 sm:w-auto',
                    )}
                  >
                    Open timeline
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </motion.section>

      {/* Assigned Projects */}
      <motion.section
        {...enterProps(0.12)}
        aria-labelledby="assigned-projects-heading"
        className="rounded-2xl border border-border bg-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-3">
          <h2 id="assigned-projects-heading" className="text-lg font-semibold text-foreground">
            Assigned projects
          </h2>
          <Link
            href="/dashboard/assigned"
            className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            View all
          </Link>
        </div>

        {progressError && (
          <div className="mt-4">
            <SectionError
              message={progressError}
              onRetry={() => setReloadTick((tick) => tick + 1)}
            />
          </div>
        )}

        {progressLoading && !progressResult ? (
          <RowsSkeleton count={2} />
        ) : progressItems.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">
            No assigned projects in execution yet. Accepted requests appear here once started.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {progressItems.map((item) => (
              <li
                key={`assigned-${item.execution_id}`}
                className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold text-foreground">
                    {item.project_title}
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {item.client_name || 'Client'}
                    {item.next_payment_amount != null && (
                      <>
                        {' · '}
                        <span className="tabular-nums text-foreground">
                          {formatMoney(item.next_payment_amount, item.next_payment_currency)}
                        </span>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-foreground">
                    {item.status === 'COMPLETED' ? (
                      <CheckCircle2 className="size-3.5 text-brand" aria-hidden="true" />
                    ) : (
                      <Clock className="size-3.5 text-primary" aria-hidden="true" />
                    )}
                    {item.status.replace('_', ' ')}
                  </span>
                  <Link
                    href={`/dashboard/project-progress/${encodeURIComponent(item.session_id)}`}
                    className={cn(
                      buttonVariants({ variant: 'outline', size: 'sm' }),
                      'min-h-11 w-full sm:min-h-9 sm:w-auto',
                    )}
                  >
                    Open
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </motion.section>
    </div>
  )
}
