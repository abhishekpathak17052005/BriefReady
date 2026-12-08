import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { motion } from 'framer-motion'
import {
  ArrowLeft,
  ArrowRight,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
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
    if (cause.status === 409) return 'The assignment list changed elsewhere. Reload the project and try again.'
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
    Promise.all([getClarificationSession(sessionId), getProjectAssignments(sessionId)])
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

  function toggleFreelancer(id: string) {
    setSaveError('')
    setSaveSuccess('')
    setConfirming(false)
    setSelectedIds((current) => current.includes(id)
      ? current.filter((selectedId) => selectedId !== id)
      : current.length < 20 ? [...current, id] : current)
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
    if (!changed || selectedIds.length > 20 || saving) return
    setSaving(true)
    setSaveError('')
    setSaveSuccess('')
    try {
      await updateProjectAssignments(sessionId, selectedIds)
      const refreshed = await getProjectAssignments(sessionId)
      setAssignments(refreshed)
      setSelectedIds(refreshed.assigned_freelancers.map((item) => item.id))
      setConfirming(false)
      setSaveSuccess(`Project access updated for ${refreshed.assigned_freelancers.length} freelancer${refreshed.assigned_freelancers.length === 1 ? '' : 's'}.`)
    } catch (cause) {
      setSaveError(requestError(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 pb-28">
      <Link
        href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}`}
        className="inline-flex w-fit items-center gap-2 rounded-lg px-1 py-1 text-sm font-semibold text-muted-foreground transition hover:text-primary"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> Back to project
      </Link>

      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-800 px-6 py-8 text-white shadow-xl md:px-10 md:py-10">
        <div className="pointer-events-none absolute -right-16 -top-28 size-80 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -right-2 -top-14 size-56 rounded-full border border-white/10" />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div className="max-w-3xl">
            <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-emerald-100">
              <Sparkles className="size-4" aria-hidden="true" /> Project team
            </p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight md:text-4xl">Find the right freelancer</h1>
            <p className="mt-3 max-w-2xl text-base leading-relaxed text-emerald-50/90">
              Compare real profile expertise, portfolio work, and time on BriefReady. Only the freelancers you assign can access this project.
            </p>
            {projectSummary && <p className="mt-4 line-clamp-2 max-w-2xl rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-sm text-white/90">{projectSummary}</p>}
          </div>
          <div className="flex items-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur">
            <Users className="size-5 text-emerald-200" aria-hidden="true" />
            <div><p className="text-2xl font-bold leading-none">{directory?.total ?? '—'}</p><p className="mt-1 text-[11px] text-emerald-50/80">active profiles</p></div>
          </div>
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
          <section className="glass-panel rounded-2xl border p-5 md:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">Freelancer directory</p>
                <h2 className="mt-1 text-2xl font-semibold tracking-tight">Explore active professionals</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">Narrow the list by expertise, skills, tools, or experience. Open a profile for the full portfolio.</p>
              </div>
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50/75 px-3.5 py-2 text-sm font-semibold text-emerald-900">
                <ShieldCheck className="size-4" aria-hidden="true" /> Active profiles only
              </span>
            </div>
            <form onSubmit={applyFilters} className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <label className="relative md:col-span-2 xl:col-span-3">
                <span className="sr-only">Search by name</span>
                <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <input value={draftFilters.search} onChange={(event) => setDraftFilters((old) => ({ ...old, search: event.target.value }))} maxLength={120} placeholder="Search by freelancer name" className="h-12 w-full rounded-xl border border-white/80 bg-white/75 pl-12 pr-4 text-sm shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-sm font-semibold text-foreground">Area of expertise
                <input value={draftFilters.domain} onChange={(event) => setDraftFilters((old) => ({ ...old, domain: event.target.value }))} maxLength={100} placeholder="e.g. Healthcare" className="mt-2 h-12 w-full rounded-xl border bg-white/75 px-4 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-sm font-semibold text-foreground">Skills
                <input value={draftFilters.skills} onChange={(event) => setDraftFilters((old) => ({ ...old, skills: event.target.value }))} maxLength={500} placeholder="React, API design" className="mt-2 h-12 w-full rounded-xl border bg-white/75 px-4 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-sm font-semibold text-foreground">Technologies
                <input value={draftFilters.technologies} onChange={(event) => setDraftFilters((old) => ({ ...old, technologies: event.target.value }))} maxLength={500} placeholder="Python, PostgreSQL" className="mt-2 h-12 w-full rounded-xl border bg-white/75 px-4 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-sm font-semibold text-foreground">Minimum experience
                <input type="number" min="0" max="60" value={draftFilters.minExperience} onChange={(event) => setDraftFilters((old) => ({ ...old, minExperience: event.target.value }))} placeholder="Any" className="mt-2 h-12 w-full rounded-xl border bg-white/75 px-4 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="text-sm font-semibold text-foreground">Maximum experience
                <input type="number" min="0" max="60" value={draftFilters.maxExperience} onChange={(event) => setDraftFilters((old) => ({ ...old, maxExperience: event.target.value }))} placeholder="Any" className="mt-2 h-12 w-full rounded-xl border bg-white/75 px-4 text-sm font-normal text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <button type="submit" className="inline-flex h-12 items-center justify-center gap-2 self-end rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <Search className="size-4" aria-hidden="true" /> Apply filters
              </button>
            </form>
            {filterError && <p role="alert" className="mt-3 text-sm text-destructive">{filterError}</p>}
            <p className="mt-4 text-sm text-muted-foreground">Separate multiple skills or technologies with commas. Changes to project access apply only after you save.</p>
          </section>

          {!!assignments?.assigned_freelancers.length && (
            <section className="glass-panel rounded-2xl border p-5 md:p-6" aria-labelledby="current-project-team">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">Project team</p><h2 id="current-project-team" className="mt-1 text-lg font-semibold">Currently assigned <span className="text-muted-foreground">({selectedIds.length} selected)</span></h2></div>
                <p className="text-xs text-muted-foreground">Inactive existing assignments are preserved unless you remove them.</p>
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
                  const canAdd = selected || selectedIds.length < 20
                  const domains = [...(freelancer.primary_domains ?? []), ...(freelancer.secondary_domains ?? [])]
                  const skills = freelancer.skills ?? []
                  const technologies = freelancer.technologies_and_tools ?? []
                  const membership = memberTenure(freelancer.joined_at)
                  const portfolio = freelancer.portfolio_preview?.[0]
                  return (
                    <motion.article
                      key={freelancer.id}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      whileHover={{ y: -3 }}
                      transition={{ duration: 0.3, delay: Math.min(index * 0.045, 0.24), ease: EASE_OUT }}
                      className={`glass-panel flex flex-col overflow-hidden rounded-3xl border shadow-sm transition-shadow duration-200 hover:shadow-xl ${selected ? 'border-emerald-300 ring-1 ring-emerald-200/80' : 'border-white/80'}`}
                    >
                      <div className="h-1.5 bg-gradient-to-r from-emerald-700 via-teal-500 to-cyan-400" />
                      <div className="flex flex-1 flex-col p-5 md:p-6">
                        <div className="flex items-start gap-3.5">
                          <input
                            aria-label={`${selected ? 'Remove' : 'Assign'} ${freelancer.full_name}`}
                            type="checkbox"
                            checked={selected}
                            disabled={saving || (!canAdd && !selected)}
                            onChange={() => toggleFreelancer(freelancer.id)}
                            className="mt-5 size-5 shrink-0 rounded accent-emerald-700"
                          />
                          {freelancer.photo_url ? <img src={freelancer.photo_url} alt="" className="size-14 shrink-0 rounded-2xl object-cover ring-2 ring-white shadow-sm" /> : <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-100 to-teal-100 text-base font-bold text-emerald-950 ring-2 ring-white shadow-sm" aria-hidden="true">{initials(freelancer.full_name)}</span>}
                          <div className="min-w-0 flex-1">
                            <h3 className="truncate text-lg font-semibold tracking-tight text-foreground">{freelancer.full_name}</h3>
                            <p className="mt-1 line-clamp-2 min-h-10 text-sm leading-relaxed text-muted-foreground">{freelancer.headline || 'Professional freelancer on BriefReady'}</p>
                          </div>
                          <span className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${selected ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-600'}`}>
                            {selected ? isAssigned ? 'Assigned' : 'Selected' : 'Available'}
                          </span>
                        </div>

                        <div className="mt-5 flex flex-wrap gap-2.5">
                          <div className="min-w-[9.5rem] flex-1 rounded-2xl border border-emerald-100 bg-gradient-to-br from-emerald-50 to-white/80 p-3.5">
                            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-emerald-950"><CalendarDays className="size-4" aria-hidden="true" /> Platform tenure</div>
                            <p className="mt-1.5 text-base font-bold text-emerald-950">{membership.tenure}</p>
                            <p className="mt-0.5 text-xs text-emerald-900/70">Member since {membership.date}</p>
                          </div>
                          <div className="min-w-[9.5rem] flex-1 rounded-2xl border border-slate-200 bg-white/70 p-3.5">
                            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600"><Star className="size-4" aria-hidden="true" /> Project reviews</div>
                            <p className="mt-1.5 text-base font-bold text-slate-700">Not available yet</p>
                            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Verified platform ratings are not recorded yet.</p>
                          </div>
                        </div>

                        <div className="mt-4">
                          <p className="text-xs font-bold uppercase tracking-[0.13em] text-muted-foreground">Areas of expertise</p>
                          <div className="mt-2.5 flex min-h-7 flex-wrap gap-2">
                            {domains.slice(0, 4).map((domain) => <span key={domain} className="rounded-full border border-teal-100 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-900">{domain}</span>)}
                            {!domains.length && <span className="text-sm text-muted-foreground">Expertise not listed on this profile</span>}
                          </div>
                        </div>

                        <div className="mt-3">
                          <p className="text-xs font-bold uppercase tracking-[0.13em] text-muted-foreground">Skills &amp; tools</p>
                          <div className="mt-2.5 flex min-h-7 flex-wrap gap-2">
                            {[...skills, ...technologies].slice(0, 7).map((item) => <span key={item} className="rounded-lg border border-white bg-white/75 px-2.5 py-1.5 text-xs font-medium text-slate-700">{item}</span>)}
                            {!skills.length && !technologies.length && <span className="text-sm text-muted-foreground">Skills and tools not listed</span>}
                          </div>
                          <p className="mt-3 text-sm text-muted-foreground">{freelancer.years_of_experience === null || freelancer.years_of_experience === undefined ? 'Years of experience not provided' : `${freelancer.years_of_experience} years of professional experience`}</p>
                        </div>

                        {portfolio && <div className="mt-5 rounded-2xl border border-white bg-white/60 p-4">
                          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-600"><BriefcaseBusiness className="size-4" aria-hidden="true" /> Portfolio highlight</p>
                          <p className="mt-2 truncate text-base font-semibold">{portfolio.title}</p>
                          <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{portfolio.description}</p>
                        </div>}

                        <div className="mt-auto flex items-center justify-between gap-3 border-t border-slate-200/70 pt-5">
                          <Link href={`/dashboard/freelancers/${encodeURIComponent(freelancer.id)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-semibold text-emerald-900 transition hover:bg-emerald-50">View full profile <ArrowRight className="size-4" aria-hidden="true" /></Link>
                          <span className="text-xs text-muted-foreground">{freelancer.years_of_experience != null ? `${freelancer.years_of_experience} yrs experience` : 'Profile details'}</span>
                        </div>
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
          {confirming && <section role="region" aria-label="Confirm assignment changes" className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50/90 p-4">
            <div><p className="font-semibold text-amber-950">Review project access changes</p><p className="mt-1 text-sm text-amber-950/80">Saving replaces the full assignment list with {selectedIds.length} selected freelancer{selectedIds.length === 1 ? '' : 's'}. {selectedIds.length === 0 ? 'No freelancer will retain project access.' : 'Unselected freelancers will lose access immediately.'}</p></div>
            <div className="flex items-center gap-2">
              <button type="button" disabled={saving} onClick={() => setConfirming(false)} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-950 disabled:opacity-50">Cancel</button>
              <button type="button" disabled={saving} onClick={() => void saveAssignments()} className="inline-flex items-center gap-2 rounded-lg bg-amber-900 px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}{saving ? 'Saving…' : 'Confirm changes'}</button>
            </div>
          </section>}

          <footer className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/80 bg-white/90 p-4 shadow-xl backdrop-blur-xl">
            <div><p className="text-sm font-semibold">{selectedIds.length} of 20 freelancers selected</p><p className="mt-0.5 text-xs text-muted-foreground">Project access changes only after you save.</p></div>
            <button type="button" disabled={contextLoading || !assignments || saving || !changed || selectedIds.length > 20} onClick={() => { setConfirming(true); setSaveError(''); setSaveSuccess('') }} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:-translate-y-0.5 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50">
              <Check className="size-4" aria-hidden="true" /> Review and save
            </button>
          </footer>
        </>
      )}
    </main>
  )
}
