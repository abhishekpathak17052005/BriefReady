import { useEffect, useMemo, useState } from 'react'
import { Check, Loader2, Search, UserCheck, UserMinus, Users } from 'lucide-react'
import {
  ApiRequestError,
  getProjectAssignments,
  listFreelancers,
  updateProjectAssignments,
  type FreelancerDirectoryResponse,
  type ProjectAssignmentsResponse,
} from '@/lib/clarification-api'

const PAGE_SIZE = 20

function assignmentError(cause: unknown): string {
  if (cause instanceof ApiRequestError) {
    if (cause.status === 401) return 'Your session has expired. Sign in again before managing assignments.'
    if (cause.status === 403) return 'Your account cannot manage assignments for this project.'
    if (cause.status === 404) return 'This project is no longer available to your account.'
    if (cause.status === 409) return 'Assignments changed elsewhere. Reload this project and try again.'
    if (cause.status === 422) return cause.message || 'Choose up to 20 active freelancers and try again.'
  }
  return cause instanceof Error ? cause.message : 'Freelancer assignments could not be updated.'
}

export function FreelancerAssignmentPanel({
  sessionId,
  onAssignmentsUpdated,
}: {
  sessionId: string
  onAssignmentsUpdated?: () => void
}) {
  const [directory, setDirectory] = useState<FreelancerDirectoryResponse | null>(null)
  const [assignments, setAssignments] = useState<ProjectAssignmentsResponse | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [searchInput, setSearchInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const [assignmentsLoading, setAssignmentsLoading] = useState(true)
  const [directoryLoading, setDirectoryLoading] = useState(true)
  const [confirmingAction, setConfirmingAction] = useState<'save' | 'revoke_all' | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(searchInput.trim())
      setOffset(0)
    }, 200)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  useEffect(() => {
    let active = true
    setAssignmentsLoading(true)
    setError('')
    getProjectAssignments(sessionId).then((nextAssignments) => {
      if (!active) return
      setAssignments(nextAssignments)
      setSelectedIds(nextAssignments.assigned_freelancers.filter((item) => item.active).map((item) => item.id))
    }).catch((cause) => {
      if (active) setError(assignmentError(cause))
    }).finally(() => { if (active) setAssignmentsLoading(false) })
    return () => { active = false }
  }, [sessionId])

  useEffect(() => {
    let active = true
    setDirectoryLoading(true)
    listFreelancers({
      offset,
      limit: PAGE_SIZE,
      search: searchQuery || undefined,
    }).then((nextDirectory) => {
      if (active) setDirectory(nextDirectory)
    }).catch((cause) => {
      if (active) setError(assignmentError(cause))
    }).finally(() => { if (active) setDirectoryLoading(false) })
    return () => { active = false }
  }, [offset, searchQuery])

  const assignedIds = useMemo(
    () => assignments?.assigned_freelancers.map((item) => item.id) ?? [],
    [assignments],
  )
  const changed = selectedIds.length !== assignedIds.length
    || selectedIds.some((id) => !assignedIds.includes(id))

  function toggle(id: string) {
    setSuccess('')
    setConfirmingAction(null)
    setSelectedIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  }

  function requestSaveConfirmation() {
    if (!changed || saving || selectedIds.length > 20) return
    setError('')
    setSuccess('')
    if (assignedIds.length > 0 || selectedIds.length === 0) {
      setConfirmingAction(selectedIds.length === 0 ? 'revoke_all' : 'save')
      return
    }
    void persistAssignments(selectedIds)
  }

  async function persistAssignments(nextIds: string[]) {
    if (saving) return
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      await updateProjectAssignments(sessionId, nextIds)
      const refreshed = await getProjectAssignments(sessionId)
      setAssignments(refreshed)
      setSelectedIds(refreshed.assigned_freelancers.filter((item) => item.active).map((item) => item.id))
      setConfirmingAction(null)
      setSuccess(
        nextIds.length === 0
          ? 'All freelancer assignments were revoked.'
          : `Saved ${refreshed.assigned_freelancers.length} freelancer assignment${refreshed.assigned_freelancers.length === 1 ? '' : 's'}.`,
      )
      onAssignmentsUpdated?.()
    } catch (cause) {
      setError(assignmentError(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      id="freelancer-assignments"
      aria-labelledby="freelancer-assignment-heading"
      className="glass-panel flex flex-col gap-4 rounded-2xl border p-4 md:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-primary">
            <Users className="size-3.5" aria-hidden="true" />
            Project access &amp; assignments
          </p>
          <h2 id="freelancer-assignment-heading" className="mt-1 text-lg font-semibold">
            Discover &amp; Assign Freelancers
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Only selected active freelancers can view this project&apos;s requirements, feasibility report, and saved PRD. Answers and scope remain owned by the client.
          </p>
        </div>
        {assignedIds.length > 0 && (
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setSelectedIds([])
              setConfirmingAction('revoke_all')
              setSuccess('')
              setError('')
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/30 bg-white/80 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/5 disabled:opacity-50"
          >
            <UserMinus className="size-3.5" aria-hidden="true" />
            Revoke all
          </button>
        )}
      </header>

      {assignmentsLoading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
          Loading current project assignments…
        </p>
      ) : (
        <>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Currently assigned ({assignments?.assigned_freelancers.length ?? 0})
            </h3>
            {assignments?.assigned_freelancers.length ? (
              <ul className="mt-2 flex flex-wrap gap-2">
                {assignments.assigned_freelancers.map((item) => {
                  const kept = selectedIds.includes(item.id)
                  return (
                    <li
                      key={item.id}
                      className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs ${
                        kept ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950' : 'border-amber-200 bg-amber-50/70 text-amber-900 line-through'
                      }`}
                    >
                      <UserCheck className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="font-medium">
                        {item.full_name}
                        {!item.active ? ' (inactive)' : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggle(item.id)}
                        disabled={!item.active || saving}
                        className="font-semibold text-destructive underline underline-offset-2 disabled:opacity-50"
                        aria-label={`${kept ? 'Remove' : 'Restore'} ${item.full_name}`}
                      >
                        {kept ? 'Remove' : 'Undo'}
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="mt-1.5 text-sm text-muted-foreground">
                No freelancers are currently assigned to this project.
              </p>
            )}
          </div>

          <div className="space-y-2.5 border-t pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Available active freelancers
              </h3>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
                <label htmlFor="freelancer-search" className="sr-only">Search active freelancers</label>
                <input
                  id="freelancer-search"
                  type="search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search freelancers by name…"
                  className="h-9 w-full rounded-lg border bg-white/85 pl-8 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </div>

            {directoryLoading ? (
              <p role="status" className="flex items-center gap-2 rounded-lg border bg-white/60 px-3 py-3 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
                Searching active freelancer accounts…
              </p>
            ) : directory?.items.length ? (
              <ul className="divide-y rounded-xl border bg-white/75">
                {directory.items.map((freelancer) => {
                  const selected = selectedIds.includes(freelancer.id)
                  const wasAssigned = assignedIds.includes(freelancer.id)
                  return (
                    <li key={freelancer.id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
                      <label htmlFor={`assign-${freelancer.id}`} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                        <input
                          id={`assign-${freelancer.id}`}
                          type="checkbox"
                          checked={selected}
                          disabled={saving}
                          onChange={() => toggle(freelancer.id)}
                          className="size-4 rounded accent-emerald-700"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">{freelancer.full_name}</p>
                          <p className="text-[11px] text-muted-foreground">
                            Active freelancer · ID <span className="font-mono">{freelancer.id.slice(0, 8)}</span>
                          </p>
                        </div>
                      </label>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          selected && wasAssigned
                            ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                            : selected
                              ? 'border border-sky-200 bg-sky-50 text-sky-800'
                              : wasAssigned
                                ? 'border border-amber-200 bg-amber-50 text-amber-900'
                                : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {selected && wasAssigned
                          ? 'Assigned'
                          : selected
                            ? 'Selected to assign'
                            : wasAssigned
                              ? 'Pending removal'
                              : 'Not assigned'}
                      </span>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="rounded-lg border border-dashed bg-white/60 p-4 text-sm text-muted-foreground">
                {searchQuery
                  ? `No active freelancer accounts matched "${searchQuery}".`
                  : 'No active freelancer accounts are available.'}
              </p>
            )}

            {directory && directory.total > PAGE_SIZE && (
              <nav aria-label="Freelancer pages" className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  disabled={saving || directoryLoading || offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                  className="rounded-md border bg-white/80 px-2.5 py-1.5 text-xs font-medium disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="text-xs text-muted-foreground">
                  {offset + 1}–{Math.min(offset + PAGE_SIZE, directory.total)} of {directory.total}
                </span>
                <button
                  type="button"
                  disabled={saving || directoryLoading || offset + PAGE_SIZE >= directory.total}
                  onClick={() => setOffset(offset + PAGE_SIZE)}
                  className="rounded-md border bg-white/80 px-2.5 py-1.5 text-xs font-medium disabled:opacity-40"
                >
                  Next
                </button>
              </nav>
            )}
          </div>

          {confirmingAction && (
            <div
              role="region"
              aria-label="Confirm assignment changes"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950"
            >
              <p className="font-medium">
                {confirmingAction === 'revoke_all'
                  ? 'Confirm revoking all freelancer access for this project? Previously assigned freelancers will lose access immediately.'
                  : `Confirm updating project assignments to ${selectedIds.length} freelancer${selectedIds.length === 1 ? '' : 's'}? This replaces the current assignment list.`}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void persistAssignments(selectedIds)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-950 disabled:opacity-50"
                >
                  {saving ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Check className="size-3.5" aria-hidden="true" />}
                  {saving ? 'Updating…' : 'Confirm'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmingAction(null)}
                  className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              {error}
            </p>
          )}
          {success && (
            <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
              {success}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <span className="text-xs text-muted-foreground">
              {selectedIds.length} selected (maximum 20)
            </span>
            <button
              type="button"
              disabled={saving || !changed || selectedIds.length > 20}
              onClick={requestSaveConfirmation}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {saving ? 'Saving…' : 'Save assignments'}
            </button>
          </div>
        </>
      )}
    </section>
  )
}
