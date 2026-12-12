import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowLeft,
  ArrowRight,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Loader2,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  UserRound,
  Users,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { EASE_OUT } from '@/components/motion/primitives'
import { ProjectWorkflowProgress } from '@/components/app/project-workflow'
import {
  ApiRequestError,
  getClarificationSession,
  getProjectAssignments,
  listFreelancers,
  updateProjectAssignments,
  type FreelancerDirectoryResponse,
  type ProjectAssignmentsResponse,
} from '@/lib/clarification-api'

const PAGE_SIZE = 12

type DirectoryFilters = {
  search: string
  domain: string
  skills: string
  technologies: string
  minExperience: string
  maxExperience: string
}

function requestError(cause: unknown): string {
  if (cause instanceof ApiRequestError) {
    if (cause.status === 401) return 'Your session expired. Sign in again to manage project access.'
    if (cause.status === 403) return 'You do not have permission to manage freelancers for this project.'
    if (cause.status === 404) return 'This project is not available to your account.'
    if (cause.status === 409) {
      if (/locked to its assigned freelancer|remove the existing project assignments/i.test(cause.message)) {
        return cause.message
      }
      return 'The assignment list changed elsewhere. Reload the project and try again.'
    }
    if (cause.status === 422) return cause.message || 'Check the selected freelancers and try again.'
  }
  return 'The freelancer directory or project assignments could not be loaded. Please try again.'
}

function memberTenure(joinedAt?: string | null): { tenure: string; date: string } {
  if (!joinedAt) return { tenure: 'Join date unavailable', date: 'Not provided' }
  const joined = new Date(joinedAt)
  if (Number.isNaN(joined.getTime())) return { tenure: 'Join date unavailable', date: 'Not provided' }
  const now = new Date()
  let months = (now.getUTCFullYear() - joined.getUTCFullYear()) * 12
    + now.getUTCMonth() - joined.getUTCMonth()
  if (now.getUTCDate() < joined.getUTCDate()) months -= 1
  if (months < 0) return { tenure: 'Join date unavailable', date: 'Not provided' }
  const years = Math.floor(months / 12)
  const remainingMonths = months % 12
  const tenure = months === 0
    ? 'Joined this month'
    : years > 0
      ? `${years} yr${years === 1 ? '' : 's'}${remainingMonths ? ` ${remainingMonths} mo` : ''}`
      : `${months} month${months === 1 ? '' : 's'}`
  return {
    tenure,
    date: joined.toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' }),
  }
}

function initials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'F'
}

export function FreelancerAssignmentPage({ sessionId }: { sessionId: string }) {
  const [projectSummary, setProjectSummary] = useState('')
  const [assignments, setAssignments] = useState<ProjectAssignmentsResponse | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [expandedFreelancerId, setExpandedFreelancerId] = useState<string | null>(null)
  const [contextLoading, setContextLoading] = useState(true)
  const [projectError, setProjectError] = useState('')
  const [directory, setDirectory] = useState<FreelancerDirectoryResponse | null>(null)
  const [directoryLoading, setDirectoryLoading] = useState(true)
  const [directoryError, setDirectoryError] = useState('')
  const [draftFilters, setDraftFilters] = useState<DirectoryFilters>({
    search: '', domain: '', skills: '', technologies: '', minExperience: '', maxExperience: '',
  })
  const [filters, setFilters] = useState<DirectoryFilters>(draftFilters)
  const [offset, setOffset] = useState(0)
  const [reloadDirectory, setReloadDirectory] = useState(0)
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState('')
  const [filterError, setFilterError] = useState('')

  useEffect(() => {
    let active = true
    setContextLoading(true)
    setProjectError('')
    Promise.all([
      getClarificationSession(sessionId),
      getProjectAssignments(sessionId),
    ])
      .then(([session, nextAssignments]) => {
        if (!active) return
        const firstLine = session.original_request.trim().split(/\r?\n/)[0]
        setProjectSummary(firstLine.length > 110 ? `${firstLine.slice(0, 107)}…` : firstLine)
        setAssignments(nextAssignments)
        setSelectedIds(nextAssignments.assigned_freelancers.map((item) => item.id))
      })
      .catch((cause) => { if (active) setProjectError(requestError(cause)) })
      .finally(() => { if (active) setContextLoading(false) })
    return () => { active = false }
  }, [sessionId])

  useEffect(() => {
    let active = true
    setDirectoryLoading(true)
    setDirectoryError('')
    listFreelancers({
      offset,
      limit: PAGE_SIZE,
      search: filters.search || undefined,
      domain: filters.domain || undefined,
      skills: filters.skills || undefined,
      technologies: filters.technologies || undefined,
      min_experience: filters.minExperience ? Number(filters.minExperience) : undefined,
      max_experience: filters.maxExperience ? Number(filters.maxExperience) : undefined,
    }).then((result) => {
      if (active) setDirectory(result)
    }).catch((cause) => {
      if (active) setDirectoryError(requestError(cause))
    }).finally(() => { if (active) setDirectoryLoading(false) })
    return () => { active = false }
  }, [offset, filters, reloadDirectory])

  const assignedIds = useMemo(
    () => assignments?.assigned_freelancers.map((freelancer) => freelancer.id) ?? [],
    [assignments],
  )
  const changed = selectedIds.length !== assignedIds.length
    || selectedIds.some((id) => !assignedIds.includes(id))
  const invalidSelectionCount = selectedIds.length > 1 && changed

  function toggleFreelancer(id: string) {
    setSaveError('')
    setSaveSuccess('')
    setConfirming(false)
    if (
      !selectedIds.includes(id)
      && !assignedIds.includes(id)
      && (assignedIds.length > 0 || selectedIds.length > 0)
    ) {
      setSaveError('This project is locked to its current freelancer. Revoke and save that assignment before selecting another.')
      return
    }
    setSelectedIds((current) => {
      if (current.includes(id)) return current.filter((selectedId) => selectedId !== id)
      if (assignedIds.includes(id)) return [...current, id]
      if (assignedIds.length > 0 || current.length > 0) return current
      return [id]
    })
  }

  function applyFilters(event: FormEvent) {
    event.preventDefault()
    setFilterError('')
    const min = draftFilters.minExperience ? Number(draftFilters.minExperience) : undefined
    const max = draftFilters.maxExperience ? Number(draftFilters.maxExperience) : undefined
    if (min !== undefined && max !== undefined && min > max) {
      setFilterError('Minimum experience cannot be greater than maximum experience.')
      return
    }
    setOffset(0)
    setFilters({ ...draftFilters, search: draftFilters.search.trim(), domain: draftFilters.domain.trim() })
  }

  async function saveAssignments() {
    if (!changed || invalidSelectionCount || saving) return
    setSaving(true)
    setSaveError('')
    setSaveSuccess('')
    try {
      const newlyAssignedCount = selectedIds.filter((id) => !assignedIds.includes(id)).length
      const removedCount = assignedIds.filter((id) => !selectedIds.includes(id)).length
      await updateProjectAssignments(sessionId, selectedIds)
      const refreshed = await getProjectAssignments(sessionId)
      setAssignments(refreshed)
      setSelectedIds(refreshed.assigned_freelancers.map((item) => item.id))
      setConfirming(false)
      const successParts = []
      if (newlyAssignedCount) successParts.push(`Project access granted to ${newlyAssignedCount} freelancer${newlyAssignedCount === 1 ? '' : 's'}.`)
      if (removedCount) successParts.push(`Project access removed from ${removedCount} freelancer${removedCount === 1 ? '' : 's'}.`)
      if (successParts.length) setSaveSuccess(successParts.join(' '))
    } catch (cause) {
      setSaveError(requestError(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 pb-28">
      <Link
        href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/feasibility`}
        className="inline-flex w-fit items-center gap-2 rounded-lg px-1 py-1 text-sm font-semibold text-muted-foreground transition hover:text-primary"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> Back to feasibility report
      </Link>

      <ProjectWorkflowProgress activeStep={5} />

      <header className="workflow-step-header px-5 py-4 md:px-7 md:py-5">
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div className="max-w-3xl">
            <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-100">
              <Sparkles className="size-3.5" aria-hidden="true" /> Project team
            </p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight md:text-3xl">Find the right freelancer</h1>
              <p className="mt-1.5 max-w-2xl text-sm leading-snug text-emerald-50/90">
                Compare real profile expertise and portfolio work. Saving your selection grants the chosen freelancers access to this project.
            </p>
            {projectSummary && <p className="mt-2 line-clamp-1 max-w-2xl rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs text-white/90">{projectSummary}</p>}
          </div>
          <Link
            href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/cost-estimate`}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-sm font-semibold text-white shadow-sm backdrop-blur transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <CircleDollarSign className="size-4 shrink-0 text-emerald-200" aria-hidden="true" />
            Check cost estimate
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </header>

      {(contextLoading || projectError) ? (
        <section className="glass-panel rounded-2xl border p-6">
          {contextLoading ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />Loading project assignment details…</p>
          ) : (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
              <span>{projectError}</span>
              <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}`} className="font-semibold underline">Return to project</Link>
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="glass-panel rounded-2xl border p-4 md:p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">Freelancer directory</p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight">Explore active professionals</h2>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Narrow the list by expertise, skills, tools, or experience. Open a profile for the full portfolio.</p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/75 px-3 py-1.5 text-xs font-semibold text-emerald-900">
                <ShieldCheck className="size-3.5" aria-hidden="true" /> Active profiles only
              </span>
            </div>
            <form onSubmit={applyFilters} className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              <label className="relative md:col-span-2 xl:col-span-3">
                <span className="sr-only">Search by name</span>
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <input value={draftFilters.search} onChange={(event) => setDraftFilters((old) => ({ ...old, search: event.target.value }))} maxLength={120} placeholder="Search by freelancer name" className="h-10 w-full rounded-xl border border-white/80 bg-white/75 pl-10 pr-3 text-sm shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-xs font-semibold text-foreground">Area of expertise
                <input value={draftFilters.domain} onChange={(event) => setDraftFilters((old) => ({ ...old, domain: event.target.value }))} maxLength={100} placeholder="e.g. Healthcare" className="mt-1.5 h-10 w-full rounded-xl border bg-white/75 px-3 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-xs font-semibold text-foreground">Skills
                <input value={draftFilters.skills} onChange={(event) => setDraftFilters((old) => ({ ...old, skills: event.target.value }))} maxLength={500} placeholder="React, API design" className="mt-1.5 h-10 w-full rounded-xl border bg-white/75 px-3 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-xs font-semibold text-foreground">Technologies
                <input value={draftFilters.technologies} onChange={(event) => setDraftFilters((old) => ({ ...old, technologies: event.target.value }))} maxLength={500} placeholder="Python, PostgreSQL" className="mt-1.5 h-10 w-full rounded-xl border bg-white/75 px-3 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-xs font-semibold text-foreground">Minimum experience
                <input type="number" min="0" max="60" value={draftFilters.minExperience} onChange={(event) => setDraftFilters((old) => ({ ...old, minExperience: event.target.value }))} placeholder="Any" className="mt-1.5 h-10 w-full rounded-xl border bg-white/75 px-3 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-xs font-semibold text-foreground">Maximum experience
                <input type="number" min="0" max="60" value={draftFilters.maxExperience} onChange={(event) => setDraftFilters((old) => ({ ...old, maxExperience: event.target.value }))} placeholder="Any" className="mt-1.5 h-10 w-full rounded-xl border bg-white/75 px-3 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <button type="submit" className="inline-flex h-10 items-center justify-center gap-2 self-end rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <Search className="size-4" aria-hidden="true" /> Apply filters
              </button>
            </form>
            {filterError && <p role="alert" className="mt-3 text-sm text-destructive">{filterError}</p>}
            <p className="mt-3 text-xs text-muted-foreground">A project can be shared with one freelancer at a time. To switch freelancers, revoke and save the current assignment first.</p>
          </section>

          {!!assignments?.assigned_freelancers.length && (
            <section className="glass-panel rounded-2xl border p-5 md:p-6" aria-labelledby="current-project-team">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">Project team</p><h2 id="current-project-team" className="mt-1 text-lg font-semibold">Currently assigned <span className="text-muted-foreground">({selectedIds.length} selected)</span></h2></div>
                <p className="text-xs text-muted-foreground">The assigned freelancer is locked to this project while access is active. Revoke and save before choosing a replacement.</p>
              </div>
              <ul className="mt-4 flex flex-wrap gap-2">
                {assignments.assigned_freelancers.map((freelancer) => {
                  const selected = selectedIds.includes(freelancer.id)
                  return (
                    <li key={freelancer.id} className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${selected ? 'border-emerald-200 bg-emerald-50/75 text-emerald-950' : 'border-slate-200 bg-white/70 text-slate-500'}`}>
                      <UserRound className="size-4" aria-hidden="true" />
                      <span className="font-medium">{freelancer.full_name}</span>
                      {!freelancer.active && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold uppercase">Inactive</span>}
                      <button type="button" onClick={() => toggleFreelancer(freelancer.id)} disabled={saving} className="ml-1 text-xs font-semibold underline underline-offset-2 disabled:opacity-50">
                        {selected ? 'Remove' : 'Restore'}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          {directoryError ? (
            <section className="glass-panel rounded-2xl border p-6" role="alert">
              <p className="text-sm text-destructive">{directoryError}</p>
              <button type="button" onClick={() => setReloadDirectory((value) => value + 1)} className="mt-3 rounded-lg border bg-white/80 px-3 py-2 text-sm font-semibold">Try again</button>
            </section>
          ) : directoryLoading ? (
            <section className="grid gap-5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 19rem), 1fr))' }} aria-label="Loading freelancer cards" aria-busy="true">
              {Array.from({ length: 6 }, (_, index) => <div key={index} className="glass-panel h-80 animate-pulse rounded-3xl border bg-white/50" />)}
            </section>
          ) : directory?.items.length ? (
            <>
              <section className="grid items-stretch gap-5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 19rem), 1fr))' }} aria-label="Available freelancers">
                {directory.items.map((freelancer, index) => {
                  const selected = selectedIds.includes(freelancer.id)
                  const isAssigned = assignedIds.includes(freelancer.id)
                  const canAdd = selected || (assignedIds.length === 0 && selectedIds.length === 0)
                  const domains = [...(freelancer.primary_domains ?? []), ...(freelancer.secondary_domains ?? [])]
                  const skills = freelancer.skills ?? []
                  const technologies = freelancer.technologies_and_tools ?? []
                  const membership = memberTenure(freelancer.joined_at)
                  const portfolio = freelancer.portfolio_preview ?? []
                  const expanded = expandedFreelancerId === freelancer.id
                  return (
                    <motion.article
                      key={freelancer.id}
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest('button, input, a')) return
                        setExpandedFreelancerId(expanded ? null : freelancer.id)
                      }}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      whileHover={{ y: -3 }}
                      transition={{ duration: 0.3, delay: Math.min(index * 0.045, 0.24), ease: EASE_OUT }}
                      className={`glass-panel flex cursor-pointer flex-col overflow-hidden rounded-2xl border shadow-sm transition-shadow duration-200 hover:shadow-lg ${selected ? 'border-emerald-300 ring-1 ring-emerald-200/80' : 'border-white/80'}`}
                    >
                      <div className="h-1 bg-gradient-to-r from-emerald-700 via-teal-500 to-cyan-400" />
                      <div className="p-4">
                        <div className="flex items-center gap-3">
                          <input
                            aria-label={`${selected ? 'Remove' : 'Assign'} ${freelancer.full_name}`}
                            type="checkbox"
                            checked={selected}
                            disabled={saving || (!canAdd && !selected)}
                            onChange={() => toggleFreelancer(freelancer.id)}
                            className="size-4 shrink-0 rounded accent-emerald-700"
                          />
                          <button
                            type="button"
                            aria-expanded={expanded}
                            aria-controls={`freelancer-details-${freelancer.id}`}
                            onClick={() => setExpandedFreelancerId(expanded ? null : freelancer.id)}
                            className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {freelancer.photo_url ? <img src={freelancer.photo_url} alt="" className="size-11 shrink-0 rounded-xl object-cover ring-2 ring-white shadow-sm" /> : <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-100 to-teal-100 text-sm font-bold text-emerald-950 ring-2 ring-white shadow-sm" aria-hidden="true">{initials(freelancer.full_name)}</span>}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold tracking-tight text-foreground">{freelancer.full_name}</span>
                              <span className="mt-0.5 block truncate text-xs text-muted-foreground">{freelancer.headline || 'BriefReady freelancer'}</span>
                            </span>
                          </button>
                          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${selected ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-600'}`}>
                            {selected ? isAssigned ? 'Assigned · locked' : 'Selected' : assignedIds.length ? 'Locked to current freelancer' : selectedIds.length ? 'Select one freelancer' : 'Available'}
                          </span>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs" aria-label="No verified platform rating is available">
                            <Star className="size-4 text-amber-500" aria-hidden="true" />
                            <span className="font-semibold text-slate-700">—</span>
                            <span className="text-muted-foreground">Not rated yet</span>
                          </div>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>{freelancer.years_of_experience != null ? `${freelancer.years_of_experience} yrs experience` : 'Experience not listed'}</span>
                          </div>
                        </div>

                        <div className="mt-3">
                          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Areas of expertise</p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {domains.slice(0, 3).map((domain) => <span key={domain} className="rounded-full border border-teal-100 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-900">{domain}</span>)}
                            {domains.length > 3 && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-600">+{domains.length - 3}</span>}
                            {!domains.length && <span className="text-xs text-muted-foreground">Not listed</span>}
                          </div>
                        </div>

                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-controls={`freelancer-details-${freelancer.id}`}
                          onClick={() => setExpandedFreelancerId(expanded ? null : freelancer.id)}
                          className="mt-3 flex w-full items-center justify-between border-t border-slate-200/70 pt-3 text-xs font-semibold text-emerald-900 hover:text-emerald-700"
                        >
                          {expanded ? 'Hide profile details' : 'View profile details'}
                          <ChevronDown className={`size-4 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                        </button>

                        <AnimatePresence initial={false}>
                          {expanded && <motion.div
                            id={`freelancer-details-${freelancer.id}`}
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.24, ease: EASE_OUT }}
                            className="overflow-hidden"
                          >
                            <div className="space-y-3 border-t border-slate-200/70 pt-3">
                              <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))' }}>
                                <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-3">
                                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-950"><CalendarDays className="size-3.5" aria-hidden="true" /> Platform tenure</p>
                                  <p className="mt-1 text-sm font-bold text-emerald-950">{membership.tenure}</p>
                                  <p className="mt-0.5 text-[11px] text-emerald-900/70">Member since {membership.date}</p>
                                </div>
                                <div className="rounded-xl border border-amber-100 bg-amber-50/65 p-3">
                                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-950"><Star className="size-3.5 fill-amber-400 text-amber-500" aria-hidden="true" /> Project rating</p>
                                  <p className="mt-1 text-sm font-bold text-amber-950">Not rated yet</p>
                                  <p className="mt-0.5 text-[11px] text-amber-900/70">No verified project reviews recorded.</p>
                                </div>
                              </div>

                              <section className="rounded-xl border border-white bg-white/65 p-3">
                                <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-600">Areas of expertise</h4>
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {domains.map((domain) => <span key={domain} className="rounded-full border border-teal-100 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-900">{domain}</span>)}
                                  {!domains.length && <span className="text-xs text-muted-foreground">Expertise not listed on this profile</span>}
                                </div>
                              </section>

                              <section className="rounded-xl border border-white bg-white/65 p-3">
                                <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-600">Skills &amp; tools</h4>
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {[...skills, ...technologies].map((item) => <span key={item} className="rounded-lg border border-slate-200/80 bg-white px-2 py-1 text-[11px] font-medium text-slate-700">{item}</span>)}
                                  {!skills.length && !technologies.length && <span className="text-xs text-muted-foreground">Not listed on this profile</span>}
                                </div>
                                <p className="mt-2 text-xs text-muted-foreground">{freelancer.years_of_experience == null ? 'Years of experience not provided' : `${freelancer.years_of_experience} years of professional experience`}</p>
                              </section>

                              {freelancer.preferred_project_types?.length ? <section className="rounded-xl border border-white bg-white/65 p-3">
                                <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-600">Project interests</h4>
                                <div className="mt-2 flex flex-wrap gap-1.5">{freelancer.preferred_project_types.map((type) => <span key={type} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-700">{type}</span>)}</div>
                              </section> : null}

                              {!!portfolio.length && <section className="rounded-xl border border-white bg-white/65 p-3">
                                <h4 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-600"><BriefcaseBusiness className="size-3.5" aria-hidden="true" /> Portfolio</h4>
                                <div className="mt-2 space-y-2">
                                  {portfolio.slice(0, 3).map((project) => <article key={`${project.title}-${project.domain}`} className="rounded-lg border border-slate-200/70 bg-white/80 p-2.5">
                                    <p className="text-xs font-semibold text-slate-800">{project.title}</p>
                                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">{project.description}</p>
                                    <p className="mt-1 text-[10px] text-teal-900">{[project.domain, ...project.technologies.slice(0, 3)].filter(Boolean).join(' · ')}</p>
                                  </article>)}
                                </div>
                              </section>}
                            </div>
                          </motion.div>}
                        </AnimatePresence>
                      </div>
                    </motion.article>
                  )
                })}
              </section>

              {directory.total > PAGE_SIZE && <nav aria-label="Freelancer directory pages" className="glass-panel flex items-center justify-between rounded-xl border px-4 py-3">
                <button type="button" disabled={offset === 0 || directoryLoading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} className="inline-flex items-center gap-1 rounded-lg border bg-white/80 px-3 py-2 text-sm font-semibold disabled:opacity-40"><ChevronLeft className="size-4" aria-hidden="true" /> Previous</button>
                <span className="text-xs text-muted-foreground">{offset + 1}–{Math.min(offset + PAGE_SIZE, directory.total)} of {directory.total}</span>
                <button type="button" disabled={offset + PAGE_SIZE >= directory.total || directoryLoading} onClick={() => setOffset(offset + PAGE_SIZE)} className="inline-flex items-center gap-1 rounded-lg border bg-white/80 px-3 py-2 text-sm font-semibold disabled:opacity-40">Next <ChevronRight className="size-4" aria-hidden="true" /></button>
              </nav>}
            </>
          ) : (
            <section className="glass-panel rounded-2xl border border-dashed p-10 text-center">
              <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-900"><Users className="size-6" aria-hidden="true" /></span>
              <h2 className="mt-4 text-lg font-semibold">No freelancers match these filters</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">Try a broader domain, remove a skill filter, or clear your search to see more active profiles.</p>
              <button type="button" onClick={() => { const empty = { search: '', domain: '', skills: '', technologies: '', minExperience: '', maxExperience: '' }; setDraftFilters(empty); setFilters(empty); setOffset(0) }} className="mt-4 rounded-lg border bg-white/80 px-3.5 py-2 text-sm font-semibold">Clear filters</button>
            </section>
          )}

          {saveError && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{saveError}</p>}
          {saveSuccess && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{saveSuccess}</p>}
          {confirming && <section role="region" aria-label="Confirm project access changes" className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50/90 p-4">
              <div><p className="font-semibold text-amber-950">Review project access changes</p><p className="mt-1 text-sm text-amber-950/80">The selected freelancer will be able to view this project's clarification, brief, and feasibility details. Removed freelancers will lose access immediately.</p></div>
            <div className="flex items-center gap-2">
              <button type="button" disabled={saving} onClick={() => setConfirming(false)} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-950 disabled:opacity-50">Cancel</button>
              <button type="button" disabled={saving} onClick={() => void saveAssignments()} className="inline-flex items-center gap-2 rounded-lg bg-amber-900 px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}{saving ? 'Saving…' : 'Confirm changes'}</button>
            </div>
          </section>}

          <footer className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/80 bg-white/90 p-4 shadow-xl backdrop-blur-xl">
            <div><p className="text-sm font-semibold">{selectedIds.length > 1 ? `${selectedIds.length} existing freelancers selected` : `${selectedIds.length} of 1 freelancer selected`}</p><p className="mt-0.5 text-xs text-muted-foreground">Project access changes apply only after you save.</p></div>
            <button type="button" disabled={contextLoading || !assignments || saving || !changed || invalidSelectionCount} onClick={() => { setConfirming(true); setSaveError(''); setSaveSuccess('') }} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:-translate-y-0.5 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50">
              <Check className="size-4" aria-hidden="true" /> Review and save
            </button>
          </footer>
        </>
      )}
    </main>
  )
}
