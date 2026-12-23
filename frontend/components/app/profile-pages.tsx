'use client'

import { useEffect, useState } from 'react'
import * as ReactRouterDom from 'react-router-dom'
import {
  ArrowLeft,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock3,
  Edit3,
  ExternalLink,
  Eye,
  FolderGit2,
  Globe,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { MutationFeedback, type MutationStatus } from '@/components/ui/mutation-feedback'
import { sharedMutationCoordinator } from '@/lib/mutations/optimistic-mutation'
import {
  ApiRequestError,
  freelancerRatingLabel,
  getClientPublicProfile,
  getFreelancerPublicProfile,
  getMyProfile,
  updateMyClientProfile,
  updateMyFreelancerAvailability,
  updateMyFreelancerProfile,
  type AvailabilityStatus,
  type ClientProfile,
  type ClientProfileUpdateInput,
  type FreelancerProfile,
  type FreelancerProfileUpdateInput,
  type MyProfileResponse,
  type PortfolioProject,
} from '@/lib/clarification-api'
import { cn } from '@/lib/utils'

function parseCsvList(raw: string): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of raw.split(',')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      result.push(trimmed)
    }
  }
  return result
}

function formatFieldLabel(field: string): string {
  const map: Record<string, string> = {
    full_name: 'Full name',
    headline: 'Professional headline',
    about_me: 'About me',
    about: 'About',
    primary_domains: 'Primary project domains',
    skills: 'Skills',
    technologies_and_tools: 'Technologies & tools',
    years_of_experience: 'Years of experience',
    preferred_project_types: 'Preferred project types',
    portfolio: 'Portfolio project (at least one)',
    preferred_project_categories: 'Preferred project categories',
  }
  return map[field] ?? field.replaceAll('_', ' ')
}

function profileError(cause: unknown, fallback: string): string {
  if (cause instanceof ApiRequestError) {
    if (cause.status === 401) return 'Your session expired. Sign in again to continue.'
    if (cause.status === 403) return cause.message || 'You do not have permission for this action.'
    return cause.message || fallback
  }
  return cause instanceof Error ? cause.message : fallback
}

function ProfileAvatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  const [imgFailed, setImgFailed] = useState(false)
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'BR'

  if (photoUrl && !imgFailed) {
    return (
      <img
        src={photoUrl}
        alt={name}
        onError={() => setImgFailed(true)}
        className="size-16 shrink-0 rounded-2xl border border-brand/20 object-cover shadow-xs"
      />
    )
  }

  return (
    <div
      aria-hidden="true"
      className="flex size-16 shrink-0 items-center justify-center rounded-2xl border border-primary/20 bg-primary text-lg font-semibold text-primary-foreground"
    >
      {initials}
    </div>
  )
}

const FREELANCER_REQUIRED_FIELDS = [
  'full_name',
  'headline',
  'about_me',
  'primary_domains',
  'skills',
  'technologies_and_tools',
  'years_of_experience',
  'preferred_project_types',
  'portfolio',
] as const

const CLIENT_REQUIRED_FIELDS = [
  'full_name',
  'headline',
  'about',
  'preferred_project_categories',
] as const

function TagRow({
  label,
  items,
  tone = 'accent',
}: {
  label: string
  items: string[]
  tone?: 'accent' | 'slate'
}) {
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      {items.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {items.map((item) => (
            <span
              key={item}
              className={cn(
                'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium',
                tone === 'accent'
                  ? 'border-primary/20 bg-accent text-accent-foreground'
                  : 'border-border bg-card text-foreground',
              )}
            >
              {item}
            </span>
          ))}
        </div>
      ) : (
        <p className="mt-1.5 text-xs text-muted-foreground">Not specified yet</p>
      )}
    </div>
  )
}

function EmptyProfileSection({
  sentence,
  actionLabel = 'Add',
  onAdd,
}: {
  sentence: string
  actionLabel?: string
  onAdd?: () => void
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border bg-muted/40 px-4 py-3">
      <p className="text-sm text-muted-foreground">{sentence}</p>
      {onAdd && (
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex min-h-9 shrink-0 items-center rounded-lg border border-primary/25 bg-card px-3 text-xs font-semibold text-primary transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {actionLabel}
        </button>
      )}
    </div>
  )
}

export function FreelancerAvailabilityCard({
  availability,
  updatedAt,
  saving = false,
  error = '',
  onToggle,
  compact = false,
}: {
  availability: AvailabilityStatus
  updatedAt: string | null
  saving?: boolean
  error?: string
  onToggle: (next: AvailabilityStatus) => void
  compact?: boolean
}) {
  const isActive = availability === 'ACTIVE'
  const nextStatus: AvailabilityStatus = isActive ? 'INACTIVE' : 'ACTIVE'

  return (
    <section
      aria-label="Freelancer availability control"
      className="glass-panel relative overflow-hidden rounded-2xl border border-t-[3px] border-t-brand p-5 md:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                isActive
                  ? 'border-success bg-success-soft text-success'
                  : 'border-warning bg-warning-soft text-warning-foreground',
              )}
            >
              {isActive ? <UserCheck className="size-3.5" aria-hidden="true" /> : <UserX className="size-3.5" aria-hidden="true" />}
              {isActive ? 'Active · Visible in client discovery' : 'Inactive · Hidden from new discovery'}
            </span>
            {updatedAt && (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Clock3 className="size-3" aria-hidden="true" />
                Updated {new Date(updatedAt).toLocaleString()}
              </span>
            )}
          </div>
          <h2 className="text-base font-semibold text-foreground">Work Availability</h2>
          <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">
            {isActive
              ? 'Clients can discover your profile and assign you to new BriefReady projects.'
              : 'Your profile is excluded from new client discovery and new project assignments, while all existing assigned projects remain accessible.'}
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={isActive}
          aria-label={isActive ? 'Set availability to Inactive' : 'Set availability to Active'}
          disabled={saving}
          onClick={() => onToggle(nextStatus)}
          className={cn(
            'inline-flex shrink-0 items-center gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-xs transition disabled:opacity-60',
            isActive
              ? 'border-warning bg-card text-warning-foreground hover:bg-warning-soft'
              : 'border-primary bg-primary text-primary-foreground hover:bg-primary-hover',
          )}
        >
          {saving ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <span
              className={cn(
                'inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors',
                isActive ? 'bg-primary' : 'bg-input',
              )}
            >
              <span
                className={cn(
                  'size-3 rounded-full bg-card shadow transition-transform',
                  isActive ? 'translate-x-3' : 'translate-x-0',
                )}
              />
            </span>
          )}
          {saving ? 'Updating…' : isActive ? 'Switch to Inactive' : 'Switch to Active'}
        </button>
      </div>

      {!compact && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className={cn('rounded-xl border p-3.5 text-xs', isActive ? 'border-border bg-accent/55' : 'bg-card/60')}>
            <p className="font-semibold text-foreground">When Active</p>
            <ul className="mt-1.5 space-y-1 text-muted-foreground">
              <li>• Visible in client freelancer discovery</li>
              <li>• Eligible for new project assignments</li>
            </ul>
          </div>
          <div className={cn('rounded-xl border p-3.5 text-xs', !isActive ? 'border-warning bg-warning-soft/60' : 'bg-card/60')}>
            <p className="font-semibold text-foreground">When Inactive</p>
            <ul className="mt-1.5 space-y-1 text-muted-foreground">
              <li>• Excluded from new discovery &amp; new assignments</li>
              <li>• Existing assigned projects stay accessible &amp; untouched</li>
            </ul>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}

export function PublicFreelancerPreview({
  profile,
  onEdit,
  onAddField,
}: {
  profile: FreelancerProfile
  onEdit?: () => void
  onAddField?: (field: string) => void
}) {
  const hasDomainsOrSkills = profile.primary_domains.length > 0 || profile.secondary_domains.length > 0 || profile.skills.length > 0
  const hasTech = profile.technologies_and_tools.length > 0
  const hasExperienceOrPrefs =
    profile.years_of_experience !== null ||
    profile.preferred_project_types.length > 0 ||
    Boolean(profile.preferred_budget_range) ||
    Boolean(profile.preferred_project_duration) ||
    Boolean(profile.weekly_capacity)

  return (
    <article
      aria-label="Freelancer public profile preview"
      className="flex flex-col gap-5"
    >
      <header className="rounded-2xl border border-t-[6px] border-border border-t-primary bg-card p-5 shadow-xs md:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-4">
            <ProfileAvatar name={profile.full_name} photoUrl={profile.photo_url} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="break-words text-xl font-bold tracking-tight text-foreground">{profile.team?.name ?? profile.full_name}</h2>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                    profile.availability_status === 'ACTIVE'
                      ? 'border-success/30 bg-success-soft text-success'
                      : 'border-warning/30 bg-warning-soft text-warning-foreground',
                  )}
                >
                  {profile.availability_status === 'ACTIVE' ? (
                    <CheckCircle2 className="size-3 text-[#22C55E]" aria-hidden="true" />
                  ) : null}
                  {profile.availability_status === 'ACTIVE' ? 'Available for new projects' : 'Currently unavailable'}
                </span>
              </div>
              {profile.team && <p className="mt-1 text-sm text-muted-foreground">Development team of {profile.team.size} · Led by {profile.full_name}</p>}
              <p className="mt-1 text-sm font-medium text-primary">
                {profile.headline || 'Professional headline not added yet'}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                <span>{freelancerRatingLabel(profile)}{profile.team && !!profile.rating_count ? ' for the team lead' : ''}</span>
                {profile.location && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-3.5" aria-hidden="true" />
                    {profile.location}
                  </span>
                )}
                {profile.years_of_experience !== null && (
                  <span className="inline-flex items-center gap-1">
                    <Briefcase className="size-3.5" aria-hidden="true" />
                    {profile.years_of_experience} year{profile.years_of_experience === 1 ? '' : 's'} experience{profile.team ? ' (team lead)' : ''}
                  </span>
                )}
              </div>
            </div>
          </div>
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Edit3 className="size-3.5" aria-hidden="true" />
              Edit profile
            </button>
          )}
        </div>
      </header>

      {profile.team?.summary && (
        <section className="rounded-2xl border border-border bg-card p-5">
          <h3 className="text-sm font-semibold text-foreground">About the team</h3>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">{profile.team.summary}</p>
        </section>
      )}

      <section className="rounded-2xl border border-border bg-card p-5">
        <h3 className="text-sm font-semibold text-foreground">About me</h3>
        {profile.about_me ? (
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
            {profile.about_me}
          </p>
        ) : (
          <EmptyProfileSection
            sentence="Share a short summary of your background and how you work with clients."
            onAdd={onAddField ? () => onAddField('about_me') : onEdit}
          />
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-5">
        <h3 className="text-sm font-semibold text-foreground">Domains and skills</h3>
        {hasDomainsOrSkills ? (
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <TagRow label="Primary domains" items={profile.primary_domains} />
            <TagRow label="Secondary domains" items={profile.secondary_domains} tone="slate" />
            <TagRow label="Skills" items={profile.skills} />
          </div>
        ) : (
          <EmptyProfileSection
            sentence="List your core domains and skills so clients can match you to relevant briefs."
            onAdd={onAddField ? () => onAddField('primary_domains') : onEdit}
          />
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-5">
        <h3 className="text-sm font-semibold text-foreground">Technologies and tools</h3>
        {hasTech ? (
          <div className="mt-3">
            <TagRow label="Stack & tools" items={profile.technologies_and_tools} tone="slate" />
          </div>
        ) : (
          <EmptyProfileSection
            sentence="Add the languages, frameworks, and tools you use to deliver projects."
            onAdd={onAddField ? () => onAddField('technologies_and_tools') : onEdit}
          />
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-5">
        <h3 className="text-sm font-semibold text-foreground">Experience and preferences</h3>
        {hasExperienceOrPrefs ? (
          <div className="mt-3 space-y-4">
            {profile.preferred_project_types.length > 0 && (
              <TagRow label="Preferred project types" items={profile.preferred_project_types} />
            )}
            <div className="grid gap-3 rounded-xl border border-border bg-muted/40 p-4 sm:grid-cols-3">
              <div>
                <p className="text-xs font-semibold text-muted-foreground">Budget range</p>
                <p className="mt-1 text-sm font-medium text-foreground">{profile.preferred_budget_range || 'Flexible / not set'}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-muted-foreground">Preferred duration</p>
                <p className="mt-1 text-sm font-medium text-foreground">{profile.preferred_project_duration || 'Flexible / not set'}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-muted-foreground">Weekly capacity</p>
                <p className="mt-1 text-sm font-medium text-foreground">{profile.weekly_capacity || 'Not specified'}</p>
              </div>
            </div>
          </div>
        ) : (
          <EmptyProfileSection
            sentence="Specify your years of experience and the project types you prefer."
            onAdd={onAddField ? () => onAddField('years_of_experience') : onEdit}
          />
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">Portfolio ({profile.portfolio.length})</h3>
        </div>
        {profile.portfolio.length > 0 ? (
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {profile.portfolio.map((item, idx) => (
              <div key={`${item.title}-${idx}`} className="flex flex-col justify-between rounded-xl border border-border bg-muted/20 p-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-flex rounded-md bg-accent px-2 py-0.5 text-[11px] font-semibold text-accent-foreground">
                        {item.domain}
                      </span>
                      <h4 className="mt-2 font-semibold text-foreground">{item.title}</h4>
                    </div>
                    {item.project_url && (
                      <a
                        href={item.project_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-primary hover:bg-accent"
                      >
                        Visit
                        <ExternalLink className="size-3" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{item.description}</p>
                  <p className="mt-2 text-xs text-foreground/85">
                    <span className="font-semibold">Role &amp; contribution: </span>
                    {item.role_and_contribution}
                  </p>
                </div>
                {item.technologies.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-2.5">
                    {item.technologies.map((tech) => (
                      <span key={tech} className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground/80">
                        {tech}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <EmptyProfileSection
            sentence="Showcase completed projects so clients can review your past work."
            onAdd={onAddField ? () => onAddField('portfolio') : onEdit}
          />
        )}
      </section>
    </article>
  )
}

export function PublicClientPreview({
  profile,
  onEdit,
  onAddField,
}: {
  profile: ClientProfile
  onEdit?: () => void
  onAddField?: (field: string) => void
}) {
  const hasCategories = profile.preferred_project_categories.length > 0

  return (
    <article
      aria-label="Client public profile preview"
      className="flex flex-col gap-5"
    >
      <header className="rounded-2xl border border-t-[6px] border-border border-t-primary bg-card p-5 shadow-xs md:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-4">
            <ProfileAvatar name={profile.full_name} photoUrl={profile.photo_url} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold tracking-tight text-foreground">{profile.full_name}</h2>
                <span className="rounded-md bg-accent px-2 py-0.5 text-[11px] font-semibold text-accent-foreground">
                  Client
                </span>
              </div>
              {profile.headline ? (
                <p className="mt-1 text-sm font-medium text-primary">{profile.headline}</p>
              ) : onAddField || onEdit ? (
                <button
                  type="button"
                  onClick={onAddField ? () => onAddField('headline') : onEdit}
                  className="mt-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
                >
                  Add a short profile headline
                </button>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">Add a short profile headline</p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                {profile.organization_name && (
                  <span className="inline-flex items-center gap-1 font-medium text-foreground/85">
                    <Building2 className="size-3.5 text-primary" aria-hidden="true" />
                    {profile.organization_name}
                  </span>
                )}
                {profile.industry && <span>Industry: {profile.industry}</span>}
                {profile.location && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-3.5" aria-hidden="true" />
                    {profile.location}
                  </span>
                )}
                {profile.website && (
                  <a
                    href={profile.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-primary underline"
                  >
                    <Globe className="size-3.5" aria-hidden="true" />
                    Website
                  </a>
                )}
              </div>
            </div>
          </div>
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Edit3 className="size-3.5" aria-hidden="true" />
              Edit profile
            </button>
          )}
        </div>
      </header>

      <section className="rounded-2xl border border-border bg-card p-5">
        <h3 className="text-sm font-semibold text-foreground">About client / organization</h3>
        {profile.about ? (
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
            {profile.about}
          </p>
        ) : (
          <EmptyProfileSection
            sentence="Tell freelancers a little about your organization and goals."
            onAdd={onAddField ? () => onAddField('about') : onEdit}
          />
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-5">
        <h3 className="text-sm font-semibold text-foreground">Preferred project categories</h3>
        {hasCategories ? (
          <div className="mt-3">
            <TagRow label="Categories" items={profile.preferred_project_categories} />
          </div>
        ) : (
          <EmptyProfileSection
            sentence="Select the types of projects you typically scope on BriefReady."
            onAdd={onAddField ? () => onAddField('preferred_project_categories') : onEdit}
          />
        )}
      </section>
    </article>
  )
}

function CompletionProgressCard({
  completed,
  percentage,
  missingFields,
  requiredFields,
  onEdit,
  onAddField,
}: {
  completed: boolean
  percentage: number
  missingFields: string[]
  requiredFields: readonly string[]
  onEdit: () => void
  onAddField?: (field: string) => void
}) {
  const isComplete = completed || percentage >= 100
  const missingSet = new Set(missingFields)

  return (
    <aside
      aria-label="Profile completion progress"
      className="rounded-2xl border border-border bg-card p-5 shadow-xs lg:sticky lg:top-20"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-primary">Profile completeness</p>
          <p className="mt-1 text-sm font-semibold text-foreground">
            {isComplete ? 'Profile complete' : `${percentage}% complete`}
          </p>
        </div>
        <span
          className={cn(
            'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums',
            isComplete
              ? 'bg-success-soft text-success'
              : 'bg-accent text-accent-foreground',
          )}
        >
          {isComplete && <CheckCircle2 className="size-3.5 text-[#22C55E]" aria-hidden="true" />}
          {percentage}%
        </span>
      </div>
      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            'h-full rounded-full transition-all duration-300',
            isComplete ? 'bg-[#22C55E]' : 'bg-primary',
          )}
          style={{ width: `${Math.min(100, Math.max(0, percentage))}%` }}
        />
      </div>

      {isComplete ? (
        <div className="mt-4 flex items-center gap-2 rounded-xl bg-success-soft px-3.5 py-3 text-xs font-semibold text-success">
          <CheckCircle2 className="size-4 shrink-0 text-[#22C55E]" aria-hidden="true" />
          <span>All required fields are filled and ready for collaborators.</span>
        </div>
      ) : (
        <ul className="mt-4 space-y-2" aria-label="Required profile checklist">
          {requiredFields.map((field) => {
            const isMissing = missingSet.has(field)
            return (
              <li
                key={field}
                className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs"
              >
                <span className="flex min-w-0 items-center gap-2">
                  {isMissing ? (
                    <span className="size-2 shrink-0 rounded-full bg-muted-foreground/40" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="size-3.5 shrink-0 text-[#22C55E]" aria-hidden="true" />
                  )}
                  <span className={cn('truncate', isMissing ? 'font-medium text-foreground' : 'text-muted-foreground line-through')}>
                    {formatFieldLabel(field)}
                  </span>
                </span>
                {isMissing && (
                  <button
                    type="button"
                    onClick={() => (onAddField ? onAddField(field) : onEdit())}
                    className="shrink-0 font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Add
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </aside>
  )
}

const EMPTY_PORTFOLIO_ITEM: PortfolioProject = {
  title: '',
  description: '',
  domain: '',
  technologies: [],
  project_url: null,
  role_and_contribution: '',
}

export function MyProfilePage() {
  const [data, setData] = useState<MyProfileResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [availabilitySaving, setAvailabilitySaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [pendingFocusField, setPendingFocusField] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [availabilityError, setAvailabilityError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [profileMutationStatus, setProfileMutationStatus] = useState<MutationStatus>('idle')
  const [profileMutationMessage, setProfileMutationMessage] = useState('')

  // Freelancer form state
  const [flForm, setFlForm] = useState<FreelancerProfileUpdateInput>({
    photo_url: null,
    headline: '',
    about_me: '',
    location: null,
    primary_domains: [],
    secondary_domains: [],
    skills: [],
    technologies_and_tools: [],
    years_of_experience: null,
    preferred_project_types: [],
    portfolio: [],
    availability_status: 'ACTIVE',
    preferred_budget_range: null,
    preferred_project_duration: null,
    weekly_capacity: null,
  })
  const [primaryDomainsText, setPrimaryDomainsText] = useState('')
  const [secondaryDomainsText, setSecondaryDomainsText] = useState('')
  const [skillsText, setSkillsText] = useState('')
  const [toolsText, setToolsText] = useState('')
  const [projectTypesText, setProjectTypesText] = useState('')
  const [portfolioTechTexts, setPortfolioTechTexts] = useState<string[]>([])

  // Client form state
  const [clForm, setClForm] = useState<ClientProfileUpdateInput>({
    photo_url: null,
    headline: '',
    about: '',
    organization_name: null,
    industry: null,
    location: null,
    website: null,
    preferred_project_categories: [],
  })
  const [clientCategoriesText, setClientCategoriesText] = useState('')

  function syncFormsFromResponse(res: MyProfileResponse) {
    if (res.freelancer_profile) {
      const p = res.freelancer_profile
      setFlForm({
        photo_url: p.photo_url,
        headline: p.headline,
        about_me: p.about_me,
        location: p.location,
        primary_domains: p.primary_domains,
        secondary_domains: p.secondary_domains,
        skills: p.skills,
        technologies_and_tools: p.technologies_and_tools,
        years_of_experience: p.years_of_experience,
        preferred_project_types: p.preferred_project_types,
        portfolio: p.portfolio,
        team: p.team ?? null,
        availability_status: p.availability_status,
        preferred_budget_range: p.preferred_budget_range,
        preferred_project_duration: p.preferred_project_duration,
        weekly_capacity: p.weekly_capacity,
      })
      setPrimaryDomainsText(p.primary_domains.join(', '))
      setSecondaryDomainsText(p.secondary_domains.join(', '))
      setSkillsText(p.skills.join(', '))
      setToolsText(p.technologies_and_tools.join(', '))
      setProjectTypesText(p.preferred_project_types.join(', '))
      setPortfolioTechTexts(p.portfolio.map((item) => item.technologies.join(', ')))
    }
    if (res.client_profile) {
      const p = res.client_profile
      setClForm({
        photo_url: p.photo_url,
        headline: p.headline,
        about: p.about,
        organization_name: p.organization_name,
        industry: p.industry,
        location: p.location,
        website: p.website,
        preferred_project_categories: p.preferred_project_categories,
      })
      setClientCategoriesText(p.preferred_project_categories.join(', '))
    }
  }

  async function loadProfile() {
    setLoading(true)
    setError('')
    try {
      const res = await getMyProfile()
      setData(res)
      syncFormsFromResponse(res)
    } catch (cause) {
      setError(profileError(cause, 'Could not load your profile.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadProfile()
  }, [])

  useEffect(() => {
    if (!editing || !pendingFocusField) return
    const timer = window.setTimeout(() => {
      const explicit = document.querySelector<HTMLElement>(`[data-profile-field="${pendingFocusField}"]`)
      if (explicit) {
        explicit.scrollIntoView({ behavior: 'smooth', block: 'center' })
        explicit.focus()
        setPendingFocusField(null)
        return
      }
      const label = formatFieldLabel(pendingFocusField).toLowerCase()
      const labels = Array.from(document.querySelectorAll<HTMLLabelElement>('form label'))
      const match = labels.find((el) => el.textContent?.toLowerCase().includes(label))
      const control = match?.querySelector<HTMLElement>('input, textarea, select')
      if (control) {
        control.scrollIntoView({ behavior: 'smooth', block: 'center' })
        control.focus()
      }
      setPendingFocusField(null)
    }, 60)
    return () => window.clearTimeout(timer)
  }, [editing, pendingFocusField])

  function openEditorAtField(field: string) {
    setError('')
    setSuccessMessage('')
    setPendingFocusField(field)
    setEditing(true)
  }

  async function handleAvailabilityToggle(nextStatus: AvailabilityStatus) {
    if (availabilitySaving || !data?.freelancer_profile) return
    setAvailabilitySaving(true)
    setAvailabilityError('')
    setSuccessMessage('')

    const outcome = await sharedMutationCoordinator.run({
      dedupeKey: 'profile-availability:me',
      channel: 'profile-availability:me',
      getSnapshot: () => ({ data, flForm }),
      applyOptimistic: (snap) => {
        setData((prev) =>
          prev?.freelancer_profile
            ? {
                ...prev,
                freelancer_profile: {
                  ...prev.freelancer_profile,
                  availability_status: nextStatus,
                },
              }
            : prev,
        )
        setFlForm({ ...snap.flForm, availability_status: nextStatus })
      },
      mutationFn: () => updateMyFreelancerAvailability(nextStatus),
      reconcile: (updated) => {
        setData((prev) =>
          prev?.freelancer_profile
            ? {
                ...prev,
                freelancer_profile: {
                  ...prev.freelancer_profile,
                  availability_status: updated.availability_status,
                  availability_updated_at: updated.availability_updated_at,
                },
              }
            : prev,
        )
        setFlForm((prev) => ({ ...prev, availability_status: updated.availability_status }))
        setSuccessMessage(`Availability updated to ${updated.availability_status}.`)
      },
      rollback: (snap, cause) => {
        setData(snap.data)
        setFlForm(snap.flForm)
        setAvailabilityError(profileError(cause, 'Availability could not be updated.'))
      },
      onStatusChange: (status, message) => {
        setProfileMutationStatus(status)
        setProfileMutationMessage(message ?? '')
      },
      messages: {
        pending: `Updating availability to ${nextStatus}…`,
        saved: `Availability set to ${nextStatus}`,
        failed: (cause) => profileError(cause, 'Availability could not be updated.'),
      },
    })

    if (!outcome.skipped) {
      setAvailabilitySaving(false)
    }
  }

  async function handleSaveFreelancer(event: React.FormEvent) {
    event.preventDefault()
    if (saving || !data) return
    setSaving(true)
    setError('')
    setSuccessMessage('')
    const payload: FreelancerProfileUpdateInput = {
      ...flForm,
      photo_url: flForm.photo_url?.trim() || null,
      location: flForm.location?.trim() || null,
      preferred_budget_range: flForm.preferred_budget_range?.trim() || null,
      preferred_project_duration: flForm.preferred_project_duration?.trim() || null,
      weekly_capacity: flForm.weekly_capacity?.trim() || null,
      primary_domains: parseCsvList(primaryDomainsText),
      secondary_domains: parseCsvList(secondaryDomainsText),
      skills: parseCsvList(skillsText),
      technologies_and_tools: parseCsvList(toolsText),
      preferred_project_types: parseCsvList(projectTypesText),
      portfolio: flForm.portfolio.map((item, idx) => ({
        ...item,
        project_url: item.project_url?.trim() || null,
        technologies: parseCsvList(portfolioTechTexts[idx] ?? item.technologies.join(', ')),
      })),
    }

    const outcome = await sharedMutationCoordinator.run({
      dedupeKey: 'profile-save:freelancer',
      channel: 'profile-save:me',
      getSnapshot: () => data,
      applyOptimistic: (snap) => {
        if (!snap.freelancer_profile) return
        setData({
          ...snap,
          freelancer_profile: {
            ...snap.freelancer_profile,
            ...payload,
          },
        })
      },
      mutationFn: () => updateMyFreelancerProfile(payload),
      reconcile: (updated) => {
        setData(updated)
        syncFormsFromResponse(updated)
        setEditing(false)
        setSuccessMessage('Freelancer profile saved.')
      },
      rollback: (snap, cause) => {
        setData(snap)
        setError(profileError(cause, 'Freelancer profile could not be saved. Your edits have been preserved.'))
      },
      onStatusChange: (status, message) => {
        setProfileMutationStatus(status)
        setProfileMutationMessage(message ?? '')
      },
      messages: {
        pending: 'Saving freelancer profile…',
        saved: 'Freelancer profile saved',
        failed: (cause) => profileError(cause, 'Freelancer profile could not be saved.'),
      },
    })

    if (!outcome.skipped) {
      setSaving(false)
    }
  }

  async function handleSaveClient(event: React.FormEvent) {
    event.preventDefault()
    if (saving || !data) return
    setSaving(true)
    setError('')
    setSuccessMessage('')
    const payload: ClientProfileUpdateInput = {
      ...clForm,
      photo_url: clForm.photo_url?.trim() || null,
      organization_name: clForm.organization_name?.trim() || null,
      industry: clForm.industry?.trim() || null,
      location: clForm.location?.trim() || null,
      website: clForm.website?.trim() || null,
      preferred_project_categories: parseCsvList(clientCategoriesText),
    }

    const outcome = await sharedMutationCoordinator.run({
      dedupeKey: 'profile-save:client',
      channel: 'profile-save:me',
      getSnapshot: () => data,
      applyOptimistic: (snap) => {
        if (!snap.client_profile) return
        setData({
          ...snap,
          client_profile: {
            ...snap.client_profile,
            ...payload,
          },
        })
      },
      mutationFn: () => updateMyClientProfile(payload),
      reconcile: (updated) => {
        setData(updated)
        syncFormsFromResponse(updated)
        setEditing(false)
        setSuccessMessage('Client profile saved.')
      },
      rollback: (snap, cause) => {
        setData(snap)
        setError(profileError(cause, 'Client profile could not be saved. Your edits have been preserved.'))
      },
      onStatusChange: (status, message) => {
        setProfileMutationStatus(status)
        setProfileMutationMessage(message ?? '')
      },
      messages: {
        pending: 'Saving client profile…',
        saved: 'Client profile saved',
        failed: (cause) => profileError(cause, 'Client profile could not be saved.'),
      },
    })

    if (!outcome.skipped) {
      setSaving(false)
    }
  }

  if (loading && !data) {
    return (
      <div role="status" className="glass-panel flex items-center justify-center gap-3 rounded-2xl border p-10 text-sm text-muted-foreground">
        <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
        Loading your profile…
      </div>
    )
  }

  if (error && !data) {
    return (
      <div role="alert" className="glass-panel rounded-2xl border border-destructive/30 p-6 text-sm">
        <p className="font-semibold text-destructive">{error}</p>
        <button
          type="button"
          onClick={() => void loadProfile()}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
        >
          <RefreshCw className="size-3.5" aria-hidden="true" />
          Try again
        </button>
      </div>
    )
  }

  const freelancer = data?.freelancer_profile
  const client = data?.client_profile

  return (
    <div className="flex w-full flex-col gap-5">
      <header className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5 md:p-6">
        <div>
          <p className="text-xs font-semibold text-primary">
            {freelancer ? 'Freelancer profile' : 'Client profile'}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            {data?.full_name || 'My Profile'}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {freelancer
              ? 'Showcase your domain expertise, portfolio, and project availability to clients.'
              : 'Share your organization details and preferred project categories with collaborators.'}
          </p>
        </div>

        {(freelancer || client) && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setError('')
                setSuccessMessage('')
                if (editing && data) syncFormsFromResponse(data)
                setEditing((current) => !current)
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
            >
              {editing ? <Eye className="size-3.5" aria-hidden="true" /> : <Edit3 className="size-3.5" aria-hidden="true" />}
              {editing ? 'View Public Preview' : 'Edit Profile'}
            </button>
          </div>
        )}
      </header>

      {profileMutationStatus !== 'idle' && (
        <MutationFeedback status={profileMutationStatus} message={profileMutationMessage} />
      )}
      {successMessage && profileMutationStatus !== 'saved' && (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-success bg-success-soft px-4 py-3 text-sm text-success">
          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          {successMessage}
        </p>
      )}
      {error && profileMutationStatus !== 'failed' && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {freelancer && (
        <>
          <FreelancerAvailabilityCard
            availability={freelancer.availability_status}
            updatedAt={freelancer.availability_updated_at}
            saving={availabilitySaving}
            error={availabilityError}
            onToggle={handleAvailabilityToggle}
            compact
          />
          {!editing ? (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
              <PublicFreelancerPreview
                profile={freelancer}
                onEdit={() => setEditing(true)}
                onAddField={openEditorAtField}
              />
              <CompletionProgressCard
                completed={freelancer.profile_completed}
                percentage={freelancer.completion_percentage}
                missingFields={freelancer.missing_required_fields}
                requiredFields={FREELANCER_REQUIRED_FIELDS}
                onEdit={() => setEditing(true)}
                onAddField={openEditorAtField}
              />
            </div>
          ) : (
            <form onSubmit={handleSaveFreelancer} className="glass-panel flex flex-col gap-6 rounded-2xl border p-5 md:p-6">
              <div className="grid gap-4 md:grid-cols-2">
                <label className="text-xs font-semibold text-foreground">
                  Full name (from your authenticated account)
                  <input
                    type="text"
                    value={data.full_name}
                    disabled
                    className="mt-1.5 h-10 w-full rounded-lg border bg-muted/60 px-3 text-sm text-muted-foreground"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Profile photo URL (optional)
                  <input
                    type="url"
                    value={flForm.photo_url ?? ''}
                    onChange={(e) => setFlForm({ ...flForm, photo_url: e.target.value })}
                    placeholder="https://example.com/avatar.jpg"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Professional headline
                  <input
                    type="text"
                    maxLength={160}
                    value={flForm.headline}
                    onChange={(e) => setFlForm({ ...flForm, headline: e.target.value })}
                    placeholder="e.g., Full-Stack React & Python Product Engineer"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Location (optional)
                  <input
                    type="text"
                    maxLength={120}
                    value={flForm.location ?? ''}
                    onChange={(e) => setFlForm({ ...flForm, location: e.target.value })}
                    placeholder="e.g., Bengaluru, India / Remote"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
              </div>

              <label className="text-xs font-semibold text-foreground">
                About me
                <textarea
                  rows={4}
                  maxLength={3000}
                  value={flForm.about_me}
                  onChange={(e) => setFlForm({ ...flForm, about_me: e.target.value })}
                  placeholder="Describe your product engineering experience, industries served, and how you work with clients..."
                  className="mt-1.5 w-full rounded-lg border bg-card p-3 text-sm"
                />
              </label>

              <fieldset className="space-y-3 rounded-xl border p-4">
                <legend className="px-1 text-sm font-semibold">Marketplace listing</legend>
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input
                    type="checkbox"
                    checked={Boolean(flForm.team)}
                    onChange={(event) => setFlForm({ ...flForm, team: event.target.checked ? (freelancer.team ?? { name: '', size: 2, summary: '' }) : null })}
                    className="size-4"
                  />
                  List as a development team
                </label>
                {flForm.team && <>
                  <p className="text-xs text-muted-foreground">As team lead, you receive proposals and sign agreements for the team.</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-semibold">Team name
                      <input required minLength={2} maxLength={100} value={flForm.team.name} onChange={(event) => {
                        const name = event.target.value
                        setFlForm((current) => current.team ? { ...current, team: { ...current.team, name } } : current)
                      }} className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm" />
                    </label>
                    <label className="text-xs font-semibold">Team size
                      <input required type="number" min="2" max="100" step="1" value={flForm.team.size || ''} onChange={(event) => {
                        const size = Number(event.target.value)
                        setFlForm((current) => current.team ? { ...current, team: { ...current.team, size } } : current)
                      }} className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm" />
                    </label>
                  </div>
                  <label className="block text-xs font-semibold">Team summary (optional)
                    <textarea rows={3} maxLength={500} value={flForm.team.summary} onChange={(event) => {
                      const summary = event.target.value
                      setFlForm((current) => current.team ? { ...current, team: { ...current.team, summary } } : current)
                    }} className="mt-1.5 w-full rounded-lg border bg-card p-3 text-sm" />
                  </label>
                </>}
              </fieldset>

              <div className="grid gap-4 md:grid-cols-2">
                <label className="text-xs font-semibold text-foreground">
                  Primary project domains (comma-separated)
                  <input
                    type="text"
                    value={primaryDomainsText}
                    onChange={(e) => setPrimaryDomainsText(e.target.value)}
                    placeholder="SaaS, E-Commerce, FinTech"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Secondary domains (optional, comma-separated)
                  <input
                    type="text"
                    value={secondaryDomainsText}
                    onChange={(e) => setSecondaryDomainsText(e.target.value)}
                    placeholder="Healthcare, EdTech"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Skills (comma-separated)
                  <input
                    type="text"
                    value={skillsText}
                    onChange={(e) => setSkillsText(e.target.value)}
                    placeholder="System Design, API Architecture, UI Engineering"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Technologies &amp; tools (comma-separated)
                  <input
                    type="text"
                    value={toolsText}
                    onChange={(e) => setToolsText(e.target.value)}
                    placeholder="React, TypeScript, FastAPI, MongoDB"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Years of experience
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={flForm.years_of_experience ?? ''}
                    onChange={(e) =>
                      setFlForm({
                        ...flForm,
                        years_of_experience: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Preferred project types (comma-separated)
                  <input
                    type="text"
                    value={projectTypesText}
                    onChange={(e) => setProjectTypesText(e.target.value)}
                    placeholder="MVP Build, Web Platform, Technical Audit"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
              </div>

              <div className="grid gap-4 rounded-xl border bg-card/60 p-4 md:grid-cols-3">
                <label className="text-xs font-semibold text-foreground">
                  Preferred budget range (optional)
                  <input
                    type="text"
                    maxLength={120}
                    value={flForm.preferred_budget_range ?? ''}
                    onChange={(e) => setFlForm({ ...flForm, preferred_budget_range: e.target.value })}
                    placeholder="$2,000 – $15,000"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Preferred duration (optional)
                  <input
                    type="text"
                    maxLength={120}
                    value={flForm.preferred_project_duration ?? ''}
                    onChange={(e) => setFlForm({ ...flForm, preferred_project_duration: e.target.value })}
                    placeholder="2–8 weeks"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Weekly capacity (optional)
                  <input
                    type="text"
                    maxLength={120}
                    value={flForm.weekly_capacity ?? ''}
                    onChange={(e) => setFlForm({ ...flForm, weekly_capacity: e.target.value })}
                    placeholder="25–30 hrs/week"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
              </div>

              <section className="space-y-3 rounded-xl border bg-card/65 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                      <FolderGit2 className="size-4 text-primary" aria-hidden="true" />
                      Portfolio Projects
                    </h3>
                    <p className="text-xs text-muted-foreground">Add previous client projects demonstrating your expertise.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFlForm((prev) => ({
                        ...prev,
                        portfolio: [...prev.portfolio, { ...EMPTY_PORTFOLIO_ITEM }],
                      }))
                      setPortfolioTechTexts((prev) => [...prev, ''])
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border bg-card px-3 py-1.5 text-xs font-semibold text-primary hover:bg-secondary/50"
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                    Add project
                  </button>
                </div>

                {flForm.portfolio.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-4 text-xs text-muted-foreground">
                    No portfolio entries yet. Click &ldquo;Add project&rdquo; to add one.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {flForm.portfolio.map((item, idx) => (
                      <div key={idx} className="space-y-3 rounded-xl border bg-card p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-primary">Project #{idx + 1}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setFlForm((prev) => ({
                                ...prev,
                                portfolio: prev.portfolio.filter((_, i) => i !== idx),
                              }))
                              setPortfolioTechTexts((prev) => prev.filter((_, i) => i !== idx))
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-destructive hover:underline"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            Remove
                          </button>
                        </div>
                        <div className="grid gap-3 md:grid-cols-2">
                          <label className="text-xs font-medium">
                            Project title
                            <input
                              type="text"
                              required
                              minLength={2}
                              value={item.title}
                              onChange={(e) => {
                                const next = [...flForm.portfolio]
                                next[idx] = { ...next[idx], title: e.target.value }
                                setFlForm({ ...flForm, portfolio: next })
                              }}
                              className="mt-1 h-9 w-full rounded-lg border px-2.5 text-sm"
                            />
                          </label>
                          <label className="text-xs font-medium">
                            Project domain
                            <input
                              type="text"
                              required
                              minLength={2}
                              value={item.domain}
                              onChange={(e) => {
                                const next = [...flForm.portfolio]
                                next[idx] = { ...next[idx], domain: e.target.value }
                                setFlForm({ ...flForm, portfolio: next })
                              }}
                              className="mt-1 h-9 w-full rounded-lg border px-2.5 text-sm"
                            />
                          </label>
                          <label className="text-xs font-medium">
                            Role &amp; contribution
                            <input
                              type="text"
                              required
                              minLength={3}
                              value={item.role_and_contribution}
                              onChange={(e) => {
                                const next = [...flForm.portfolio]
                                next[idx] = { ...next[idx], role_and_contribution: e.target.value }
                                setFlForm({ ...flForm, portfolio: next })
                              }}
                              className="mt-1 h-9 w-full rounded-lg border px-2.5 text-sm"
                            />
                          </label>
                          <label className="text-xs font-medium">
                            Project URL (optional)
                            <input
                              type="url"
                              value={item.project_url ?? ''}
                              onChange={(e) => {
                                const next = [...flForm.portfolio]
                                next[idx] = { ...next[idx], project_url: e.target.value }
                                setFlForm({ ...flForm, portfolio: next })
                              }}
                              placeholder="https://..."
                              className="mt-1 h-9 w-full rounded-lg border px-2.5 text-sm"
                            />
                          </label>
                        </div>
                        <label className="block text-xs font-medium">
                          Technologies used (comma-separated)
                          <input
                            type="text"
                            value={portfolioTechTexts[idx] ?? item.technologies.join(', ')}
                            onChange={(e) => {
                              const next = [...portfolioTechTexts]
                              next[idx] = e.target.value
                              setPortfolioTechTexts(next)
                            }}
                            placeholder="React, Node.js, PostgreSQL"
                            className="mt-1 h-9 w-full rounded-lg border px-2.5 text-sm"
                          />
                        </label>
                        <label className="block text-xs font-medium">
                          Project description
                          <textarea
                            rows={2}
                            required
                            minLength={10}
                            value={item.description}
                            onChange={(e) => {
                              const next = [...flForm.portfolio]
                              next[idx] = { ...next[idx], description: e.target.value }
                              setFlForm({ ...flForm, portfolio: next })
                            }}
                            className="mt-1 w-full rounded-lg border p-2.5 text-sm"
                          />
                        </label>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-4">
                <button
                  type="button"
                  onClick={() => {
                    if (data) syncFormsFromResponse(data)
                    setEditing(false)
                  }}
                  className="rounded-lg border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted/50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                >
                  {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                  {saving ? 'Saving…' : 'Save Freelancer Profile'}
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {client && (
        <>
          {!editing ? (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
              <PublicClientPreview
                profile={client}
                onEdit={() => setEditing(true)}
                onAddField={openEditorAtField}
              />
              <CompletionProgressCard
                completed={client.profile_completed}
                percentage={client.completion_percentage}
                missingFields={client.missing_required_fields}
                requiredFields={CLIENT_REQUIRED_FIELDS}
                onEdit={() => setEditing(true)}
                onAddField={openEditorAtField}
              />
            </div>
          ) : (
            <form onSubmit={handleSaveClient} className="glass-panel flex flex-col gap-5 rounded-2xl border p-5 md:p-6">
              <div className="grid gap-4 md:grid-cols-2">
                <label className="text-xs font-semibold text-foreground">
                  Full name (from your authenticated account)
                  <input
                    type="text"
                    value={data.full_name}
                    disabled
                    className="mt-1.5 h-10 w-full rounded-lg border bg-muted/60 px-3 text-sm text-muted-foreground"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Profile photo URL (optional)
                  <input
                    type="url"
                    value={clForm.photo_url ?? ''}
                    onChange={(e) => setClForm({ ...clForm, photo_url: e.target.value })}
                    placeholder="https://example.com/logo.png"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Professional headline
                  <input
                    type="text"
                    maxLength={160}
                    value={clForm.headline}
                    onChange={(e) => setClForm({ ...clForm, headline: e.target.value })}
                    placeholder="e.g., Founder & Product Lead at Acme Health"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Organization / business name (optional)
                  <input
                    type="text"
                    maxLength={140}
                    value={clForm.organization_name ?? ''}
                    onChange={(e) => setClForm({ ...clForm, organization_name: e.target.value })}
                    placeholder="Acme Corp"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Industry (optional)
                  <input
                    type="text"
                    maxLength={140}
                    value={clForm.industry ?? ''}
                    onChange={(e) => setClForm({ ...clForm, industry: e.target.value })}
                    placeholder="Healthcare, FinTech, Retail"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Location (optional)
                  <input
                    type="text"
                    maxLength={140}
                    value={clForm.location ?? ''}
                    onChange={(e) => setClForm({ ...clForm, location: e.target.value })}
                    placeholder="Mumbai / Remote"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Website (optional)
                  <input
                    type="url"
                    value={clForm.website ?? ''}
                    onChange={(e) => setClForm({ ...clForm, website: e.target.value })}
                    placeholder="https://acme.example.com"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
                <label className="text-xs font-semibold text-foreground">
                  Preferred project categories (comma-separated)
                  <input
                    type="text"
                    value={clientCategoriesText}
                    onChange={(e) => setClientCategoriesText(e.target.value)}
                    placeholder="Web Applications, Internal Tools, AI Workflows"
                    className="mt-1.5 h-10 w-full rounded-lg border bg-card px-3 text-sm"
                  />
                </label>
              </div>

              <label className="text-xs font-semibold text-foreground">
                About you / your organization
                <textarea
                  rows={4}
                  maxLength={3000}
                  value={clForm.about}
                  onChange={(e) => setClForm({ ...clForm, about: e.target.value })}
                  placeholder="Share your business goals, product context, and how you collaborate with freelancers..."
                  className="mt-1.5 w-full rounded-lg border bg-card p-3 text-sm"
                />
              </label>

              <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-4">
                <button
                  type="button"
                  onClick={() => {
                    if (data) syncFormsFromResponse(data)
                    setEditing(false)
                  }}
                  className="rounded-lg border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted/50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                >
                  {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                  {saving ? 'Saving…' : 'Save Client Profile'}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  )
}

export function FreelancerAvailabilityPage() {
  const [profile, setProfile] = useState<FreelancerProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [statusMessage, setStatusMessage] = useState('')

  async function loadAvailability() {
    setLoading(true)
    setError('')
    try {
      const res = await getMyProfile()
      setProfile(res.freelancer_profile)
    } catch (cause) {
      setError(profileError(cause, 'Could not load availability status.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAvailability()
  }, [])

  async function handleToggle(next: AvailabilityStatus) {
    if (saving || !profile) return
    setSaving(true)
    setError('')
    setStatusMessage('')
    try {
      const updated = await updateMyFreelancerAvailability(next)
      setProfile({
        ...profile,
        availability_status: updated.availability_status,
        availability_updated_at: updated.availability_updated_at,
      })
      setStatusMessage(`Your availability is now ${updated.availability_status}.`)
    } catch (cause) {
      setError(profileError(cause, 'Availability could not be updated.'))
    } finally {
      setSaving(false)
    }
  }

  if (loading && !profile) {
    return (
      <div role="status" className="glass-panel flex items-center justify-center gap-3 rounded-2xl border p-10 text-sm text-muted-foreground">
        <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
        Loading availability settings…
      </div>
    )
  }

  if (error && !profile) {
    return (
      <div role="alert" className="glass-panel rounded-2xl border border-destructive/30 p-6 text-sm">
        <p className="font-semibold text-destructive">{error}</p>
        <button
          type="button"
          onClick={() => void loadAvailability()}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
        >
          <RefreshCw className="size-3.5" aria-hidden="true" />
          Try again
        </button>
      </div>
    )
  }

  return (
    <div className="flex w-full flex-col gap-5">
      <header className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5 md:p-6">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Sparkles className="size-3.5" aria-hidden="true" />
            Freelancer availability
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">Availability Management</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Control whether clients can discover and assign you to new projects without affecting existing work.
          </p>
        </div>
        <Link
          href="/dashboard/profile"
          className="rounded-lg border bg-card/90 px-4 py-2 text-xs font-semibold text-primary hover:bg-card"
        >
          Edit My Profile
        </Link>
      </header>

      {statusMessage && (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-success bg-success-soft px-4 py-3 text-sm text-success">
          <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
          {statusMessage}
        </p>
      )}

      {profile && (
        <FreelancerAvailabilityCard
          availability={profile.availability_status}
          updatedAt={profile.availability_updated_at}
          saving={saving}
          error={error}
          onToggle={handleToggle}
        />
      )}
    </div>
  )
}

export function PublicProfileRoutePage({ targetRole }: { targetRole: 'FREELANCER' | 'CLIENT' }) {
  const params = ReactRouterDom.useParams()
  const targetId = targetRole === 'FREELANCER' ? params.freelancerId ?? '' : params.clientId ?? ''
  const [freelancer, setFreelancer] = useState<FreelancerProfile | null>(null)
  const [client, setClient] = useState<ClientProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    const requestPromise =
      targetRole === 'FREELANCER'
        ? getFreelancerPublicProfile(targetId).then((res) => {
            if (active) setFreelancer(res)
          })
        : getClientPublicProfile(targetId).then((res) => {
            if (active) setClient(res)
          })
    requestPromise
      .catch((cause) => {
        if (active) setError(profileError(cause, 'Public profile could not be loaded.'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [targetRole, targetId])

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/dashboard"
          className="inline-flex w-fit items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to workspace
        </Link>
      </div>

      {loading ? (
        <div role="status" className="glass-panel flex items-center justify-center gap-3 rounded-2xl border p-10 text-sm text-muted-foreground">
          <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
          Loading profile…
        </div>
      ) : error ? (
        <div role="alert" className="glass-panel rounded-2xl border border-destructive/30 p-6 text-sm text-destructive">
          {error}
        </div>
      ) : freelancer ? (
        <PublicFreelancerPreview profile={freelancer} />
      ) : client ? (
        <PublicClientPreview profile={client} />
      ) : null}

    </div>
  )
}
