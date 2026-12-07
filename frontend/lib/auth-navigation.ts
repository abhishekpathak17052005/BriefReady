import type { AuthRole } from './auth-api'

export function dashboardLandingPath(role: AuthRole): string {
  // Every authenticated role starts at the shared, role-aware workspace overview.
  // Role-specific project routes remain available from its navigation.
  return '/dashboard'
}

export function roleCanAccessDashboardPath(role: AuthRole, path: string): boolean {
  if (path === '/dashboard' || path === '/dashboard/settings' || path === '/dashboard/help') return true
  if (/^\/dashboard\/clarification-sessions\/[^/]+(?:\/feasibility)?$/.test(path)) return true
  if (role === 'CLIENT') {
    return /^\/dashboard\/(?:projects|new|approved|clarifications|pending|briefs(?:\/[^/]+)?)$/.test(path)
  }
  if (role === 'FREELANCER') return path === '/dashboard/assigned'
  return role === 'ADMIN' && path === '/dashboard/admin'
}

export function authenticatedDashboardPath(role: AuthRole, requestedPath?: string): string {
  const path = requestedPath?.split(/[?#]/, 1)[0]
  if (path && path !== '/dashboard' && roleCanAccessDashboardPath(role, path)) return path
  return dashboardLandingPath(role)
}
