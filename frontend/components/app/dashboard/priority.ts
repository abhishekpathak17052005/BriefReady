import type {
  ClientProposalSummaryItem,
  ProjectExecutionSummary,
  ProjectListItem,
  ProjectRequestSummary,
} from '@/lib/clarification-api'
import { getClientProposalResumeTarget } from '@/lib/proposal-resume'
import type { Period } from '@/lib/types'

export type NeedsYouKind =
  | 'overdue'
  | 'signature'
  | 'decision'
  | 'counter_offer'
  | 'questions'
  | 'messages'

export interface NeedsYouItem {
  id: string
  kind: NeedsYouKind
  priority: number
  title: string
  context: string
  meta?: string
  statusLabel: string
  actionLabel: string
  href: string
  sortDate: number
}

const PRIORITY_RANK: Record<NeedsYouKind, number> = {
  overdue: 1,
  signature: 2,
  decision: 2,
  counter_offer: 3,
  questions: 4,
  messages: 5,
}

const INR_FORMATTER = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
})

export function formatMoney(amount: number | null | undefined, currency?: string | null): string {
  if (amount == null || !Number.isFinite(amount)) return 'Budget not set'
  const code = (currency || 'INR').toUpperCase()
  if (code === 'INR') return INR_FORMATTER.format(amount)
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: 0,
    }).format(amount)
  } catch {
    return `${code} ${amount.toLocaleString('en-IN')}`
  }
}

export function formatRelativeDate(
  iso: string | null | undefined,
  now: Date = new Date(),
  prefix: 'Due' | 'Updated' = 'Due',
): string {
  if (!iso) return 'No date set'
  const target = new Date(iso)
  if (Number.isNaN(target.getTime())) return 'No date set'

  const startNow = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime()
  const dayDiff = Math.round((startTarget - startNow) / 86_400_000)

  if (prefix === 'Due') {
    if (dayDiff < -1) return `Overdue by ${Math.abs(dayDiff)} days`
    if (dayDiff === -1) return 'Overdue by 1 day'
    if (dayDiff === 0) return 'Due today'
    if (dayDiff === 1) return 'Due tomorrow'
    if (dayDiff <= 14) return `Due in ${dayDiff} days`
    return `Due ${target.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
  }

  if (dayDiff === 0) return 'Updated today'
  if (dayDiff === -1) return 'Updated yesterday'
  if (dayDiff < -1 && dayDiff >= -14) return `Updated ${Math.abs(dayDiff)} days ago`
  return `Updated ${target.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
}

export function isWithinPeriod(iso: string | null | undefined, period: Period, now: Date = new Date()): boolean {
  if (period === 'all-time') return true
  if (!iso) return false
  const target = new Date(iso)
  if (Number.isNaN(target.getTime())) return false

  if (period === 'this-month') {
    return target.getFullYear() === now.getFullYear() && target.getMonth() === now.getMonth()
  }

  // last-30
  const cutoff = now.getTime() - 30 * 86_400_000
  return target.getTime() >= cutoff
}

function isPastDate(iso: string | null | undefined, now: Date): boolean {
  if (!iso) return false
  const target = new Date(iso)
  if (Number.isNaN(target.getTime())) return false
  const startNow = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime()
  return startTarget < startNow
}

function toTimestamp(iso: string | null | undefined): number {
  if (!iso) return 0
  const t = new Date(iso).getTime()
  return Number.isNaN(t) ? 0 : t
}

function firstLine(text: string, fallback = 'Untitled project'): string {
  const line = text.trim().split(/\r?\n/)[0]?.trim() ?? ''
  return line.length > 72 ? `${line.slice(0, 71).trimEnd()}…` : line || fallback
}

export function sortNeedsYou(items: NeedsYouItem[]): NeedsYouItem[] {
  return [...items].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority
    if (a.kind === 'overdue' && b.kind === 'overdue') {
      return a.sortDate - b.sortDate // most overdue first
    }
    return b.sortDate - a.sortDate // newest first within same bucket
  })
}

export function buildClientNeedsYou(
  proposals: readonly ClientProposalSummaryItem[],
  projects: readonly ProjectListItem[],
  now: Date = new Date(),
): NeedsYouItem[] {
  const items: NeedsYouItem[] = []

  for (const proposal of proposals) {
    const resume = getClientProposalResumeTarget(proposal)
    const statusUpper = (proposal.workflow_status || '').toUpperCase()
    const isClosed =
      proposal.status === 'REJECTED' ||
      proposal.status === 'WITHDRAWN' ||
      proposal.status === 'EXPIRED' ||
      statusUpper === 'COMPLETED' ||
      statusUpper === 'CANCELLED'
    if (isClosed) continue

    const isOverdue = isPastDate(proposal.latest_completion_date, now)
    const needsSign =
      statusUpper === 'READY_FOR_AGREEMENT' ||
      statusUpper === 'AGREEMENT_DRAFT' ||
      statusUpper === 'AWAITING_SIGNATURES' ||
      statusUpper === 'PENDING_SIGNATURE' ||
      (Boolean(proposal.agreement_id) && statusUpper !== 'FULLY_EXECUTED' && statusUpper !== 'EXECUTED' && statusUpper !== 'ACTIVE')
    const isCounterOffer =
      proposal.needs_client_action &&
      (proposal.status === 'NEGOTIATING' || statusUpper.includes('COUNTER'))

    const otherPerson = proposal.freelancer_name || 'Freelancer'
    const moneyText = proposal.latest_budget != null ? formatMoney(proposal.latest_budget, proposal.latest_currency) : undefined

    if (isOverdue) {
      items.push({
        id: `proposal-overdue-${proposal.request_id}`,
        kind: 'overdue',
        priority: PRIORITY_RANK.overdue,
        title: proposal.project_title || 'Project proposal',
        context: otherPerson,
        meta: formatRelativeDate(proposal.latest_completion_date, now, 'Due'),
        statusLabel: 'Overdue',
        actionLabel: 'Review',
        href: resume.path,
        sortDate: toTimestamp(proposal.latest_completion_date),
      })
    } else if (needsSign) {
      items.push({
        id: `proposal-sign-${proposal.request_id}`,
        kind: 'signature',
        priority: PRIORITY_RANK.signature,
        title: proposal.project_title || 'Project agreement',
        context: otherPerson,
        meta: moneyText,
        statusLabel: 'Agreement to sign',
        actionLabel: 'Sign',
        href: resume.path,
        sortDate: toTimestamp(proposal.last_activity_at || proposal.updated_at),
      })
    } else if (isCounterOffer) {
      items.push({
        id: `proposal-counter-${proposal.request_id}`,
        kind: 'counter_offer',
        priority: PRIORITY_RANK.counter_offer,
        title: proposal.project_title || 'Project proposal',
        context: otherPerson,
        meta: moneyText,
        statusLabel: 'Counter-offer',
        actionLabel: 'Review',
        href: resume.path,
        sortDate: toTimestamp(proposal.last_activity_at || proposal.updated_at),
      })
    } else if (proposal.unread_messages_count > 0) {
      items.push({
        id: `proposal-msg-${proposal.request_id}`,
        kind: 'messages',
        priority: PRIORITY_RANK.messages,
        title: proposal.project_title || 'Project conversation',
        context: otherPerson,
        meta: `${proposal.unread_messages_count} unread`,
        statusLabel: 'Unread messages',
        actionLabel: 'Reply',
        href: resume.path,
        sortDate: toTimestamp(proposal.last_activity_at || proposal.updated_at),
      })
    }
  }

  for (const project of projects) {
    const unanswered = Math.max(0, project.progress.total_questions - project.progress.answered_questions)
    if (unanswered > 0 && project.status !== 'complete') {
      items.push({
        id: `project-q-${project.session_id}`,
        kind: 'questions',
        priority: PRIORITY_RANK.questions,
        title: firstLine(project.original_request),
        context: `${unanswered} ${unanswered === 1 ? 'question' : 'questions'} waiting`,
        meta: formatRelativeDate(project.updated_at, now, 'Updated'),
        statusLabel: `${unanswered} ${unanswered === 1 ? 'question' : 'questions'}`,
        actionLabel: 'Answer',
        href: `/dashboard/clarification-sessions/${encodeURIComponent(project.session_id)}`,
        sortDate: toTimestamp(project.updated_at),
      })
    }
  }

  return sortNeedsYou(items)
}

export function buildFreelancerNeedsYou(
  requests: readonly ProjectRequestSummary[],
  progressItems: readonly ProjectExecutionSummary[],
  now: Date = new Date(),
): NeedsYouItem[] {
  const items: NeedsYouItem[] = []

  for (const req of requests) {
    const isClosed = req.status === 'REJECTED' || req.status === 'WITHDRAWN' || req.status === 'EXPIRED'
    if (isClosed) continue

    const clientName = req.client?.full_name || 'Client'
    const isOverdue = req.status === 'PENDING' && isPastDate(req.expires_at, now)
    const isNewDecision = req.status === 'PENDING' || req.status === 'READY_FOR_AGREEMENT'
    const isCounter = req.status === 'NEGOTIATING'
    const href = `/dashboard/project-requests/${encodeURIComponent(req.request_id)}`

    if (isOverdue) {
      items.push({
        id: `req-overdue-${req.request_id}`,
        kind: 'overdue',
        priority: PRIORITY_RANK.overdue,
        title: req.project_title || 'Project request',
        context: clientName,
        meta: formatRelativeDate(req.expires_at, now, 'Due'),
        statusLabel: 'Overdue',
        actionLabel: 'Review',
        href,
        sortDate: toTimestamp(req.expires_at),
      })
    } else if (isNewDecision) {
      items.push({
        id: `req-decision-${req.request_id}`,
        kind: req.status === 'READY_FOR_AGREEMENT' ? 'signature' : 'decision',
        priority: req.status === 'READY_FOR_AGREEMENT' ? PRIORITY_RANK.signature : PRIORITY_RANK.decision,
        title: req.project_title || 'Project request',
        context: clientName,
        meta: req.latest_offer?.proposed_budget != null ? formatMoney(req.latest_offer.proposed_budget, req.latest_offer.currency) : undefined,
        statusLabel: req.status === 'READY_FOR_AGREEMENT' ? 'Agreement ready' : 'New request',
        actionLabel: req.status === 'READY_FOR_AGREEMENT' ? 'Sign' : 'Review',
        href,
        sortDate: toTimestamp(req.updated_at || req.requested_at),
      })
    } else if (isCounter) {
      items.push({
        id: `req-counter-${req.request_id}`,
        kind: 'counter_offer',
        priority: PRIORITY_RANK.counter_offer,
        title: req.project_title || 'Project negotiation',
        context: clientName,
        meta: req.latest_offer?.proposed_budget != null ? formatMoney(req.latest_offer.proposed_budget, req.latest_offer.currency) : undefined,
        statusLabel: 'Counter-offer',
        actionLabel: 'Respond',
        href: `${href}#negotiate`,
        sortDate: toTimestamp(req.updated_at),
      })
    } else if (req.unread_messages_count > 0) {
      items.push({
        id: `req-msg-${req.request_id}`,
        kind: 'messages',
        priority: PRIORITY_RANK.messages,
        title: req.project_title || 'Project request',
        context: clientName,
        meta: `${req.unread_messages_count} unread`,
        statusLabel: 'Unread messages',
        actionLabel: 'Reply',
        href,
        sortDate: toTimestamp(req.updated_at),
      })
    }
  }

  for (const proj of progressItems) {
    if (proj.status === 'COMPLETED' || proj.status === 'CANCELLED') continue
    const href = `/dashboard/project-progress/${encodeURIComponent(proj.session_id)}`

    if (isPastDate(proj.next_deadline, now)) {
      items.push({
        id: `prog-overdue-${proj.execution_id}`,
        kind: 'overdue',
        priority: PRIORITY_RANK.overdue,
        title: proj.project_title || 'Active project',
        context: proj.current_active_phase || proj.client_name || 'Active milestone',
        meta: formatRelativeDate(proj.next_deadline, now, 'Due'),
        statusLabel: 'Overdue',
        actionLabel: 'Open',
        href,
        sortDate: toTimestamp(proj.next_deadline),
      })
    } else if (proj.unread_chat_count > 0) {
      items.push({
        id: `prog-msg-${proj.execution_id}`,
        kind: 'messages',
        priority: PRIORITY_RANK.messages,
        title: proj.project_title || 'Active project',
        context: proj.client_name || 'Client',
        meta: `${proj.unread_chat_count} unread`,
        statusLabel: 'Unread messages',
        actionLabel: 'Reply',
        href,
        sortDate: toTimestamp(proj.last_activity_at),
      })
    }
  }

  return sortNeedsYou(items)
}

export function dashboardGreeting(now: Date = new Date()): string {
  const hour = now.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}
