import { useEffect, useState, type FormEvent } from 'react'
import { ArrowUpRight, BriefcaseBusiness, Search, Sparkles, Users } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import {
  ApiRequestError,
  getFreelancerRecommendations,
  listFreelancers,
  type FreelancerDirectoryResponse,
  type FreelancerRecommendationsResponse,
} from '@/lib/clarification-api'

const PAGE_SIZE = 12

function errorMessage(cause: unknown, fallback: string) {
  if (cause instanceof ApiRequestError && cause.status === 403) return 'Freelancer discovery is available to client and admin accounts.'
  return cause instanceof Error ? cause.message : fallback
}

function FreelancerCard({ freelancer, reasons }: {
  freelancer: FreelancerDirectoryResponse['items'][number]
  reasons?: string[]
}) {
  const domains = [...(freelancer.primary_domains ?? []), ...(freelancer.secondary_domains ?? [])]
  const tags = [...(freelancer.skills ?? []), ...(freelancer.technologies_and_tools ?? [])]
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
          <h3 className="truncate font-semibold">{freelancer.full_name}</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{freelancer.headline || 'BriefReady freelancer'}</p>
        </div>
        {typeof freelancer.years_of_experience === 'number' && (
          <span className="shrink-0 rounded-full border bg-white/60 px-2 py-1 text-xs text-muted-foreground">
            {freelancer.years_of_experience} yrs
          </span>
        )}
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

      <Link href={`/dashboard/freelancers/${encodeURIComponent(freelancer.id)}`} className="mt-auto inline-flex items-center gap-1 pt-5 text-sm font-semibold text-emerald-900 hover:underline">
        View public profile <ArrowUpRight className="size-4" aria-hidden="true" />
      </Link>
    </article>
  )
}

export function FreelancerDiscoveryPage() {
  const [search, setSearch] = useState('')
  const [domain, setDomain] = useState('')
  const [skills, setSkills] = useState('')
  const [technologies, setTechnologies] = useState('')
  const [minExperience, setMinExperience] = useState('')
  const [maxExperience, setMaxExperience] = useState('')
  const [appliedFilters, setAppliedFilters] = useState({ search: '', domain: '', skills: '', technologies: '', min: '', max: '' })
  const [offset, setOffset] = useState(0)
  const [result, setResult] = useState<FreelancerDirectoryResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [description, setDescription] = useState('')
  const [recommendations, setRecommendations] = useState<FreelancerRecommendationsResponse | null>(null)
  const [matching, setMatching] = useState(false)
  const [matchingError, setMatchingError] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    listFreelancers({
      offset,
      limit: PAGE_SIZE,
      search: appliedFilters.search,
      domain: appliedFilters.domain,
      skills: appliedFilters.skills,
      technologies: appliedFilters.technologies,
      min_experience: appliedFilters.min ? Number(appliedFilters.min) : undefined,
      max_experience: appliedFilters.max ? Number(appliedFilters.max) : undefined,
    })
      .then((page) => { if (active) setResult(page) })
      .catch((cause) => { if (active) setError(errorMessage(cause, 'Freelancers could not be loaded.')) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [offset, appliedFilters])

  function applyFilters(event: FormEvent) {
    event.preventDefault()
    setOffset(0)
    setAppliedFilters({ search, domain, skills, technologies, min: minExperience, max: maxExperience })
  }

  async function findMatches(event: FormEvent) {
    event.preventDefault()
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
    <section className="flex flex-col gap-5">
      <header className="glass-panel rounded-2xl border p-6 md:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Client workspace</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight md:text-3xl">Find Freelancers</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">Search active professional profiles or describe your project to see relevant expertise and portfolio experience.</p>
        <form onSubmit={applyFilters} className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <label className="relative block md:col-span-2 xl:col-span-3">
            <span className="sr-only">Search freelancers by name</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by freelancer name" maxLength={120} className="h-11 w-full rounded-xl border border-white/80 bg-white/75 pl-10 pr-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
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
          <div className="flex items-end"><button type="submit" className="h-10 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white transition hover:bg-emerald-900">Apply filters</button></div>
        </form>
      </header>

      <section className="glass-panel rounded-2xl border p-5 md:p-6">
        <div className="flex items-start gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-900"><Sparkles className="size-5" aria-hidden="true" /></span>
          <div><h2 className="font-semibold">Match freelancers to a project</h2><p className="mt-1 text-sm text-muted-foreground">AI separates what you stated from optional suggestions. Suggestions never become confirmed requirements.</p></div>
        </div>
        <form onSubmit={findMatches} className="mt-4 space-y-3">
          <label className="sr-only" htmlFor="freelancer-project-description">Project description</label>
          <textarea id="freelancer-project-description" value={description} onChange={(event) => setDescription(event.target.value)} minLength={20} maxLength={5000} rows={4} placeholder="Describe the project, its goals, and any skills or technologies you already know you need…" className="w-full resize-y rounded-xl border bg-white/75 p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          <div className="flex flex-wrap items-center justify-between gap-3"><span className="text-xs text-muted-foreground">20–5,000 characters. Unstated implementation choices remain suggestions.</span><button type="submit" disabled={matching || description.trim().length < 20} className="inline-flex items-center gap-2 rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"><Sparkles className="size-4" aria-hidden="true" />{matching ? 'Finding matches…' : 'Recommend freelancers'}</button></div>
        </form>
        {matchingError && <p role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{matchingError}</p>}
        {recommendations && <div className="mt-5 space-y-4 border-t pt-4">
          <p className="text-sm text-muted-foreground">Requirement extraction: {recommendations.extraction_method === 'gemini' ? 'Gemini' : 'deterministic profile-term fallback'}.</p>
          {hints && <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border bg-white/45 p-3"><p className="text-xs font-semibold">Stated by you</p><p className="mt-1 text-xs text-muted-foreground">{[...hints.explicit_skills, ...hints.explicit_technologies].join(' · ') || 'No specific skills or technologies detected.'}</p>{hints.project_domain && <p className="mt-1 text-xs text-muted-foreground">Domain: {hints.project_domain}</p>}</div>
            <div className="rounded-xl border bg-amber-50/50 p-3"><p className="text-xs font-semibold">AI suggestions (optional)</p><p className="mt-1 text-xs text-muted-foreground">{[...hints.suggested_skills, ...hints.suggested_technologies].join(' · ') || 'No additional suggestions.'}</p></div>
          </div>}
          {recommendations.recommendations.length ? <div className="grid gap-4 lg:grid-cols-2">{recommendations.recommendations.map(({ freelancer, reasons }) => <FreelancerCard key={freelancer.id} freelancer={freelancer} reasons={reasons} />)}</div> : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No active profiles matched the extracted expertise. Try broadening the project description or browse the directory below.</p>}
        </div>}
      </section>

      <div className="flex items-center justify-between gap-3">
        <div><h2 className="text-lg font-semibold">Active freelancers</h2><p className="text-xs text-muted-foreground">Only active accounts available for new work appear here.</p></div>
        {result && <span className="text-sm text-muted-foreground">{result.total} result{result.total === 1 ? '' : 's'}</span>}
      </div>
      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</p>}
      {loading ? <div role="status" className="glass-panel animate-pulse rounded-xl border p-6 text-sm text-muted-foreground">Loading available freelancer profiles…</div> : result?.items.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{result.items.map((freelancer) => <FreelancerCard key={freelancer.id} freelancer={freelancer} />)}</div>
      ) : <div className="glass-panel rounded-2xl border border-dashed p-10 text-center"><Users className="mx-auto size-8 text-muted-foreground" aria-hidden="true" /><h3 className="mt-3 font-semibold">No active freelancers found</h3><p className="mt-1 text-sm text-muted-foreground">Try broadening your filters or check back later.</p></div>}
      <nav aria-label="Freelancer pages" className="flex items-center justify-between">
        <button type="button" disabled={loading || offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} className="rounded-lg border bg-white/75 px-3 py-2 text-sm disabled:opacity-40">Previous</button>
        <span className="text-xs text-muted-foreground">{result && result.total > 0 ? `${offset + 1}–${Math.min(offset + PAGE_SIZE, result.total)} of ${result.total}` : '0 results'}</span>
        <button type="button" disabled={loading || !result || offset + PAGE_SIZE >= result.total} onClick={() => setOffset(offset + PAGE_SIZE)} className="rounded-lg border bg-white/75 px-3 py-2 text-sm disabled:opacity-40">Next</button>
      </nav>
    </section>
  )
}
