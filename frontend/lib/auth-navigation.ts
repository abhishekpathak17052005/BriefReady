import type { AuthRole } from './auth-api'

export function dashboardLandingPath(): string {
  // Every authenticated role starts at the shared, role-aware workspace overview.
  // Role-specific project routes remain available from its navigation.
  return '/dashboard'
}

export function roleCanAccessDashboardPath(role: AuthRole, path: string): boolean {
  if (path === '/dashboard' || path === '/dashboard/settings' || path === '/dashboard/help') return true
  if (/^\/dashboard\/project-progress(?:\/[^/]+)?$/.test(path)) return true
  if (/^\/dashboard\/agreements\/[^/]+(?:\/(?:review|sign))?$/.test(path)) return true
  if (/^\/dashboard\/project-requests\/[^/]+\/agreement$/.test(path)) return true
  if (/^\/dashboard\/assigned\/[^/]+$/.test(path)) return role === 'FREELANCER' || role === 'ADMIN'
  if (/^\/dashboard\/clarification-sessions\/[^/]+\/(?:assign-freelancers|proposal\/[^/]+)$/.test(path)) {
    return role === 'CLIENT' || role === 'ADMIN'
  }
  if (/^\/dashboard\/clarification-sessions\/[^/]+(?:\/(?:brief|feasibility|implementation-plan|cost-estimate|milestones))?$/.test(path)) return true
  if (role === 'CLIENT') {
    return (
      /^\/dashboard\/(?:projects|new|find-freelancers|approved|clarifications|pending|profile|briefs(?:\/[^/]+)?)$/.test(path)
      || /^\/dashboard\/freelancers\/[^/]+$/.test(path)
    )
  }
  if (role === 'FREELANCER') {
    return (
      path === '/dashboard/assigned'
      || path === '/dashboard/project-requests'
      || /^\/dashboard\/project-requests\/[^/]+$/.test(path)
      || path === '/dashboard/profile'
      || path === '/dashboard/availability'
      || /^\/dashboard\/clients\/[^/]+$/.test(path)
    )
  }
  return (
    role === 'ADMIN'
    && (
      path === '/dashboard/admin'
      || path === '/dashboard/project-requests'
      || /^\/dashboard\/project-requests\/[^/]+$/.test(path)
      || /^\/dashboard\/(?:freelancers|clients)\/[^/]+$/.test(path)
    )
  )
}

export function authenticatedDashboardPath(role: AuthRole, requestedPath?: string): string {
  const path = requestedPath?.split(/[?#]/, 1)[0]
  if (path && path !== '/dashboard' && roleCanAccessDashboardPath(role, path)) return path
  return dashboardLandingPath()
}
