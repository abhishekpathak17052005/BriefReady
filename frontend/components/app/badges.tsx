import { Briefcase, CheckCircle2, Clock, UserCheck } from 'lucide-react'
import type { BriefStatus, RequirementStatus, Role } from '@/lib/types'
import { cn } from '@/lib/utils'

export function StatusBadge({ status }: { status: BriefStatus }) {
  const approved = status === 'approved'
  const Icon = approved ? CheckCircle2 : Clock
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium',
        approved
          ? 'border-brand/30 bg-secondary text-primary'
          : 'border-warning/40 bg-warning-soft text-warning-foreground',
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      {approved ? 'Approved' : 'Draft'}
    </span>
  )
}

export function RoleBadge({ role }: { role: Role }) {
  const client = role === 'CLIENT'
  const Icon = client ? UserCheck : Briefcase
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium',
        client ? 'bg-secondary text-primary' : 'bg-muted text-foreground/80',
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      {client ? 'Client' : 'Freelancer'}
    </span>
  )
}

const REQ_STYLES: Record<RequirementStatus, string> = {
  confirmed: 'bg-secondary text-primary',
  unclear: 'bg-warning-soft text-warning-foreground',
  missing: 'bg-muted text-muted-foreground',
}

export function RequirementBadge({ status }: { status: RequirementStatus }) {
  return (
    <span className={cn('rounded-md px-2 py-0.5 text-xs font-semibold capitalize', REQ_STYLES[status])}>{status}</span>
  )
}

export function BriefId({ id }: { id: string }) {
  return <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-foreground/80">{id}</span>
}
