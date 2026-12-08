import type { AuthRole } from './auth-api'

export function dashboardLandingPath(role: AuthRole): string {
  // Every authenticated role starts at the shared, role-aware workspace overview.
  // Role-specific project routes remain available from its navigation.
  return '/dashboard'
}

export function roleCanAccessDashboardPath(role: AuthRole, path: string): boolean {
  if (path === '/dashboard' || path === '/dashboard/settings' || path === '/dashboard/help') return true
  if (/^\/dashboard\/clarification-sessions\/[^/]+\/assign-freelancers$/.test(path)) {
    return role === 'CLIENT' || role === 'ADMIN'
  }
  if (/^\/dashboard\/clarification-sessions\/[^/]+(?:\/feasibility)?$/.test(path)) return true
  if (/^\/dashboard\/invitations(?:\/[^/]+)?$/.test(path)) {
    return role === 'CLIENT' || role === 'FREELANCER' || role === 'ADMIN'
  }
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
  return dashboardLandingPath(role)
}
