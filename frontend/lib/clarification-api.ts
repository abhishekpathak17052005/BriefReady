export type RequirementStatus = 'confirmed' | 'unclear' | 'missing'
export type InformationSource = 'original_request' | 'client_answer' | 'none'

export interface ClarificationRequirement {
  id: string
  requirement: string
  status: RequirementStatus
  reason: string
  source_quote: string | null
  evidence: Record<string, unknown> | null
  client_answer: string | null
  information_source: InformationSource
  active: boolean
  based_on_requirement_id: string | null
  parent_decision_id: string | null
}

export interface AnswerRevision {
  previous_answer: string | null
  previous_skipped: boolean
  answer: string | null
  skipped: boolean
  changed_at: string
}

export interface ClarificationQuestion {
  id: string
  requirement_id: string
  question: string
  why_needed: string
  suggested_options: string[]
  required: boolean
  answer: string | null
  skipped: boolean
  parent_question_id: string | null
  active: boolean
  history: AnswerRevision[]
}

export interface ClarificationSession {
  session_id: string
  original_request: string
  requirements: ClarificationRequirement[]
  questions: ClarificationQuestion[]
  current_question: ClarificationQuestion | null
  progress: {
    total_questions: number
    answered_questions: number
    skipped_questions: number
    remaining_questions: number
    completion_status: 'in_progress' | 'complete'
  }
  status: 'in_progress' | 'complete'
  created_at: string
  updated_at: string
  revision: number
  generated_brief_id: string | null
  generated_brief_history: string[]
}

export interface ClarificationGeneratedBrief {
  brief_id: string
  brief_version: number
  clarification_session_id: string
  draft_status: 'draft_awaiting_client_review'
  original_request: string
  requirements: ClarificationRequirement[]
  clarification_questions: Array<{
    question: string
    related_requirement_id: string | null
    answer?: string | null
    skipped?: boolean
    required?: boolean
    why_needed?: string
  }>
  deliverables: string[]
  out_of_scope: string[]
  unresolved_decisions: Array<{
    requirement_id: string
    description: string
    status: 'unclear' | 'missing'
    reason: string
    skipped: boolean
    question_id: string | null
  }>
  missing_information: ClarificationGeneratedBrief['unresolved_decisions']
  technical_suggestions: string[]
  brief: {
    title: string
    overview: string
    scope: string
    acceptance_criteria: string[]
  }
  created_at: string
  updated_at: string
}

export type ClarificationBriefEdits = Pick<
  ClarificationGeneratedBrief['brief'],
  'title' | 'overview' | 'scope' | 'acceptance_criteria'
> & Pick<ClarificationGeneratedBrief, 'deliverables' | 'out_of_scope'>

export interface RecentClarificationSession {
  sessionId: string
  projectDescription: string
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '')
const RECENT_SESSIONS_KEY = 'briefready:clarification-sessions:v1'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
    })
  } catch {
    throw new Error('Could not connect to BriefReady. Check that the backend is running and try again.')
  }

  if (!response.ok) {
    let message = `Request failed (${response.status}). Please try again.`
    try {
      const body = await response.json()
      message = body?.error?.message ?? body?.detail ?? message
      if (typeof message !== 'string') message = `Request failed (${response.status}). Please try again.`
    } catch {
      // Keep the safe status-based message when the server did not return JSON.
    }
    throw new Error(message)
  }

  return response.json() as Promise<T>
}

export function createClarificationSession(projectDescription: string): Promise<ClarificationSession> {
  return request<ClarificationSession>('/clarification-sessions', {
    method: 'POST',
    body: JSON.stringify({ project_description: projectDescription }),
  })
}

export function getClarificationSession(sessionId: string): Promise<ClarificationSession> {
  return request<ClarificationSession>(`/clarification-sessions/${encodeURIComponent(sessionId)}`)
}

export function submitClarificationAnswer(
  sessionId: string,
  questionId: string,
  answer: string | null,
  skipped = false,
): Promise<ClarificationSession> {
  return request<ClarificationSession>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/answers/${encodeURIComponent(questionId)}`,
    { method: 'PUT', body: JSON.stringify({ answer, skipped }) },
  )
}

export function generateClarificationBrief(sessionId: string): Promise<ClarificationGeneratedBrief> {
  return request<ClarificationGeneratedBrief>(
    '/clarification-sessions/' + encodeURIComponent(sessionId) + '/generate-brief',
    { method: 'POST' },
  )
}

export function updateClarificationBrief(
  sessionId: string,
  changes: ClarificationBriefEdits,
): Promise<ClarificationGeneratedBrief> {
  return request<ClarificationGeneratedBrief>(
    '/clarification-sessions/' + encodeURIComponent(sessionId) + '/brief',
    { method: 'PUT', body: JSON.stringify(changes) },
  )
}

export function getRecentClarificationSessions(): RecentClarificationSession[] {
  if (typeof window === 'undefined') return []
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(RECENT_SESSIONS_KEY) || '[]')
    if (!Array.isArray(stored)) return []
    return stored.filter(
      (item): item is RecentClarificationSession =>
        typeof item?.sessionId === 'string' && typeof item?.projectDescription === 'string',
    )
  } catch {
    return []
  }
}

export function rememberClarificationSession(session: ClarificationSession): void {
  if (typeof window === 'undefined') return
  const recent = getRecentClarificationSessions().filter((item) => item.sessionId !== session.session_id)
  recent.unshift({ sessionId: session.session_id, projectDescription: session.original_request })
  try {
    window.localStorage.setItem(RECENT_SESSIONS_KEY, JSON.stringify(recent.slice(0, 10)))
  } catch {
    // The URL still allows reopening the session if browser storage is unavailable.
  }
}
