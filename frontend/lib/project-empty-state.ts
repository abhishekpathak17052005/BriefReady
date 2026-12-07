import type { AuthRole } from './auth-api'

export function projectEmptyState(role: AuthRole) {
  if (role === 'CLIENT') {
    return { title: 'No projects yet', message: 'Create a project to start a clarification session.', action: 'Create Project' }
  }
  if (role === 'FREELANCER') {
    return { title: 'No assigned projects yet', message: 'Projects will appear here when a client or administrator assigns them to you.', action: null }
  }
  return { title: 'No projects found', message: 'No projects match the selected filters.', action: null }
}
