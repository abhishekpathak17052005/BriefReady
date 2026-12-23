'use client'

import { useEffect, useState } from 'react'
import { Check, Loader2, Search, ShieldCheck, UserCheck, UserX } from 'lucide-react'
import {
  adoptLegacyProjectOwner,
  ApiRequestError,
  listAdminUsers,
  listSecurityAuditLogs,
  updateUserAccountStatus,
  type AdminUserDirectoryResponse,
  type AdminUserItem,
  type AdminUserRole,
  type AdminUserStatus,
  type SecurityAuditResponse,
} from '@/lib/clarification-api'

const PAGE_SIZE = 15

function adminError(cause: unknown, fallback: string): string {
  if (cause instanceof ApiRequestError) {
    if (cause.status === 401) return 'Your session expired. Sign in again to continue.'
    if (cause.status === 403) return 'Administrator privileges are required for this action.'
    return cause.message || fallback
  }
  return cause instanceof Error ? cause.message : fallback
}

export function AdminUserDirectoryPanel({
  currentAdminId,
  onClientListLoaded,
}: {
  currentAdminId?: string
  onClientListLoaded?: (clients: AdminUserItem[]) => void
}) {
  const [directory, setDirectory] = useState<AdminUserDirectoryResponse | null>(null)
  const [audits, setAudits] = useState<SecurityAuditResponse | null>(null)
  const [searchInput, setSearchInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<'' | AdminUserRole>('')
  const [statusFilter, setStatusFilter] = useState<'' | AdminUserStatus>('')
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [auditLoading, setAuditLoading] = useState(true)
  const [error, setError] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [pendingStatusUser, setPendingStatusUser] = useState<{
    user: AdminUserItem
    nextStatus: AdminUserStatus
  } | null>(null)
  const [statusReason, setStatusReason] = useState('')
  const [updatingUserId, setUpdatingUserId] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(searchInput.trim())
      setOffset(0)
    }, 200)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  async function loadUsers() {
    setLoading(true)
    setError('')
    try {
      const result = await listAdminUsers({
        offset,
        limit: PAGE_SIZE,
        search: searchQuery || undefined,
        role: roleFilter || undefined,
        status: statusFilter || undefined,
      })
      setDirectory(result)
      onClientListLoaded?.(
        result.items.filter((item) => item.role === 'CLIENT' && item.status === 'ACTIVE'),
      )
    } catch (cause) {
      setError(adminError(cause, 'User directory could not be loaded.'))
    } finally {
      setLoading(false)
    }
  }

  async function loadAudits() {
    setAuditLoading(true)
    try {
      const result = await listSecurityAuditLogs({ offset: 0, limit: 15 })
      setAudits(result)
    } catch {
      // Leave audit section non-blocking if directory succeeded.
    } finally {
      setAuditLoading(false)
    }
  }

  useEffect(() => {
    void loadUsers()
  }, [offset, searchQuery, roleFilter, statusFilter])

  useEffect(() => {
    void loadAudits()
  }, [])

  async function confirmStatusChange() {
    if (!pendingStatusUser || updatingUserId) return
    const { user, nextStatus } = pendingStatusUser
    setUpdatingUserId(user.id)
    setError('')
    setStatusMessage('')
    try {
      const updated = await updateUserAccountStatus(user.id, {
        status: nextStatus,
        reason: statusReason.trim() || undefined,
      })
      setDirectory((prev) =>
        prev
          ? {
            ...prev,
            items: prev.items.map((item) => (item.id === updated.id ? updated : item)),
          }
          : prev,
      )
      setPendingStatusUser(null)
      setStatusReason('')
      setStatusMessage(
        `${updated.full_name} is now ${updated.status.toLowerCase()}${updated.status === 'INACTIVE' ? ' (active sessions revoked)' : ''}.`,
      )
      void loadAudits()
    } catch (cause) {
      setError(adminError(cause, 'Could not update account status.'))
    } finally {
      setUpdatingUserId('')
    }
  }

  return (
    <section className="flex flex-col gap-5">
      <div id="users" className="glass-panel scroll-mt-24 rounded-2xl border p-4 md:p-5 space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-primary">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              User directory
            </p>
            <h2 className="mt-1 text-lg font-semibold">Accounts, Roles &amp; Activation</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Search registered users, review roles and project counts, and activate or deactivate accounts. Deactivating an account revokes its active sessions immediately.
            </p>
          </div>
          {directory && (
            <span className="rounded-full border bg-card/80 px-3 py-1 text-xs font-medium text-muted-foreground">
              {directory.total} user{directory.total === 1 ? '' : 's'}
            </span>
          )}
        </header>

        <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card/70 p-3">
          <div className="min-w-48 flex-1">
            <label htmlFor="admin-user-search" className="block text-xs font-medium text-muted-foreground">
              Search name or email
            </label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
              <input
                id="admin-user-search"
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search users…"
                className="h-9 w-full rounded-lg border bg-card pl-8 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Role
            <select
              value={roleFilter}
              onChange={(event) => { setRoleFilter(event.target.value as '' | AdminUserRole); setOffset(0) }}
              className="h-9 rounded-lg border bg-card px-2.5 text-sm"
            >
              <option value="">All roles</option>
              <option value="CLIENT">Client</option>
              <option value="FREELANCER">Freelancer</option>
              <option value="ADMIN">Admin</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Status
            <select
              value={statusFilter}
              onChange={(event) => { setStatusFilter(event.target.value as '' | AdminUserStatus); setOffset(0) }}
              className="h-9 rounded-lg border bg-card px-2.5 text-sm"
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </label>
        </div>

        {statusMessage && (
          <p role="status" className="rounded-lg border border-success bg-success-soft p-3 text-sm text-success">
            {statusMessage}
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            {error}
          </p>
        )}

        {pendingStatusUser && (
          <div
            role="region"
            aria-label="Confirm account status change"
            className="flex flex-col gap-3 rounded-xl border border-warning bg-warning-soft p-4 text-sm text-warning-foreground"
          >
            <p className="font-semibold">
              Confirm changing {pendingStatusUser.user.full_name} ({pendingStatusUser.user.email}) to{' '}
              {pendingStatusUser.nextStatus}?
            </p>
            <label className="block text-xs font-medium">
              Optional audit reason
              <input
                type="text"
                maxLength={300}
                value={statusReason}
                onChange={(event) => setStatusReason(event.target.value)}
                placeholder="Reason for status change…"
                className="mt-1 h-9 w-full rounded-lg border border-warning bg-card px-3 text-sm"
              />
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={Boolean(updatingUserId)}
                onClick={() => void confirmStatusChange()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-warning-soft px-3 py-1.5 text-xs font-semibold text-warning-foreground hover:bg-warning-soft disabled:opacity-50"
              >
                {updatingUserId ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Check className="size-3.5" aria-hidden="true" />}
                Confirm
              </button>
              <button
                type="button"
                disabled={Boolean(updatingUserId)}
                onClick={() => { setPendingStatusUser(null); setStatusReason('') }}
                className="rounded-lg border border-warning bg-card px-3 py-1.5 text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
            Loading user directory…
          </p>
        ) : directory?.items.length ? (
          <div className="responsive-table rounded-xl border bg-card/80">
            <table role="table" className="w-full border-collapse text-left text-sm">
              <thead role="rowgroup" className="bg-muted/60 text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr role="row">
                  <th role="columnheader" className="px-3 py-2.5 font-semibold">User</th>
                  <th role="columnheader" className="px-3 py-2.5 font-semibold">Role</th>
                  <th role="columnheader" className="px-3 py-2.5 font-semibold">Status</th>
                  <th role="columnheader" className="px-3 py-2.5 font-semibold">Projects</th>
                  <th role="columnheader" className="px-3 py-2.5 font-semibold">Created</th>
                  <th role="columnheader" className="px-3 py-2.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y">
                {directory.items.map((account) => {
                  const isSelf = currentAdminId === account.id
                  const nextStatus: AdminUserStatus = account.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'
                  return (
                    <tr role="row" key={account.id} className="align-middle">
                      <td role="cell" className="px-3 py-2.5">
                        <p className="font-medium text-foreground">{account.full_name}</p>
                        <p className="text-xs text-muted-foreground">{account.email}</p>
                      </td>
                      <td role="cell" data-label="Role" className="px-3 py-2.5">
                        <span className="rounded-full border bg-muted/50 px-2.5 py-0.5 text-xs font-semibold">
                          {account.role}
                        </span>
                      </td>
                      <td role="cell" data-label="Status" className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            account.status === 'ACTIVE'
                              ? 'border border-success bg-success-soft text-success'
                              : 'border border-border bg-muted text-muted-foreground'
                          }`}
                        >
                          {account.status}
                        </span>
                      </td>
                      <td role="cell" data-label="Projects" className="px-3 py-2.5 text-xs text-muted-foreground">
                        {account.role === 'FREELANCER'
                          ? `${account.assigned_project_count} assigned`
                          : account.role === 'CLIENT'
                            ? `${account.owned_project_count} owned`
                            : 'Global access'}
                      </td>
                      <td role="cell" data-label="Created" className="px-3 py-2.5 text-xs text-muted-foreground">
                        {account.created_at ? new Date(account.created_at).toLocaleDateString() : '—'}
                      </td>
                      <td role="cell" data-label="Action" className="px-3 py-2.5 text-right">
                        {isSelf ? (
                          <span className="text-xs font-medium text-muted-foreground">Current admin</span>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(updatingUserId)}
                            onClick={() => setPendingStatusUser({ user: account, nextStatus })}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                              account.status === 'ACTIVE'
                                ? 'border-destructive/30 text-destructive hover:bg-destructive/5'
                                : 'border-border text-primary hover:bg-accent'
                            }`}
                          >
                            {account.status === 'ACTIVE' ? (
                              <>
                                <UserX className="size-3.5" aria-hidden="true" />
                                Deactivate
                              </>
                            ) : (
                              <>
                                <UserCheck className="size-3.5" aria-hidden="true" />
                                Activate
                              </>
                            )}
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-xl border border-dashed bg-card/60 p-6 text-center text-sm text-muted-foreground">
            No user accounts match the current search or filters.
          </p>
        )}

        {directory && directory.total > PAGE_SIZE && (
          <nav aria-label="User directory pages" className="flex items-center justify-between">
            <button
              type="button"
              disabled={loading || offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              className="rounded-lg border bg-card/80 px-3 py-1.5 text-xs disabled:opacity-40"
            >
              Previous
            </button>
            <span className="text-xs text-muted-foreground">
              {offset + 1}–{Math.min(offset + PAGE_SIZE, directory.total)} of {directory.total}
            </span>
            <button
              type="button"
              disabled={loading || offset + PAGE_SIZE >= directory.total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
              className="rounded-lg border bg-card/80 px-3 py-1.5 text-xs disabled:opacity-40"
            >
              Next
            </button>
          </nav>
        )}
      </div>

      {/* Security & Assignment Audit Events */}
      <div className="glass-panel rounded-2xl border p-4 md:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Recent Security &amp; Assignment Audit Events</h2>
          <button
            type="button"
            disabled={auditLoading}
            onClick={() => void loadAudits()}
            className="rounded-lg border bg-card/80 px-2.5 py-1 text-xs font-medium hover:bg-card disabled:opacity-50"
          >
            Refresh
          </button>
        </div>
        {auditLoading ? (
          <p role="status" className="text-sm text-muted-foreground">Loading audit events…</p>
        ) : audits?.items.length ? (
          <ul className="divide-y rounded-xl border bg-card/75">
            {audits.items.map((item) => (
              <li key={item.audit_id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                <div>
                  <span className="font-mono font-semibold text-foreground">{item.event}</span>
                  {item.outcome && (
                    <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase">
                      {item.outcome}
                    </span>
                  )}
                  <p className="mt-0.5 text-muted-foreground">
                    Actor: <span className="font-mono">{item.actor_id.slice(0, 8)}</span>
                    {item.session_id ? <> · Session: <span className="font-mono">{item.session_id.slice(0, 8)}</span></> : null}
                    {item.target_user_id ? <> · Target: <span className="font-mono">{item.target_user_id.slice(0, 8)}</span></> : null}
                    {item.reason ? ` · ${item.reason}` : ''}
                  </p>
                </div>
                <span className="text-muted-foreground">{new Date(item.timestamp).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No security or assignment audit events recorded yet.</p>
        )}
      </div>
    </section>
  )
}

export function LegacyOwnerAdoptionControl({
  sessionId,
  activeClients,
  onAdopted,
}: {
  sessionId: string
  activeClients: AdminUserItem[]
  onAdopted: () => void
}) {
  const [ownerId, setOwnerId] = useState('')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function handleAdopt() {
    if (!ownerId.trim() || reason.trim().length < 5 || saving) return
    setSaving(true)
    setError('')
    try {
      await adoptLegacyProjectOwner(sessionId, { owner_id: ownerId.trim(), reason: reason.trim() })
      onAdopted()
    } catch (cause) {
      setError(adminError(cause, 'Could not assign legacy project owner.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mt-3 rounded-xl border border-warning bg-warning-soft/60 p-3 text-xs space-y-2">
      <p className="font-semibold text-warning-foreground">Adopt ownerless legacy project</p>
      <label className="block font-medium text-warning-foreground">
        Target active client
        <select
          value={ownerId}
          onChange={(event) => setOwnerId(event.target.value)}
          className="mt-1 h-8 w-full rounded border bg-card px-2 text-xs"
        >
          <option value="">Select verified client account…</option>
          {activeClients.map((client) => (
            <option key={client.id} value={client.id}>
              {client.full_name} ({client.email})
            </option>
          ))}
        </select>
      </label>
      <label className="block font-medium text-warning-foreground">
        Audit reason (min 5 characters)
        <input
          type="text"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Verified historical owner via ticket…"
          className="mt-1 h-8 w-full rounded border bg-card px-2 text-xs"
        />
      </label>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <button
        type="button"
        disabled={saving || !ownerId || reason.trim().length < 5}
        onClick={() => void handleAdopt()}
        className="rounded bg-warning-soft px-2.5 py-1.5 font-semibold text-warning-foreground hover:bg-warning-soft disabled:opacity-50"
      >
        {saving ? 'Adopting…' : 'Assign verified owner'}
      </button>
    </div>
  )
}
