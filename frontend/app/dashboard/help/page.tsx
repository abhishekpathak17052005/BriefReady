'use client'

import { Navigate } from 'react-router-dom'
import { AlertCircle, ShieldCheck } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-provider'
import { RoleHelpSupport } from '@/components/help-center/RoleHelpSupport'
import { Link } from '@/components/navigation/link'
import { CLIENT_HELP_CONFIG } from '@/lib/help-center/client-content'
import { FREELANCER_HELP_CONFIG } from '@/lib/help-center/freelancer-content'

export default function DashboardHelpPage() {
  const { status, user, error, refreshSession } = useAuth()

  if (status === 'loading') {
    return (
      <div role="status" className="glass-panel rounded-2xl border p-8 text-center text-sm text-muted-foreground">
        Loading your Help &amp; Support workspace…
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div role="alert" className="glass-panel rounded-2xl border p-8 text-center">
        <p className="text-sm font-medium text-foreground">
          {error || 'Unable to verify your account role right now.'}
        </p>
        <button
          type="button"
          onClick={() => void refreshSession()}
          className="mt-4 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-foreground transition hover:opacity-90"
        >
          Retry session check
        </button>
      </div>
    )
  }

  if (status !== 'authenticated' || !user) {
    return <Navigate to="/sign-in" replace state={{ from: '/dashboard/help' }} />
  }

  if (user.role === 'FREELANCER') {
    return <RoleHelpSupport config={FREELANCER_HELP_CONFIG} />
  }

  if (user.role === 'CLIENT') {
    return <RoleHelpSupport config={CLIENT_HELP_CONFIG} />
  }

  if (user.role === 'ADMIN') {
    return (
      <div className="glass-panel rounded-2xl border p-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand">
          ADMINISTRATOR SUPPORT
        </p>
        <h1 className="mt-2 flex items-center gap-2 text-xl font-bold text-foreground">
          <ShieldCheck className="size-5 text-brand" aria-hidden="true" />
          Platform Administration Help
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Role-specific guides are tailored for Client and Freelancer workspaces. Use Platform Administration to review users and projects, or visit the public Help Center.
        </p>
        <div className="mt-4 flex flex-wrap gap-2.5">
          <Link
            href="/dashboard/admin"
            className="rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-foreground transition hover:opacity-90"
          >
            Open Platform Administration
          </Link>
          <Link
            href="/help-center"
            className="rounded-lg border border-border/80 bg-white/80 px-4 py-2 text-xs font-semibold text-foreground transition hover:bg-secondary"
          >
            Open Public Help Center
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div role="alert" className="glass-panel rounded-2xl border p-6">
      <h1 className="flex items-center gap-2 text-base font-semibold text-foreground">
        <AlertCircle className="size-4 text-destructive" aria-hidden="true" />
        Account role unavailable
      </h1>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        Your authenticated session does not have a recognised Client or Freelancer role assigned. Please contact{' '}
        <span className="font-mono text-foreground">[SUPPORT EMAIL]</span> for assistance.
      </p>
    </div>
  )
}
