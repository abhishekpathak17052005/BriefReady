import { API_BASE_URL as API_BASE, isLoopbackHost } from './api-base'

export type AuthRole = 'CLIENT' | 'FREELANCER' | 'ADMIN'
export type DemoRole = 'client' | 'freelancer'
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
const DEMO_ROLE_KEY = 'briefready:demo-role'
export const SESSION_RECHECK_EVENT = 'briefready:session-recheck'
let tabDemoRole: DemoRole | null = null
const csrfCache = new Map<DemoRole | null, { token: string | null; fetchedAt: number }>()
const csrfRequests = new Map<DemoRole | null, Promise<string | null>>()

// User cache to avoid repeated /auth/me calls
let cachedUser: AuthUser | null | undefined = undefined
let userCacheFetchedAt = 0
let userCacheGeneration = 0
const USER_CACHE_TTL = 30000 // 30 seconds

export function activeDemoRole(): DemoRole | null {
  if (tabDemoRole) return tabDemoRole
  try {
    const role = window.sessionStorage.getItem(DEMO_ROLE_KEY)
    if (role === 'client' || role === 'freelancer') tabDemoRole = role
  } catch { /* Session storage may be unavailable. */ }
  return tabDemoRole
}

function setDemoRole(role: DemoRole | null): void {
  tabDemoRole = role
  try {
    if (role) window.sessionStorage.setItem(DEMO_ROLE_KEY, role)
    else window.sessionStorage.removeItem(DEMO_ROLE_KEY)
  } catch { /* The current page can still use the in-memory role. */ }
  clearCachedCsrfToken()
  clearUserCache()
}

export function demoSessionHeaders(role = activeDemoRole()): Record<string, string> {
  return role ? { 'X-BriefReady-Demo-Role': role } : {}
}

export function requestSessionRecheck(role: DemoRole | null): void {
  if (role !== activeDemoRole()) return
  clearCachedCsrfToken()
  clearUserCache()
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_RECHECK_EVENT))
}

async function request(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init)
  } catch (cause) {
    if (cause instanceof TypeError) {
      throw new Error(
        import.meta.env.DEV
          ? 'Could not reach the local BriefReady API. Check that the backend is running and allows this page address.'
          : 'Could not reach BriefReady. Check your connection and try again.',
      )
    }
    throw cause
  }
}

function readCsrfCookie(role: DemoRole | null): string | null {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') return null
  for (const part of document.cookie.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const name = part.slice(0, idx).trim()
    if (name === (role ? `__Host-briefready_csrf_${role}` : 'briefready_csrf')) {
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
    throw new AuthRequestError(typeof detail === 'string' ? detail : `Request failed (${response.status})`, response.status)
  }
  return body
}

class AuthRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}
async function csrf(forceRefresh: boolean, role: DemoRole | null): Promise<string | null> {
  if (!forceRefresh) {
    const cookieValue = readCsrfCookie(role)
    if (cookieValue) return cookieValue
    const cached = csrfCache.get(role)
    if (cached?.token && Date.now() - cached.fetchedAt < 50 * 60 * 1000) return cached.token
  }
  const inFlight = csrfRequests.get(role)
  if (inFlight) return inFlight
  const refresh = (async () => {
    const response = await request(`${API_BASE}/api/v1/auth/csrf`, {
      credentials: 'include', headers: demoSessionHeaders(role),
    })
    const body = await decode(response)
    const token = body.csrf_token ?? null
    csrfCache.set(role, { token, fetchedAt: Date.now() })
    return token
  })().finally(() => {
    csrfRequests.delete(role)
  })
  csrfRequests.set(role, refresh)
  return refresh
}
export function clearCachedCsrfToken(): void {
  csrfCache.clear()
}
export function clearUserCache(): void {
  cachedUser = undefined
  userCacheFetchedAt = 0
  userCacheGeneration += 1
}
export async function csrfHeaders(role = activeDemoRole()): Promise<Record<string, string>> {
  return { 'X-CSRF-Token': (await csrf(false, role)) ?? '' }
}
export async function refreshCsrfHeaders(role = activeDemoRole()): Promise<Record<string, string>> {
  csrfCache.delete(role)
  return { 'X-CSRF-Token': (await csrf(true, role)) ?? '' }
}
async function mutate(path: string, body?: unknown, method: 'POST' | 'DELETE' = 'POST', role = activeDemoRole()) {
  const attempt = async (forceRefresh: boolean) => {
    const headers = forceRefresh ? await refreshCsrfHeaders(role) : await csrfHeaders(role)
    return request(`${API_BASE}/api/v1/auth/${path}`, {
      method, credentials: 'include',
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...demoSessionHeaders(role), ...headers },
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
  const result = await mutate('register', input, 'POST', null)
  setDemoRole(null)
  return result
}
export async function login(input: { email: string; password: string }): Promise<AuthLoginResult> {
  const result = await mutate('login', input, 'POST', null) as AuthLoginResult
  if (!result.mfa_required) {
    setDemoRole(null)
  }
  return result
}
export async function verifyMfaLogin(input: { challenge_token: string; code: string }): Promise<AuthResult> {
  const result = await mutate('mfa/verify-login', input, 'POST', null) as AuthResult
  setDemoRole(null)
  return result
}
export function resendMfaLogin(input: { challenge_token: string }): Promise<MfaChallengeResult> {
  return mutate('mfa/resend', input, 'POST', null)
}
export function requestMfaSetup(): Promise<MfaChallengeResult> {
  return mutate('mfa/setup/request')
}
export async function confirmMfaSetup(input: { challenge_token: string; code: string }): Promise<AuthResult> {
  const result = await mutate('mfa/setup/confirm', input) as AuthResult
  clearCachedCsrfToken()
  clearUserCache()
  return result
}
export async function disableMfa(input: { password: string }): Promise<AuthResult> {
  const result = await mutate('mfa/disable', input) as AuthResult
  clearUserCache()
  return result
}
export async function listActiveSessions(): Promise<AuthSessionListResult> {
  const response = await request(`${API_BASE}/api/v1/auth/sessions`, {
    credentials: 'include', headers: demoSessionHeaders(),
  })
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
export function canShowDemoLogin(): boolean {
  return import.meta.env.DEV && typeof window !== 'undefined'
    && isLoopbackHost(window.location.hostname)
    && (!API_BASE || (URL.canParse(API_BASE) && isLoopbackHost(new URL(API_BASE).hostname)))
}

export function publicDemoLink(role: DemoRole): string | null {
  const configuredUrl = import.meta.env.VITE_PUBLIC_DEMO_URL?.trim()
  const defaultUrl = import.meta.env.PROD && typeof window !== 'undefined'
    && (
      window.location.origin === 'https://briefready-1-fa52.onrender.com'
      || window.location.origin === 'https://gobriefready.xyz'
      || window.location.origin === 'https://www.gobriefready.xyz'
    )
    ? 'https://briefready-judge-demo.onrender.com'
    : ''
  const base = configuredUrl || defaultUrl
  if (!URL.canParse(base)) return null
  const url = new URL(base)
  if (url.protocol !== 'https:' || url.username || url.password) return null
  const link = new URL('/sign-in', url.origin)
  link.searchParams.set('demo', role)
  return link.href
}

export async function isPublicDemoEnabled(origin?: string): Promise<boolean> {
  if (!import.meta.env.PROD || (!origin && API_BASE)) return false
  const response = await request(`${origin ?? ''}/api/v1/auth/public-demo`, {
    credentials: 'omit',
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) return false
  const body = await decode(response)
  return body?.enabled === true
}

export async function demoLogin(role: DemoRole, publicDemo = false): Promise<AuthResult> {
  let result: AuthResult
  try {
    result = await mutate(`${publicDemo ? 'public-demo' : 'demo-login'}/${role}`, undefined, 'POST', publicDemo ? role : null)
  } catch (cause) {
    if (!publicDemo && cause instanceof AuthRequestError && cause.status === 404) {
      throw new Error('Quick demo access is disabled. Start the local backend in development mode with ENABLE_DEMO_ACCOUNTS=true.')
    }
    throw cause
  }
  setDemoRole(publicDemo ? role : null)
  if (publicDemo) {
    const verified = await currentUser()
    if (!verified || verified.id !== result.user.id || verified.role !== result.user.role) {
      throw new Error('The demo session could not be verified. Try the demo sign-in again.')
    }
  }
  return result
}
export function requestPasswordReset(email: string): Promise<{ message: string }> {
  return mutate('password-reset/request', { email }, 'POST', null)
}
export async function resetPassword(token: string, newPassword: string): Promise<{ message: string }> {
  const result = await mutate('password-reset/confirm', { token, new_password: newPassword }, 'POST', null)
  clearCachedCsrfToken()
  clearUserCache()
  return result
}
export async function logout(): Promise<void> { 
  await mutate('logout')
  clearCachedCsrfToken()
  clearUserCache()
}
export async function currentUser(): Promise<AuthUser | null> {
  // Check cache first
  const now = Date.now()
  if (cachedUser !== undefined && now - userCacheFetchedAt < USER_CACHE_TTL) {
    return cachedUser
  }
  
  const generation = userCacheGeneration
  const response = await request(`${API_BASE}/api/v1/auth/me`, { credentials: 'include', headers: demoSessionHeaders() })
  if (response.status === 401) {
    if (generation === userCacheGeneration) {
      cachedUser = null
      userCacheFetchedAt = now
    }
    return null
  }
  const user = (await decode(response)).user as AuthUser
  if (generation === userCacheGeneration) {
    cachedUser = user
    userCacheFetchedAt = now
  }
  return user
}
