import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  FolderKanban,
  Hourglass,
  Loader2,
  MessageSquareCheck,
  MoreVertical,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { Button, buttonVariants } from '@/components/ui/button'
import { StatefulButton } from '@/components/ui/button-stateful'
import { EASE_OUT, SkeletonGlassCard, staggerContainer, staggerItem } from '@/components/motion/primitives'
import { KpiCard, type KpiCardProps } from '@/components/app/kpi-card'
import { ClientOverview } from '@/components/app/dashboard/client-overview'
import { FreelancerOverview } from '@/components/app/dashboard/freelancer-overview'
import { useAuth } from '@/components/auth/auth-provider'
import {
  AdminUserDirectoryPanel,
  LegacyOwnerAdoptionControl,
} from '@/components/app/admin-console'
import {
  ApiRequestError,
  deleteClarificationSession,
  listClarificationSessions,
  listClientProposals,
  getClarificationSession,
  getClarificationBrief,
  getSessionFeasibility,
  getSessionCostProposal,
  getProjectAssignments,
  PROJECT_REQUESTS_UPDATED_EVENT,
  type AdminUserItem,
  type ClientProposalSummaryItem,
  type ProjectListItem,
  type ProjectListResponse,
} from '@/lib/clarification-api'
import type { AuthRole } from '@/lib/auth-api'
import { projectEmptyState } from '@/lib/project-empty-state'
import { formatWorkflowStatusBadge, getClientProposalResumeTarget } from '@/lib/proposal-resume'
import { clearMyProjectsReturn, rememberMyProjectsReturn } from '@/lib/project-navigation'

const PAGE_SIZE = 20

function dashboardGreeting(date: Date): string {
  const hour = date.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

function ProjectCard({
  project,
  showLegacyAdoption = false,
  activeClients = [],
  onAdopted,
  onOpen,
  onRequestDelete,
  opening = false,
}: {
  project: ProjectListItem
  showLegacyAdoption?: boolean
  activeClients?: AdminUserItem[]
  onAdopted?: () => void
  onOpen?: () => void
  onRequestDelete?: () => void
  opening?: boolean
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const updated = new Date(project.updated_at).toLocaleDateString()
  return (
    <article
      className="relative rounded-2xl border border-border bg-card p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">Updated {updated}</span>
        <div className="flex items-center gap-1.5">
          <span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold capitalize text-primary">{project.status.replace('_', ' ')}</span>
          {onRequestDelete && (
            <div className="relative">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Actions for project ${project.original_request}`}
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
                className="text-muted-foreground"
              >
                <MoreVertical className="h-4 w-4" aria-hidden="true" />
              </Button>
              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-8 z-20 w-44 rounded-xl border bg-card p-1.5 shadow-lg"
                >
                  {onOpen && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false)
                        onOpen()
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-muted"
                    >
                      Open Project
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false)
                      onRequestDelete()
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-destructive hover:bg-destructive-soft"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Delete Project
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <h2 className="mt-3 line-clamp-3 font-semibold">{project.original_request}</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {project.progress.answered_questions} of {project.progress.total_questions} clarifications answered
        {project.has_brief ? ' · Brief available' : ''}
      </p>
      {onOpen ? (
        <StatefulButton
          type="button"
          state={opening ? 'loading' : 'idle'}
          loadingText="Checking setup"
          onClick={onOpen}
          className="mt-4"
        >
          Open project
        </StatefulButton>
      ) : (
        <Link
          href={`/dashboard/clarification-sessions/${encodeURIComponent(project.session_id)}`}
          className={`${buttonVariants({ variant: 'default', size: 'default' })} mt-4`}
        >
          {project.has_brief ? 'Review project brief' : 'Open project details'}
        </Link>
      )}
      {showLegacyAdoption && onAdopted && (
        <LegacyOwnerAdoptionControl
          sessionId={project.session_id}
          activeClients={activeClients}
          onAdopted={onAdopted}
        />
      )}
    </article>
  )
}

function ProjectList({ role }: { role: AuthRole }) {
  const admin = role === 'ADMIN'
  const { user, refreshSession } = useAuth()
  const navigate = useNavigate()
  const [openingProjectId, setOpeningProjectId] = useState('')
  const [openProjectError, setOpenProjectError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<ProjectListItem | null>(null)
  const [deletingProject, setDeletingProject] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [deleteSuccess, setDeleteSuccess] = useState('')

  async function confirmDeleteProject() {
    if (!deleteTarget || deletingProject) return
    setDeletingProject(true)
    setDeleteError('')
    setDeleteSuccess('')
    try {
      const targetId = deleteTarget.session_id
      const res = await deleteClarificationSession(targetId)
      clearMyProjectsReturn()
      setResult((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.filter((item) => item.session_id !== targetId),
              total: Math.max(0, prev.total - 1),
            }
          : prev,
      )
      if (result && result.items.length <= 1 && offset > 0) {
        setOffset(Math.max(0, offset - PAGE_SIZE))
      }
      setDeleteTarget(null)
      setDeleteSuccess(res.message || 'Project and associated records deleted.')
      setReloadTick((t) => t + 1)
    } catch (cause) {
      const base = cause instanceof Error ? cause.message : 'Unable to delete this project right now.'
      const reqSuffix = cause instanceof ApiRequestError && cause.requestId ? ` (Request ID: ${cause.requestId})` : ''
      setDeleteError(`${base}${reqSuffix}`)
    } finally {
      setDeletingProject(false)
    }
  }

  async function openClientProject(sessionId: string) {
    if (openingProjectId) return
    setOpeningProjectId(sessionId)
    rememberMyProjectsReturn(sessionId)
    setOpenProjectError('')
    try {
      const session = await getClarificationSession(sessionId)
      const base = `/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}`
      if (session.progress.completion_status !== 'complete') {
        navigate(base)
        return
      }
      if (!session.generated_brief_id) {
        navigate(`${base}/brief`)
        return
      }
      let brief
      try {
        brief = await getClarificationBrief(sessionId)
      } catch {
        navigate(`${base}/brief`)
        return
      }
      if (brief.draft_status !== 'approved') {
        navigate(`${base}/brief`)
        return
      }
      const feasibility = await getSessionFeasibility(sessionId)
      if (!feasibility || feasibility.is_stale || !feasibility.is_approved) {
        navigate(`${base}/feasibility`)
        return
      }
      const [assignments, costProposal, proposals] = await Promise.all([
        getProjectAssignments(sessionId),
        getSessionCostProposal(sessionId),
        listClientProposals({ sessionId }),
      ])
      if (!assignments.assigned_freelancers.some((item) => item.active) && !proposals.items.length) {
        navigate(`${base}/assign-freelancers`)
        return
      }
      if (!costProposal || costProposal.is_stale || costProposal.status !== 'approved') {
        const activeRequest = proposals.items[0]
        navigate(activeRequest ? getClientProposalResumeTarget(activeRequest).path : `${base}/cost-estimate`)
        return
      }
      const activeRequest = proposals.items[0]
      navigate(activeRequest
        ? `${base}/proposal/${encodeURIComponent(activeRequest.request_id)}`
        : `${base}/cost-estimate`)
    } catch (cause) {
      clearMyProjectsReturn()
      setOpenProjectError(cause instanceof Error ? cause.message : 'Could not check this project’s setup progress.')
    } finally {
      setOpeningProjectId('')
    }
  }
  const [result, setResult] = useState<ProjectListResponse | null>(null)
  const [activeClients, setActiveClients] = useState<AdminUserItem[]>([])
  const [offset, setOffset] = useState(0)
  const [status, setStatus] = useState<'' | 'in_progress' | 'complete'>('')
  const [scope, setScope] = useState<'all' | 'legacy' | 'owned'>('all')
  const [reloadTick, setReloadTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [loadedIdentity, setLoadedIdentity] = useState('')
  const identity = `${role}:${user?.id ?? ''}`

  useEffect(() => {
    clearMyProjectsReturn()
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setResult(null)
    listClarificationSessions({
      offset,
      limit: PAGE_SIZE,
      status: status || undefined,
      scope: admin ? scope : undefined,
    }).then((page) => {
      if (active) {
        setResult(page)
        setLoadedIdentity(identity)
      }
    }).catch((cause) => {
      if (!active) return
      if (cause instanceof ApiRequestError && cause.status === 401) {
        void refreshSession()
        return
      }
      setError(cause instanceof Error ? cause.message : 'Projects could not be loaded.')
      setLoadedIdentity(identity)
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [admin, offset, scope, status, reloadTick, role, user?.id, refreshSession])

  const currentResult = loadedIdentity === identity ? result : null
  const pageLoading = loading || loadedIdentity !== identity
  const emptyState = projectEmptyState(role)

  const title = role === 'CLIENT' ? 'My Projects' : role === 'FREELANCER' ? 'Assigned Projects' : 'Administration & Legacy Review'
  const description = role === 'CLIENT'
    ? 'Projects owned by your account.'
    : role === 'FREELANCER'
      ? 'Projects explicitly assigned to your account.'
      : 'Manage user accounts, inspect audit logs, and review ownerless legacy sessions.'

  return (
    <section className="flex flex-col gap-5">
      <header>
        <p className="text-xs font-semibold text-primary">{role === 'ADMIN' ? 'Administration' : role === 'CLIENT' ? 'Client workspace' : 'Freelancer workspace'}</p>
        <h1 className="mt-1 text-balance text-2xl font-semibold md:text-[32px]">{title}</h1>
        <p className="mt-1 text-pretty text-sm text-muted-foreground">{description}</p>
      </header>

      {admin && (
        <AdminUserDirectoryPanel
          currentAdminId={user?.id}
          onClientListLoaded={(clients) => setActiveClients(clients)}
        />
      )}

      <div id="project-review" className="scroll-mt-24 flex flex-col gap-4">
        {openProjectError && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{openProjectError}</p>}
        {deleteSuccess && <p role="status" className="rounded-xl border border-success bg-success-soft p-3 text-sm text-success">{deleteSuccess}</p>}
        <div className="glass-panel flex flex-wrap items-end gap-3 rounded-2xl border p-3">
          <label className="flex flex-col gap-1 text-xs font-medium">Project status
            <select value={status} onChange={(event) => { setStatus(event.target.value as typeof status); setOffset(0) }} className="h-9 min-w-40 rounded-lg border bg-card/80 px-2.5 text-sm">
              <option value="">All statuses</option><option value="in_progress">In progress</option><option value="complete">Complete</option>
            </select>
          </label>
          {admin && <label className="flex flex-col gap-1 text-xs font-medium">Project scope
            <select value={scope} onChange={(event) => { setScope(event.target.value as typeof scope); setOffset(0) }} className="h-9 min-w-40 rounded-lg border bg-card/80 px-2.5 text-sm">
              <option value="all">All projects</option><option value="owned">Owned projects</option><option value="legacy">Legacy without owner</option>
            </select>
          </label>}
          {currentResult && <p className="ml-auto text-xs text-muted-foreground">{currentResult.total} project{currentResult.total === 1 ? '' : 's'}</p>}
        </div>
        {pageLoading ? <p role="status" className="rounded-xl border bg-card/70 p-5 text-sm text-muted-foreground">Loading projects…</p>
          : error ? <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"><p>{error}</p><Button type="button" variant="link" size="sm" className="mt-1 px-0 text-destructive" onClick={() => setReloadTick((tick) => tick + 1)}>Try again</Button></div>
            : currentResult?.items.length ? (
              <motion.div
                variants={staggerContainer}
                initial="hidden"
                animate="visible"
                className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
              >
                {currentResult.items.map((project) => (
                  <ProjectCard
                    key={project.session_id}
                    project={project}
                    onOpen={role === 'CLIENT' ? () => void openClientProject(project.session_id) : undefined}
                    onRequestDelete={
                      role === 'CLIENT' || admin
                        ? () => {
                            setDeleteError('')
                            setDeleteSuccess('')
                            setDeleteTarget(project)
                          }
                        : undefined
                    }
                    opening={openingProjectId === project.session_id}
                    showLegacyAdoption={admin && scope === 'legacy'}
                    activeClients={activeClients}
                    onAdopted={() => setReloadTick((tick) => tick + 1)}
                  />
                ))}
              </motion.div>
            )
              : <div className="glass-panel rounded-2xl border p-8 text-center"><h2 className="font-semibold">{emptyState.title}</h2><p className="mt-2 text-sm text-muted-foreground">{emptyState.message}</p>{emptyState.action && <Link href="/dashboard/new" className="mt-4 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">{emptyState.action}</Link>}</div>}
        <nav aria-label="Project pages" className="flex items-center justify-between">
          <Button type="button" variant="outline" size="sm" disabled={pageLoading || offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Previous</Button>
          <span className="tabular-nums text-xs text-muted-foreground">{currentResult && currentResult.total > 0 ? `${offset + 1}–${Math.min(offset + PAGE_SIZE, currentResult.total)} of ${currentResult.total}` : '0 projects'}</span>
          <Button type="button" variant="outline" size="sm" disabled={pageLoading || !currentResult || offset + PAGE_SIZE >= currentResult.total} onClick={() => setOffset(offset + PAGE_SIZE)}>Next</Button>
        </nav>
      </div>

      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-project-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-destructive-soft text-destructive">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 id="delete-project-title" className="text-base font-bold text-foreground">
                  Delete Project?
                </h2>
                <p className="mt-1 line-clamp-2 text-sm font-medium text-foreground">
                  {deleteTarget.original_request}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Project ID: <code>{deleteTarget.session_id}</code>
                </p>
              </div>
            </div>

            <p className="mt-4 rounded-xl border border-destructive bg-destructive-soft/70 p-3 text-xs leading-relaxed text-destructive">
              Deleting this project will remove its project workspace, clarification history, draft information, associated requests and related uploaded files. This action cannot be undone.
            </p>

            {deleteError && (
              <div role="alert" className="mt-3 rounded-xl border border-destructive bg-destructive-soft p-3 text-xs text-destructive">
                {deleteError}
              </div>
            )}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={deletingProject}
                onClick={() => {
                  setDeleteTarget(null)
                  setDeleteError('')
                }}
              >
                Cancel
              </Button>
              <StatefulButton
                type="button"
                variant="destructive"
                state={deletingProject ? 'loading' : deleteError ? 'error' : 'idle'}
                loadingText="Deleting"
                errorText="Retry delete"
                disabled={deletingProject}
                onClick={() => void confirmDeleteProject()}
                className="bg-destructive text-white hover:bg-destructive/90"
              >
                Delete project
              </StatefulButton>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

export function ClientProjectsPage() { return <ProjectList role="CLIENT" /> }

export function WorkspaceOverview({ role }: { role: AuthRole }) {
  if (role === 'CLIENT') return <ClientOverview />
  if (role === 'FREELANCER') return <FreelancerOverview />
  return <AdminOverview role={role} />
}

function AdminOverview({ role }: { role: AuthRole }) {
  const { user, refreshSession } = useAuth()
  const [result, setResult] = useState<ProjectListResponse | null>(null)
  const [clientProposals, setClientProposals] = useState<ClientProposalSummaryItem[]>([])
  const [proposalsLoading, setProposalsLoading] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const identity = `${role}:${user?.id ?? ''}`
  const [loadedIdentity, setLoadedIdentity] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setResult(null)
    listClarificationSessions({ offset: 0, limit: 100 }).then((page) => {
      if (active) {
        setResult(page)
        setLoadedIdentity(identity)
      }
    }).catch((cause) => {
      if (!active) return
      if (cause instanceof ApiRequestError && cause.status === 401) {
        void refreshSession()
        return
      }
      setError(cause instanceof Error ? cause.message : 'Workspace overview could not be loaded.')
      setLoadedIdentity(identity)
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [identity, reloadTick, refreshSession])

  useEffect(() => {
    if (role !== 'CLIENT' && role !== 'ADMIN') return
    let active = true
    setProposalsLoading(true)
    const loadProposals = () => {
      listClientProposals()
        .then((res) => {
          if (active) setClientProposals(res.items)
        })
        .catch(() => {
          if (active) setClientProposals([])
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
  }, [role, reloadTick])

  const page = loadedIdentity === identity ? result : null
  const projects = page?.items ?? []
  const answered = projects.reduce((sum, project) => sum + project.progress.answered_questions, 0)
  const questions = projects.reduce((sum, project) => sum + project.progress.total_questions, 0)
  const briefs = projects.filter((project) => project.has_brief).length
  const completed = projects.filter((project) => project.status === 'complete').length
  const activeCount = Math.max(0, (page?.total ?? 0) - completed)
  const pendingDecisions = Math.max(0, questions - answered)
  const isPartial = (page?.total ?? 0) > projects.length
  const now = new Date()
  const metrics: KpiCardProps[] = [
    {
      label: role === 'ADMIN' ? 'Total Projects' : role === 'CLIENT' ? 'My Projects' : 'Assigned Projects',
      value: page?.total ?? '—',
      numericValue: page ? page.total : undefined,
      description: 'Projects accessible in your workspace',
      footnote: 'Visible to your account',
      tone: 'brand',
      icon: FolderKanban,
    },
    {
      label: 'Active Projects',
      value: page && !isPartial ? activeCount : '—',
      numericValue: page && !isPartial ? activeCount : undefined,
      description: 'Ongoing clarification and brief work',
      footnote: isPartial ? `Latest ${projects.length} only` : 'In progress',
      tone: 'warning',
      icon: Activity,
    },
    {
      label: 'Clarifications Complete',
      value: page && !isPartial ? completed : '—',
      numericValue: page && !isPartial ? completed : undefined,
      description: 'Sessions ready for final brief review',
      footnote: isPartial ? `Latest ${projects.length} only` : 'All current questions answered',
      tone: 'brand',
      icon: CheckCircle2,
    },
    {
      label: 'Briefs Available',
      value: page ? briefs : '—',
      numericValue: page ? briefs : undefined,
      description: 'Structured project briefs generated',
      footnote: isPartial ? `Recent ${projects.length} shown` : 'Generated project briefs',
      tone: 'brand',
      icon: FileCheck2,
    },
    {
      label: 'Clarifications Answered',
      value: page ? answered : '—',
      numericValue: page ? answered : undefined,
      valueSuffix: page ? `/ ${questions}` : undefined,
      description: 'Client answers recorded on sessions',
      footnote: isPartial ? `Recent ${projects.length} shown` : 'Across visible projects',
      tone: 'brand',
      icon: MessageSquareCheck,
    },
    {
      label: 'Waiting for Decisions',
      value: page ? pendingDecisions : '—',
      numericValue: page ? pendingDecisions : undefined,
      description: 'Questions awaiting client confirmation',
      footnote: isPartial ? `Recent ${projects.length} shown` : 'Unanswered clarification questions',
      tone: 'warning',
      icon: Hourglass,
    },
  ]
  const subtitle = role === 'CLIENT'
    ? 'Your projects, briefs, and client decisions in one place.'
    : role === 'FREELANCER'
      ? 'Review your assigned projects and the work waiting for you.'
      : 'A live view of platform projects and activity.'

  return (
    <div className="flex w-full flex-col gap-5">
      <section
        className="relative flex min-h-[132px] flex-col justify-center overflow-hidden rounded-2xl border border-primary bg-primary px-6 py-6 text-primary-foreground md:px-8 md:py-7"
      >
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold text-primary-foreground/80">{role === 'ADMIN' ? 'Platform overview' : 'Operations overview'}</p>
            <h1 className="mt-2 text-balance text-2xl font-semibold md:text-[32px]">{dashboardGreeting(now)}, {user?.full_name?.split(' ')[0] ?? 'there'}</h1>
            <p className="mt-1.5 text-pretty text-sm text-white/85">{subtitle}</p>
          </div>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setReloadTick((tick) => tick + 1)}
            disabled={loading}
            className="shrink-0 bg-card text-primary hover:bg-secondary"
          >
            <RefreshCw className={loading ? 'size-4 animate-spin' : 'size-4'} aria-hidden="true" />
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"><p>{error}</p><Button type="button" variant="link" size="sm" className="mt-1 px-0 text-destructive" onClick={() => setReloadTick((tick) => tick + 1)}>Try again</Button></div>}

      <AnimatePresence mode="wait">
        {loading && !page ? (
          <motion.section key="overview-skeleton" initial={{ opacity: 0.5 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} aria-label="Loading workspace metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }, (_, index) => <SkeletonGlassCard key={`metric-skeleton-${index}`} className="min-h-[142px]" />)}
          </motion.section>
        ) : (
          <motion.section key="overview-metrics" aria-label="Workspace metrics" variants={staggerContainer} initial="hidden" animate="visible" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {metrics.map((metric) => (
              <KpiCard key={metric.label} {...metric} />
            ))}
          </motion.section>
        )}
      </AnimatePresence>

      {(role === 'CLIENT' || role === 'ADMIN') && (proposalsLoading || clientProposals.length > 0) && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.08, ease: EASE_OUT }}
          className="glass-panel rounded-2xl border p-5 md:p-6"
          aria-label="Proposals and Negotiations"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Proposals &amp; Negotiations</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Resume any active proposal, counter-offer review, or agreement directly where you left off.
              </p>
            </div>
          </div>
          {proposalsLoading && clientProposals.length === 0 ? (
            <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 2 }, (_, idx) => (
                <SkeletonGlassCard key={`proposal-skeleton-${idx}`} className="min-h-[150px]" />
              ))}
            </div>
          ) : (
            <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {clientProposals.map((item) => {
                const badge = formatWorkflowStatusBadge(item.workflow_status)
                const resume = getClientProposalResumeTarget(item)
                return (
                  <article
                    key={item.request_id}
                    className={`rounded-xl border p-4 transition ${
                      item.needs_client_action
                        ? 'border-border bg-accent/40'
                        : 'border-border bg-card'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          badge.tone === 'emerald'
                            ? 'bg-success-soft text-success'
                            : badge.tone === 'amber'
                              ? 'bg-warning-soft text-warning-foreground'
                              : badge.tone === 'rose'
                                ? 'bg-destructive-soft text-destructive'
                                : 'bg-secondary text-secondary-foreground'
                        }`}
                      >
                        {badge.label}
                      </span>
                      {item.unread_messages_count > 0 && (
                        <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-bold text-foreground">
                          {item.unread_messages_count} unread
                        </span>
                      )}
                    </div>
                    <h3 className="mt-2.5 line-clamp-1 text-sm font-semibold text-foreground">
                      {item.project_title}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Freelancer: <span className="font-medium text-foreground">{item.freelancer_name || 'Freelancer'}</span>
                    </p>
                    <p className="mt-2 text-xs text-foreground">
                      {item.latest_budget != null
                        ? `${item.latest_currency || 'INR'} ${item.latest_budget.toLocaleString()}`
                        : 'Budget not set yet'}
                      {item.latest_duration != null
                        ? ` · ${item.latest_duration} ${item.latest_duration_unit || 'days'}`
                        : ''}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Next: {item.next_action} · Updated {new Date(item.last_activity_at).toLocaleDateString()}
                    </p>
                    <Link
                      href={resume.path}
                      className="mt-3 inline-flex items-center rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-95"
                    >
                      {resume.label} →
                    </Link>
                  </article>
                )
              })}
            </div>
          )}
        </motion.section>
      )}

      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.12, ease: EASE_OUT }}
        className="glass-panel rounded-2xl border p-5 md:p-6"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h2 className="text-lg font-semibold">Recent Projects</h2><p className="mt-1 text-sm text-muted-foreground">{isPartial ? `Showing the latest ${projects.length} projects available to your account.` : 'Projects loaded from your authenticated workspace.'}</p></div>
          <div className="flex flex-wrap gap-2">
            {role === 'CLIENT' && <Link href="/dashboard/new" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Create Project</Link>}
            {role === 'CLIENT' && <Link href="/dashboard/profile" className="rounded-lg border bg-card/80 px-4 py-2 text-sm font-semibold">My Profile</Link>}
            {role === 'ADMIN' && <Link href="/dashboard/admin#project-review" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Review Projects</Link>}
            {role === 'FREELANCER' && <Link href="/dashboard/availability" className="rounded-lg border bg-card/80 px-4 py-2 text-sm font-semibold">Availability</Link>}
            {role === 'FREELANCER' && <Link href="/dashboard/profile" className="rounded-lg border bg-card/80 px-4 py-2 text-sm font-semibold">My Profile</Link>}
            {role === 'FREELANCER' && <Link href="/dashboard/assigned" className="rounded-lg border bg-card/80 px-4 py-2 text-sm font-semibold">View All</Link>}
            {role === 'CLIENT' && <Link href="/dashboard/projects" className="rounded-lg border bg-card/80 px-4 py-2 text-sm font-semibold">View All</Link>}
          </div>
        </div>
        {loading && !page ? <div role="status" aria-label="Loading projects" className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }, (_, index) => <SkeletonGlassCard key={`project-skeleton-${index}`} className="min-h-[150px]" />)}</div>
          : projects.length ? <motion.div variants={staggerContainer} initial="hidden" animate="visible" className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{projects.slice(0, 6).map((project) => (
            <article key={project.session_id} className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-center justify-between gap-2"><span className="tabular-nums text-xs text-muted-foreground">Updated {new Date(project.updated_at).toLocaleDateString()}</span><span className="rounded-full bg-secondary px-2 py-1 text-xs font-semibold capitalize text-primary">{project.status.replace('_', ' ')}</span></div>
              <h3 className="mt-3 line-clamp-2 text-sm font-semibold">{project.original_request}</h3>
              <p className="mt-2 text-xs text-muted-foreground">{project.progress.answered_questions} of {project.progress.total_questions} clarifications answered{project.has_brief ? ' · Brief available' : ''}</p>
              <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(project.session_id)}`} className="mt-3 inline-flex text-sm font-semibold text-primary underline">Open project</Link>
            </article>
          ))}</motion.div>
            : <div className="mt-4 rounded-xl border border-dashed bg-card/50 p-8 text-center"><h3 className="font-semibold">{role === 'CLIENT' ? 'No projects yet' : role === 'FREELANCER' ? 'No projects assigned yet' : 'No projects to review yet'}</h3><p className="mt-2 text-sm text-muted-foreground">{role === 'CLIENT' ? 'Create a project to start building your evidence-backed brief.' : role === 'FREELANCER' ? 'Projects will appear here after a client or administrator assigns them to you.' : 'Projects will appear here as users create them.'}</p>{role === 'CLIENT' && <Link href="/dashboard/new" className="mt-4 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Create Project</Link>}</div>}
      </motion.section>
    </div>
  )
}

export function ClientHomePage() {
  return (
    <section className="flex flex-col gap-5">
      <header className="rounded-2xl border border-border bg-card p-6 md:p-8">
        <p className="text-xs font-semibold text-primary">Client workspace</p>
        <h1 className="mt-2 text-2xl font-semibold">Your projects, briefs, and decisions</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">Create a project brief or continue a project you own. Projects are loaded from the server and scoped to your account.</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link href="/dashboard/new" className={buttonVariants({ variant: 'default' })}>Create Project</Link>
          <Link href="/dashboard/projects" className={buttonVariants({ variant: 'outline' })}>My Projects</Link>
          <Link href="/dashboard/briefs" className={buttonVariants({ variant: 'outline' })}>Project Briefs</Link>
        </div>
      </header>
      <ProjectList role="CLIENT" />
    </section>
  )
}

export function ProjectLookupPage({ role }: { role: Extract<AuthRole, 'FREELANCER' | 'ADMIN'> }) {
  return <ProjectList role={role} />
}

export function AccessDeniedPage({ role }: { role: AuthRole }) {
  return <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center px-6 text-center"><h1 className="text-2xl font-bold">Access denied</h1><p className="mt-3 text-sm text-muted-foreground">This page is not available for your {role.toLowerCase()} account.</p><Link href="/dashboard" className="mt-5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Go to your dashboard</Link></main>
}
