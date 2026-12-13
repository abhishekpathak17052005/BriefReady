export type AuthRole = 'CLIENT' | 'FREELANCER' | 'ADMIN'
export interface AuthUser { id: string; full_name: string; email: string; role: AuthRole; status: 'ACTIVE'; mfa_enabled?: boolean }
export interface AuthResult { user: AuthUser }
export interface AuthLoginResult {
  user: AuthUser | null
  mfa_required?: boolean
  challenge_token?: string | null
  masked_email?: string | null
  expires_in_seconds?: number | null
}
export interface MfaChallengeResult {
  challenge_token: string
  masked_email: string
  expires_in_seconds: number
  message: string
}
export interface AuthSessionItem {
  session_id: string
  created_at: string
  expires_at: string
  last_seen_at?: string | null
  device_label: string
  is_current: boolean
}
export interface AuthSessionListResult {
  items: AuthSessionItem[]
}
const configuredApiBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '')
const API_BASE = configuredApiBase || (import.meta.env.PROD ? '' : 'http://localhost:8000')
let csrfToken: string | null = null
let csrfFetchedAt = 0
let csrfInFlight: Promise<string | null> | null = null

// User cache to avoid repeated /auth/me calls
let cachedUser: AuthUser | null | undefined = undefined
let userCacheFetchedAt = 0
const USER_CACHE_TTL = 30000 // 30 seconds

async function request(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init)
  } catch (cause) {
    if (cause instanceof TypeError) {
      throw new Error(
        `Cannot reach the BriefReady API at ${API_BASE || window.location.origin}. Check the deployed VITE_API_BASE_URL and backend CORS_ORIGINS settings, then redeploy the frontend.`,
      )
    }
    throw cause
  }
}

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') return null
  for (const part of document.cookie.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const name = part.slice(0, idx).trim()
    if (name === 'briefready_csrf') {
      const value = part.slice(idx + 1).trim()
      return value ? decodeURIComponent(value) : null
    }
  }
  return null
}

async function decode(response: Response) {
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail = body?.error?.message ?? body?.detail
    throw new Error(typeof detail === 'string' ? detail : `Request failed (${response.status})`)
  }
  return body
}
async function csrf(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh) {
    const cookieValue = readCsrfCookie()
    if (cookieValue) {
      csrfToken = cookieValue
      return cookieValue
    }
    if (csrfToken && Date.now() - csrfFetchedAt < 50 * 60 * 1000) return csrfToken
  }
  if (csrfInFlight && !forceRefresh) return csrfInFlight
  csrfInFlight = (async () => {
    const response = await request(`${API_BASE}/api/v1/auth/csrf`, { credentials: 'include' })
    const body = await decode(response)
    csrfToken = body.csrf_token ?? null
    csrfFetchedAt = Date.now()
    return csrfToken
  })().finally(() => {
    csrfInFlight = null
  })
  return csrfInFlight
}
export function clearCachedCsrfToken(): void {
  csrfToken = null
  csrfFetchedAt = 0
}
export function clearUserCache(): void {
  cachedUser = undefined
  userCacheFetchedAt = 0
}
export async function csrfHeaders(): Promise<Record<string, string>> {
  return { 'X-CSRF-Token': (await csrf(false)) ?? '' }
}
export async function refreshCsrfHeaders(): Promise<Record<string, string>> {
  clearCachedCsrfToken()
  return { 'X-CSRF-Token': (await csrf(true)) ?? '' }
}
async function mutate(path: string, body?: unknown, method: 'POST' | 'DELETE' = 'POST') {
  const attempt = async (forceRefresh: boolean) => {
    const headers = forceRefresh ? await refreshCsrfHeaders() : await csrfHeaders()
    return request(`${API_BASE}/api/v1/auth/${path}`, {
      method, credentials: 'include',
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }
  let response = await attempt(false)
  if (response.status === 403) {
    const cloned = response.clone()
    const errBody = await cloned.json().catch(() => ({}))
    const detail = String(errBody?.error?.message ?? errBody?.detail ?? '')
    if (/csrf/i.test(detail)) {
      response = await attempt(true)
    }
  }
  return decode(response)
}
export async function register(input: { full_name: string; email: string; password: string; account_type: 'CLIENT' | 'FREELANCER' }): Promise<AuthResult> {
  const result = await mutate('register', input)
  csrfToken = null
  csrfFetchedAt = 0
  clearUserCache()
  return result
}
export async function login(input: { email: string; password: string }): Promise<AuthLoginResult> {
  const result = await mutate('login', input) as AuthLoginResult
  if (!result.mfa_required) {
    csrfToken = null
    csrfFetchedAt = 0
    clearUserCache()
  }
  return result
}
export async function verifyMfaLogin(input: { challenge_token: string; code: string }): Promise<AuthResult> {
  const result = await mutate('mfa/verify-login', input) as AuthResult
  csrfToken = null
  csrfFetchedAt = 0
  clearUserCache()
  return result
}
export function resendMfaLogin(input: { challenge_token: string }): Promise<MfaChallengeResult> {
  return mutate('mfa/resend', input)
}
export function requestMfaSetup(): Promise<MfaChallengeResult> {
  return mutate('mfa/setup/request')
}
export async function confirmMfaSetup(input: { challenge_token: string; code: string }): Promise<AuthResult> {
  const result = await mutate('mfa/setup/confirm', input) as AuthResult
  csrfToken = null
  csrfFetchedAt = 0
  clearUserCache()
  return result
}
export async function disableMfa(input: { password: string }): Promise<AuthResult> {
  const result = await mutate('mfa/disable', input) as AuthResult
  clearUserCache()
  return result
}
export async function listActiveSessions(): Promise<AuthSessionListResult> {
  const response = await request(`${API_BASE}/api/v1/auth/sessions`, { credentials: 'include' })
  return decode(response)
}
export async function revokeSession(sessionId: string): Promise<{ message: string }> {
  return mutate(`sessions/${encodeURIComponent(sessionId)}`, undefined, 'DELETE')
}
export function revokeOtherSessions(): Promise<{ message: string }> {
  return mutate('sessions/revoke-others')
}
export async function revokeAllSessions(): Promise<{ message: string }> {
  const result = await mutate('sessions/revoke-all') as { message: string }
  clearCachedCsrfToken()
  clearUserCache()
  return result
}
export async function demoLogin(role: 'client' | 'freelancer'): Promise<AuthResult> {
  const result = await mutate(`demo-login/${role}`)
  csrfToken = null
  csrfFetchedAt = 0
  clearUserCache()
  return result
}
export function requestPasswordReset(email: string): Promise<{ message: string }> {
  return mutate('password-reset/request', { email })
}
export async function resetPassword(token: string, newPassword: string): Promise<{ message: string }> {
  const result = await mutate('password-reset/confirm', { token, new_password: newPassword })
  clearCachedCsrfToken()
  clearUserCache()
  return result
}
export async function logout(): Promise<void> { 
  await mutate('logout')
  csrfToken = null
  csrfFetchedAt = 0
  clearUserCache()
}
export async function currentUser(): Promise<AuthUser | null> {
  // Check cache first
  const now = Date.now()
  if (cachedUser !== undefined && now - userCacheFetchedAt < USER_CACHE_TTL) {
    return cachedUser
  }
  
  const response = await request(`${API_BASE}/api/v1/auth/me`, { credentials: 'include' })
  if (response.status === 401) {
    cachedUser = null
    userCacheFetchedAt = now
    return null
  }
  const user = (await decode(response)).user as AuthUser
  cachedUser = user
  userCacheFetchedAt = now
  return user
}
