import { useEffect, useState, type FormEvent } from 'react'
import * as ReactRouterDom from 'react-router-dom'
import { ArrowUpRight, BriefcaseBusiness, Search, Sparkles, Star, Users } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { defaultMarketplaceFilters, MarketplaceFilterFields, marketplaceDirectoryOptions } from '@/components/app/marketplace-filter-fields'
import {
  ApiRequestError,
  createOrResumeProposalDraft,
  freelancerRatingLabel,
  getFreelancerRecommendations,
  listClarificationSessions,
  listFreelancers,
  type FreelancerDirectoryResponse,
  type FreelancerOption,
  type FreelancerRecommendationsResponse,
  type ProjectListResponse,
} from '@/lib/clarification-api'
import { getClientProposalResumeTarget } from '@/lib/proposal-resume'

const PAGE_SIZE = 12
const routerExports = ReactRouterDom as unknown as {
  useNavigate?: typeof ReactRouterDom.useNavigate
  default?: { useNavigate?: typeof ReactRouterDom.useNavigate }
}
const useNavigate = (routerExports.useNavigate ?? routerExports.default?.useNavigate)!

function errorMessage(cause: unknown, fallback: string) {
  if (cause instanceof ApiRequestError && cause.status === 403) return 'Freelancer discovery is available to client and admin accounts.'
  return cause instanceof Error ? cause.message : fallback
}

function FreelancerCard({ freelancer, reasons, onChoose }: {
  freelancer: FreelancerOption
  reasons?: string[]
  onChoose: (freelancer: FreelancerOption) => void
}) {
  const name = freelancer.team?.name ?? freelancer.full_name
  const domains = [...new Set([...(freelancer.primary_domains ?? []), ...(freelancer.secondary_domains ?? [])])]
  const tags = [...new Set([...(freelancer.skills ?? []), ...(freelancer.technologies_and_tools ?? [])])]
  return (
    <article className="glass-panel flex flex-col rounded-2xl border p-5 transition duration-200 hover:-translate-y-0.5 hover:shadow-lg">
      <div className="flex items-start gap-3">
        {freelancer.photo_url ? (
          <img src={freelancer.photo_url} alt="" className="size-12 rounded-full object-cover" />
        ) : (
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-emerald-100 font-semibold text-emerald-900" aria-hidden="true">
            {freelancer.full_name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="break-words font-semibold">{name}</h3>
          {freelancer.team && <p className="mt-1 text-xs text-muted-foreground">Team of {freelancer.team.size} · Led by {freelancer.full_name}</p>}
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{freelancer.headline || 'BriefReady freelancer'}</p>
        </div>
        {typeof freelancer.years_of_experience === 'number' && (
          <span className="shrink-0 rounded-full border bg-white/60 px-2 py-1 text-xs text-muted-foreground">
            {freelancer.years_of_experience} yrs{freelancer.team ? ' (lead)' : ''}
          </span>
        )}
      </div>

      {freelancer.team?.summary && <p className="mt-3 whitespace-pre-wrap break-words text-sm text-muted-foreground">{freelancer.team.summary}</p>}
      <div className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
        <Star className="size-4 text-amber-600" aria-hidden="true" />
        {freelancerRatingLabel(freelancer)}{freelancer.team && !!freelancer.rating_count ? ' for the team lead' : ''}
      </div>

      {!!domains.length && <div className="mt-4 flex flex-wrap gap-1.5">
        {domains.slice(0, 4).map((domain) => <span key={domain} className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-900">{domain}</span>)}
      </div>}
      {!!tags.length && <div className="mt-3 flex flex-wrap gap-1.5">
        {tags.slice(0, 7).map((tag) => <span key={tag} className="rounded-md border bg-white/60 px-2 py-1 text-[11px] text-muted-foreground">{tag}</span>)}
        {tags.length > 7 && <span className="px-1 py-1 text-[11px] text-muted-foreground">+{tags.length - 7}</span>}
      </div>}

      {!!reasons?.length && <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3">
        <p className="mb-1.5 text-xs font-semibold text-emerald-950">Why this freelancer</p>
        <ul className="space-y-1 text-xs leading-relaxed text-emerald-950/80">{reasons.map((reason) => <li key={reason}>• {reason}</li>)}</ul>
      </div>}

      {!!freelancer.portfolio_preview?.length && <div className="mt-4 space-y-2">
        {freelancer.portfolio_preview.slice(0, 2).map((project) => (
          <div key={`${project.title}-${project.domain}`} className="rounded-xl border border-white/70 bg-white/45 p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold"><BriefcaseBusiness className="size-3.5 text-emerald-800" />{project.title}</div>
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{project.description}</p>
            {!!project.technologies.length && <p className="mt-1.5 text-[11px] text-muted-foreground">{project.technologies.slice(0, 4).join(' · ')}</p>}
          </div>
        ))}
      </div>}

      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-5">
        <Link href={`/dashboard/freelancers/${encodeURIComponent(freelancer.id)}`} className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-900 hover:underline">
          View profile <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
        <button type="button" onClick={() => onChoose(freelancer)} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-950">
          Choose project
        </button>
      </div>
    </article>
  )
}

export function FreelancerDiscoveryPage() {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [domain, setDomain] = useState('')
  const [skills, setSkills] = useState('')
  const [technologies, setTechnologies] = useState('')
  const [minExperience, setMinExperience] = useState('')
  const [maxExperience, setMaxExperience] = useState('')
  const [marketplaceFilters, setMarketplaceFilters] = useState(defaultMarketplaceFilters)
  const [appliedFilters, setAppliedFilters] = useState({ search: '', domain: '', skills: '', technologies: '', min: '', max: '', ...defaultMarketplaceFilters })
  const [offset, setOffset] = useState(0)
  const [result, setResult] = useState<FreelancerDirectoryResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filterError, setFilterError] = useState('')
  const [description, setDescription] = useState('')
  const [recommendations, setRecommendations] = useState<FreelancerRecommendationsResponse | null>(null)
  const [matching, setMatching] = useState(false)
  const [matchingError, setMatchingError] = useState('')
  const [recipient, setRecipient] = useState<FreelancerOption | null>(null)
  const [projects, setProjects] = useState<ProjectListResponse | null>(null)
  const [projectOffset, setProjectOffset] = useState(0)
  const [projectId, setProjectId] = useState('')
  const [projectLoading, setProjectLoading] = useState(false)
  const [projectError, setProjectError] = useState('')
  const [startingProposal, setStartingProposal] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setResult(null)
    listFreelancers({
      offset,
      limit: PAGE_SIZE,
      search: appliedFilters.search,
      domain: appliedFilters.domain,
      skills: appliedFilters.skills,
      technologies: appliedFilters.technologies,
      min_experience: appliedFilters.min ? Number(appliedFilters.min) : undefined,
      max_experience: appliedFilters.max ? Number(appliedFilters.max) : undefined,
      ...marketplaceDirectoryOptions(appliedFilters),
    })
      .then((page) => { if (active) setResult(page) })
      .catch((cause) => { if (active) setError(errorMessage(cause, 'Freelancers could not be loaded.')) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [offset, appliedFilters])

  useEffect(() => {
    if (!recipient) return
    let active = true
    setProjectId('')
    setProjects(null)
    setProjectError('')
    setProjectLoading(true)
    listClarificationSessions({ scope: 'owned', limit: PAGE_SIZE, offset: projectOffset })
      .then((page) => { if (active) setProjects(page) })
      .catch((cause) => { if (active) setProjectError(errorMessage(cause, 'Your projects could not be loaded.')) })
      .finally(() => { if (active) setProjectLoading(false) })
    return () => { active = false }
  }, [recipient, projectOffset])

  useEffect(() => {
    if (recipient) document.getElementById('marketplace-project-picker')?.focus()
  }, [recipient])

  function chooseProject(freelancer: FreelancerOption) {
    if (startingProposal) return
    setProjectOffset(0)
    setRecipient({ ...freelancer })
  }

  async function openProposal(event: FormEvent) {
    event.preventDefault()
    if (!recipient || !projectId || projectLoading || startingProposal) return
    setStartingProposal(true)
    setProjectError('')
    try {
      const draft = await createOrResumeProposalDraft(projectId, { freelancer_id: recipient.id })
      navigate(getClientProposalResumeTarget(draft).path)
    } catch (cause) {
      setProjectError(errorMessage(cause, 'The proposal workspace could not be opened.'))
    } finally {
      setStartingProposal(false)
    }
  }

  function applyFilters(event: FormEvent) {
    event.preventDefault()
    if (minExperience && maxExperience && Number(minExperience) > Number(maxExperience)) {
      setFilterError('Minimum experience must be less than or equal to maximum experience.')
      return
    }
    setFilterError('')
    setOffset(0)
    setAppliedFilters({ search, domain, skills, technologies, min: minExperience, max: maxExperience, ...marketplaceFilters })
  }

  async function findMatches(event: FormEvent) {
    event.preventDefault()
    if (matching || description.trim().length < 20) return
    setMatching(true)
    setMatchingError('')
    setRecommendations(null)
    try {
      setRecommendations(await getFreelancerRecommendations(description.trim()))
    } catch (cause) {
      setMatchingError(errorMessage(cause, 'Recommendations could not be generated. Please try again.'))
    } finally {
      setMatching(false)
    }
  }

  const hints = recommendations?.requirements
  return (
    <section className="@container flex min-w-0 flex-col gap-5">
      <header className="glass-panel rounded-2xl border p-4 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Client workspace</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight md:text-3xl">Freelancer Marketplace</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">Find freelancers and development teams by expertise, experience, and project reviews.</p>
        <form onSubmit={applyFilters} className="mt-5 grid gap-3 @min-[30rem]:grid-cols-2 @min-[50rem]:grid-cols-3">
          <label className="relative col-span-full block min-w-0">
            <span className="sr-only">Search by freelancer or team name</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by freelancer or team name" maxLength={120} className="h-11 w-full rounded-xl border border-white/80 bg-white/75 pl-10 pr-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          </label>
          <label className="text-xs font-medium text-muted-foreground">Domain
            <input value={domain} onChange={(event) => setDomain(event.target.value)} placeholder="e.g. Healthcare" maxLength={100} className="mt-1.5 h-10 w-full rounded-lg border bg-white/75 px-3 text-sm text-foreground" />
          </label>
          <label className="text-xs font-medium text-muted-foreground">Skills (comma separated)
            <input value={skills} onChange={(event) => setSkills(event.target.value)} placeholder="e.g. React, API design" maxLength={500} className="mt-1.5 h-10 w-full rounded-lg border bg-white/75 px-3 text-sm text-foreground" />
          </label>
          <label className="text-xs font-medium text-muted-foreground">Technologies (comma separated)
            <input value={technologies} onChange={(event) => setTechnologies(event.target.value)} placeholder="e.g. Python, PostgreSQL" maxLength={500} className="mt-1.5 h-10 w-full rounded-lg border bg-white/75 px-3 text-sm text-foreground" />
          </label>
          <label className="text-xs font-medium text-muted-foreground">Minimum experience
            <input type="number" min="0" max="60" value={minExperience} onChange={(event) => setMinExperience(event.target.value)} placeholder="Any" className="mt-1.5 h-10 w-full rounded-lg border bg-white/75 px-3 text-sm text-foreground" />
          </label>
          <label className="text-xs font-medium text-muted-foreground">Maximum experience
            <input type="number" min="0" max="60" value={maxExperience} onChange={(event) => setMaxExperience(event.target.value)} placeholder="Any" className="mt-1.5 h-10 w-full rounded-lg border bg-white/75 px-3 text-sm text-foreground" />
          </label>
          <MarketplaceFilterFields filters={marketplaceFilters} onChange={(changes) => setMarketplaceFilters((current) => ({ ...current, ...changes }))} />
          <div className="flex items-end"><button type="submit" className="h-10 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white transition hover:bg-emerald-900">Apply filters</button></div>
        </form>
        {filterError && <p role="alert" className="mt-3 text-sm text-destructive">{filterError}</p>}
      </header>

      {recipient && (
        <section id="marketplace-project-picker" tabIndex={-1} className="glass-panel scroll-mt-24 rounded-2xl border p-5 focus:outline-none" aria-labelledby="marketplace-project-picker-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="marketplace-project-picker-title" className="font-semibold">Choose a project for {recipient.team?.name ?? recipient.full_name}</h2>
              <p className="mt-1 text-sm text-muted-foreground">You can review your terms before sending the proposal.{recipient.team && ` The invitation goes to ${recipient.full_name}, the team lead.`}</p>
            </div>
            <button type="button" disabled={startingProposal} onClick={() => setRecipient(null)} className="rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-50">Cancel</button>
          </div>
          {projectLoading && <p role="status" className="mt-3 text-sm text-muted-foreground">Loading your projects…</p>}
          {projectError && <p role="alert" className="mt-3 text-sm text-destructive">
            {projectError}{' '}
            {!projects && <button className="underline" type="button" onClick={() => chooseProject(recipient)}>Try again</button>}
            {projectId && <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(projectId)}/feasibility`} className="font-semibold underline">Open project feasibility</Link>}
          </p>}
          {projects?.items.length ? (
            <form onSubmit={openProposal} className="mt-4">
              <div className="flex flex-wrap items-end gap-3">
                <label className="min-w-0 flex-1 basis-60 text-xs font-semibold">
                  Your project
                  <select required className="mt-1.5 h-10 w-full rounded-lg border bg-white/75 px-3 text-sm font-normal" value={projectId} disabled={startingProposal} onChange={(event) => { setProjectId(event.target.value); setProjectError('') }}>
                    <option value="">Select a project</option>
                    {projects.items.map((project) => <option key={project.session_id} value={project.session_id}>{project.original_request.trim().split(/\r?\n/)[0].slice(0, 110) || 'Untitled project'}</option>)}
                  </select>
                </label>
                <button type="submit" disabled={!projectId || startingProposal} className="h-10 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white disabled:opacity-50">
                  {startingProposal ? 'Opening proposal…' : 'Open proposal'}
                </button>
              </div>
              {projects.total > PAGE_SIZE && <nav aria-label="Your project pages" className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                <button type="button" disabled={!projectOffset || startingProposal} onClick={() => setProjectOffset(Math.max(0, projectOffset - PAGE_SIZE))} className="rounded-lg border px-2 py-1 disabled:opacity-40">Previous projects</button>
                <span>Page {Math.floor(projectOffset / PAGE_SIZE) + 1} of {Math.ceil(projects.total / PAGE_SIZE)}</span>
                <button type="button" disabled={projectOffset + PAGE_SIZE >= projects.total || startingProposal} onClick={() => setProjectOffset(projectOffset + PAGE_SIZE)} className="rounded-lg border px-2 py-1 disabled:opacity-40">Next projects</button>
              </nav>}
            </form>
          ) : projects && <p className="mt-3 text-sm text-muted-foreground">No projects on this page. <Link href="/dashboard/new" className="font-semibold underline">Create a project</Link>{projectOffset > 0 && <button className="ml-3 underline" type="button" onClick={() => setProjectOffset(0)}>First page</button>}</p>}
        </section>
      )}

      <section className="glass-panel rounded-2xl border p-5 md:p-6">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-900"><Sparkles className="size-5" aria-hidden="true" /></span>
          <div className="min-w-0"><h2 className="font-semibold">Match freelancers to a project</h2><p className="mt-1 text-sm text-muted-foreground">Describe your project to see providers with relevant skills and experience.</p></div>
        </div>
        <form onSubmit={findMatches} className="mt-4 space-y-3">
          <label className="sr-only" htmlFor="freelancer-project-description">Project description</label>
          <textarea id="freelancer-project-description" aria-describedby="marketplace-description-help" value={description} onChange={(event) => setDescription(event.target.value)} minLength={20} maxLength={5000} required rows={4} placeholder="Describe the project, its goals, and any skills or technologies you already know you need…" className="w-full resize-y rounded-xl border bg-white/75 p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span id="marketplace-description-help" className="text-xs text-muted-foreground">
              {description.trim() && description.trim().length < 20 ? `Add ${20 - description.trim().length} more characters to find matches.` : 'Use 20–5,000 characters.'}
            </span>
            <button type="submit" disabled={matching || description.trim().length < 20} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 @min-[30rem]:w-auto"><Sparkles className="size-4 shrink-0" aria-hidden="true" />{matching ? 'Finding matches…' : 'Recommend freelancers'}</button>
          </div>
        </form>
        {matchingError && <p role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{matchingError}</p>}
        {recommendations && <div className="mt-5 space-y-4 border-t pt-4">
          <p className="text-sm text-muted-foreground">Requirement extraction: {recommendations.extraction_method === 'gemini' ? 'Gemini' : 'deterministic profile-term fallback'}.</p>
          {hints && <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border bg-white/45 p-3"><p className="text-xs font-semibold">Stated by you</p><p className="mt-1 text-xs text-muted-foreground">{[...hints.explicit_skills, ...hints.explicit_technologies].join(' · ') || 'No specific skills or technologies detected.'}</p>{hints.project_domain && <p className="mt-1 text-xs text-muted-foreground">Domain: {hints.project_domain}</p>}</div>
            <div className="rounded-xl border bg-amber-50/50 p-3"><p className="text-xs font-semibold">AI suggestions (optional)</p><p className="mt-1 text-xs text-muted-foreground">{[...hints.suggested_skills, ...hints.suggested_technologies].join(' · ') || 'No additional suggestions.'}</p></div>
          </div>}
          {recommendations.recommendations.length ? <div className="grid gap-4 @min-[40rem]:grid-cols-2">{recommendations.recommendations.map(({ freelancer, reasons }) => <FreelancerCard key={freelancer.id} freelancer={freelancer} reasons={reasons} onChoose={chooseProject} />)}</div> : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No active profiles matched the extracted expertise. Try broadening the project description or browse the directory below.</p>}
        </div>}
      </section>

      <div className="flex items-center justify-between gap-3">
        <div><h2 className="text-lg font-semibold">Available freelancers and teams</h2></div>
        {result && <span className="text-sm text-muted-foreground">{result.total} result{result.total === 1 ? '' : 's'}</span>}
      </div>
      {error ? <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error} <button type="button" className="underline" onClick={() => setAppliedFilters((current) => ({ ...current }))}>Try again</button></p>
        : loading ? <div role="status" className="glass-panel animate-pulse rounded-xl border p-6 text-sm text-muted-foreground">Loading available profiles…</div> : result?.items.length ? (
          <div className="grid gap-4 @min-[34rem]:grid-cols-2 @min-[58rem]:grid-cols-3">{result.items.map((freelancer) => <FreelancerCard key={freelancer.id} freelancer={freelancer} onChoose={chooseProject} />)}</div>
        ) : <div className="glass-panel rounded-2xl border border-dashed p-10 text-center"><Users className="mx-auto size-8 text-muted-foreground" aria-hidden="true" /><h3 className="mt-3 font-semibold">No profiles found</h3><p className="mt-1 text-sm text-muted-foreground">Try broadening your filters.</p></div>}
      {result && (offset > 0 || result.total > PAGE_SIZE) && <nav aria-label="Freelancer pages" className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" disabled={loading || offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} className="rounded-lg border bg-white/75 px-3 py-2 text-sm disabled:opacity-40">Previous</button>
        <span className="text-xs text-muted-foreground">{result && result.total > 0 ? `${offset + 1}–${Math.min(offset + PAGE_SIZE, result.total)} of ${result.total}` : '0 results'}</span>
        <button type="button" disabled={loading || !result || offset + PAGE_SIZE >= result.total} onClick={() => setOffset(offset + PAGE_SIZE)} className="rounded-lg border bg-white/75 px-3 py-2 text-sm disabled:opacity-40">Next</button>
      </nav>}
    </section>
  )
}
