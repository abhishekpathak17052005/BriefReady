import type { AuthRole } from './auth-api'

export function dashboardLandingPath(): string {
  // Every authenticated role starts at the shared, role-aware workspace overview.
  // Role-specific project routes remain available from its navigation.
  return '/dashboard'
}

export function roleCanAccessDashboardPath(role: AuthRole, path: string): boolean {
  if (
    path === '/dashboard'
    || path === '/dashboard/settings'
    || path === '/dashboard/help'
    || path === '/dashboard/book-session'
  ) return true
  if (/^\/dashboard\/clarification-sessions\/[^/]+\/assign-freelancers$/.test(path)) {
    return role === 'CLIENT' || role === 'ADMIN'
  }
  if (/^\/dashboard\/clarification-sessions\/[^/]+(?:\/(?:brief|feasibility|implementation-plan|cost-estimate))?$/.test(path)) return true
  if (role === 'CLIENT') {
    return (
      /^\/dashboard\/(?:projects|new|find-freelancers|approved|clarifications|pending|profile|briefs(?:\/[^/]+)?)$/.test(path)
      || /^\/dashboard\/freelancers\/[^/]+$/.test(path)
    )
  }
  if (role === 'FREELANCER') {
    return (
      path === '/dashboard/assigned'
      || path === '/dashboard/profile'
      || path === '/dashboard/availability'
      || /^\/dashboard\/clients\/[^/]+$/.test(path)
    )
  }
  return (
    role === 'ADMIN'
    && (
      path === '/dashboard/admin'
      || /^\/dashboard\/(?:freelancers|clients)\/[^/]+$/.test(path)
    )
  )
}

export function authenticatedDashboardPath(role: AuthRole, requestedPath?: string): string {
  const path = requestedPath?.split(/[?#]/, 1)[0]
  if (path && path !== '/dashboard' && roleCanAccessDashboardPath(role, path)) return path
  return dashboardLandingPath()
}
