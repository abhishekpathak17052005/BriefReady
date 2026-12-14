'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Calendar,
  CreditCard,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { useAuth } from '@/components/auth/auth-provider'
import {
  ApiRequestError,
  listProjectProgress,
  type ProjectExecutionSummary,
} from '@/lib/clarification-api'

const STATUS_FILTERS = [
  { key: 'ALL', label: 'All Active' },
  { key: 'IN_PROGRESS', label: 'In Progress' },
  { key: 'UNDER_REVIEW', label: 'Awaiting Review' },
  { key: 'BLOCKED', label: 'Blocked' },
  { key: 'NEARING_DEADLINE', label: 'Nearing Deadline' },
  { key: 'COMPLETED', label: 'Completed' },
] as const

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'COMPLETED':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800'
    case 'UNDER_REVIEW':
      return 'border-sky-200 bg-sky-50 text-sky-900'
    case 'BLOCKED':
    case 'DISPUTED':
      return 'border-rose-200 bg-rose-50 text-rose-800'
    case 'IN_PROGRESS':
    case 'ACTIVE':
      return 'border-amber-200 bg-amber-50 text-amber-900'
    default:
      return 'border-slate-200 bg-slate-50 text-slate-700'
  }
}

export function ProjectProgressOverview() {
  const { user } = useAuth()
  const role = user?.role ?? 'CLIENT'

  const [items, setItems] = useState<ProjectExecutionSummary[]>([])
  const [total, setTotal] = useState(0)
  const [statusFilter, setStatusFilter] = useState<string>('ALL')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadProjects = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await listProjectProgress({
        status: statusFilter,
        search: search.trim() || undefined,
      })
      setItems(res.items)
      setTotal(res.total)
    } catch (cause) {
      if (cause instanceof ApiRequestError && cause.status === 404) {
        setError('Project Progress could not be reached on the active backend (404 Not Found). If a backend deploy or local server restart is in progress, wait a moment and retry.')
      } else {
        setError(cause instanceof Error ? cause.message : 'Unable to load active projects.')
      }
    } finally {
      setLoading(false)
    }
  }, [search, statusFilter])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadProjects()
    }, 180)
    return () => window.clearTimeout(timer)
  }, [loadProjects])

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      <div className="rounded-2xl border border-emerald-900/10 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-emerald-700">
              {role === 'FREELANCER' ? 'FREELANCER DELIVERY WORKSPACE' : 'CLIENT EXECUTION WORKSPACE'}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-neutral-900">
              Project Progress
            </h1>
            <p className="mt-1 text-sm text-neutral-600">
              Track executed projects, phase-wise delivery, milestone approvals, chat, and milestone payments in one place.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900">
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            {total} {total === 1 ? 'Project' : 'Projects'}
          </span>
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {STATUS_FILTERS.map((f) => {
              const active = statusFilter === f.key
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setStatusFilter(f.key)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-emerald-800 text-white'
                      : 'border border-neutral-200 bg-neutral-50 text-neutral-700 hover:bg-neutral-100'
                  }`}
                >
                  {f.label}
                </button>
              )
            })}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search project or collaborator..."
              className="w-full rounded-xl border border-neutral-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-emerald-600"
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-3 rounded-2xl border border-neutral-200 bg-white p-8 text-sm text-neutral-600">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-700" />
          Loading executed project workspaces...
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-rose-200 bg-rose-50/70 p-8 text-center"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-100 text-rose-700">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="max-w-lg space-y-1">
            <h2 className="text-sm font-semibold text-rose-950">Unable to load Project Progress</h2>
            <p className="text-xs leading-relaxed text-rose-800">{error}</p>
          </div>
          <button
            type="button"
            onClick={() => void loadProjects()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-900 shadow-xs transition hover:bg-rose-50"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-10 text-center">
          <Activity className="mx-auto h-8 w-8 text-neutral-400" />
          <h2 className="mt-3 text-base font-semibold text-neutral-900">
            No active projects in Project Progress yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-neutral-600">
            Projects automatically appear here once both the client and freelancer sign and verify the official Project Services Agreement.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {items.map((item) => {
            const counterpartLabel = role === 'FREELANCER' ? 'Client' : 'Freelancer'
            const counterpartName = role === 'FREELANCER'
              ? item.client_name || 'Client'
              : item.freelancer_name || 'Assigned Freelancer'

            return (
              <article
                key={item.execution_id}
                className="flex flex-col justify-between rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-sm transition hover:border-emerald-700/30"
              >
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                        {item.agreement_reference || item.execution_id} · {counterpartLabel}: {counterpartName}
                      </p>
                      <h2 className="mt-1 text-base font-bold text-neutral-900">
                        {item.project_title}
                      </h2>
                    </div>
                    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(item.status)}`}>
                      {item.status.replaceAll('_', ' ')}
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs text-neutral-600">
                      <span>Overall Progress ({item.completed_phases} of {item.total_phases} phases)</span>
                      <span className="font-semibold text-neutral-900">{item.total_progress}%</span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-neutral-100">
                      <div
                        className="h-full rounded-full bg-emerald-700 transition-all"
                        style={{ width: `${item.total_progress}%` }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="rounded-xl border border-neutral-100 bg-neutral-50/70 p-2.5">
                      <p className="text-[11px] text-neutral-500">Active Phase</p>
                      <p className="mt-0.5 truncate font-semibold text-neutral-900">
                        {item.current_active_phase || 'All phases completed'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-neutral-100 bg-neutral-50/70 p-2.5">
                      <p className="text-[11px] text-neutral-500">Next Deadline</p>
                      <p className="mt-0.5 flex items-center gap-1 font-semibold text-neutral-900">
                        <Calendar className="h-3.5 w-3.5 text-emerald-700" />
                        {item.next_deadline || 'Not scheduled'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-neutral-100 bg-neutral-50/70 p-2.5">
                      <p className="text-[11px] text-neutral-500">Next Payment Milestone</p>
                      <p className="mt-0.5 truncate font-semibold text-neutral-900">
                        {item.next_payment_milestone
                          ? `${item.next_payment_milestone}${item.next_payment_amount ? ` (${item.next_payment_currency || 'INR'} ${item.next_payment_amount.toLocaleString()})` : ''}`
                          : 'Settled'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-neutral-100 bg-neutral-50/70 p-2.5">
                      <p className="text-[11px] text-neutral-500">Payment Status</p>
                      <p className="mt-0.5 flex items-center gap-1 font-semibold text-neutral-900">
                        <CreditCard className="h-3.5 w-3.5 text-emerald-700" />
                        {item.payment_status.replaceAll('_', ' ')}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-neutral-100 pt-3.5">
                  <div className="flex items-center gap-3 text-xs text-neutral-500">
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="h-3.5 w-3.5" />
                      {item.unread_chat_count} unread
                    </span>
                    <span>Updated {new Date(item.last_activity_at).toLocaleDateString()}</span>
                  </div>
                  <Link
                    href={`/dashboard/project-progress/${encodeURIComponent(item.session_id)}`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-900"
                  >
                    Open Project Workspace
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
