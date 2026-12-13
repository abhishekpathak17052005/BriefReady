const MY_PROJECTS_RETURN_KEY = 'briefready:my-projects-return-session'

export function rememberMyProjectsReturn(sessionId: string) {
  try {
    window.sessionStorage.setItem(MY_PROJECTS_RETURN_KEY, sessionId)
  } catch {
    // Navigation continues with its normal route fallback when storage is unavailable.
  }
}

export function cameFromMyProjects(sessionId: string): boolean {
  try {
    return window.sessionStorage.getItem(MY_PROJECTS_RETURN_KEY) === sessionId
  } catch {
    return false
  }
}

export function clearMyProjectsReturn() {
  try {
    window.sessionStorage.removeItem(MY_PROJECTS_RETURN_KEY)
  } catch {
    // Optional navigation context only.
  }
}

export function projectBackHref(sessionId: string, fallback: string): string {
  return cameFromMyProjects(sessionId) ? '/dashboard/projects' : fallback
}
