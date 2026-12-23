import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import * as api from '@/lib/auth-api'
import type { AuthLoginResult, AuthRole, AuthUser } from '@/lib/auth-api'
import { actions, migratePersistedWorkspace } from '@/lib/store'

type AuthState = { status: 'loading' | 'authenticated' | 'unauthenticated' | 'error'; user: AuthUser | null; error: string | null;
  signIn: (email: string, password: string) => Promise<AuthLoginResult>;
  completeMfaSignIn: (challengeToken: string, code: string) => Promise<AuthUser>;
  signInDemo: (role: api.DemoRole, publicDemo?: boolean) => Promise<AuthUser>;
  signUp: (input: { full_name: string; email: string; password: string; account_type: 'CLIENT' | 'FREELANCER' }) => Promise<AuthUser>;
  signOut: () => Promise<void>; refreshSession: () => Promise<void>; syncUser: (nextUser: AuthUser | null) => void }
const AuthContext = createContext<AuthState | null>(null)
function syncDocumentRole(user: AuthUser | null) {
  if (typeof document === 'undefined') return
  if (user?.role === 'FREELANCER') {
    document.documentElement.dataset.role = 'freelancer'
  } else {
    delete document.documentElement.dataset.role
  }
}
function applyUser(user: AuthUser | null) {
  syncDocumentRole(user)
  if (user) actions.saveProfile({ name: user.full_name, email: user.email, role: user.role as AuthRole })
}
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [status, setStatus] = useState<AuthState['status']>('loading')
  const [error, setError] = useState<string | null>(null)
  const mounted = useRef(false)
  const sessionCheck = useRef(0)
  const checkSession = useCallback(async (showLoading: boolean) => {
    const check = ++sessionCheck.current
    if (showLoading) {
      setStatus('loading')
      setError(null)
    }
    try {
      migratePersistedWorkspace()
      const current = await api.currentUser()
      if (!mounted.current || check !== sessionCheck.current) return
      setUser(current)
      applyUser(current)
      setError(null)
      setStatus(current ? 'authenticated' : 'unauthenticated')
    } catch (cause) {
      if (!mounted.current || check !== sessionCheck.current || !showLoading) return
      setError(cause instanceof Error ? cause.message : 'Unable to check your session.')
      setStatus('error')
    }
  }, [])
  const refreshSession = useCallback(() => checkSession(true), [checkSession])
  useEffect(() => {
    mounted.current = true
    void refreshSession()
    const recheck = () => { void checkSession(false) }
    window.addEventListener(api.SESSION_RECHECK_EVENT, recheck)
    return () => {
      mounted.current = false
      window.removeEventListener(api.SESSION_RECHECK_EVENT, recheck)
    }
  }, [checkSession, refreshSession])
  const value = useMemo<AuthState>(() => ({ status, user, error,
    async signIn(email, password) {
      const result = await api.login({ email, password })
      if (result.mfa_required || !result.user) {
        return result
      }
      sessionCheck.current += 1
      setUser(result.user); applyUser(result.user); setError(null); setStatus('authenticated')
      return result
    },
    async completeMfaSignIn(challengeToken, code) {
      const result = await api.verifyMfaLogin({ challenge_token: challengeToken, code })
      sessionCheck.current += 1
      setUser(result.user); applyUser(result.user); setError(null); setStatus('authenticated')
      return result.user
    },
    syncUser(nextUser) {
      sessionCheck.current += 1
      setUser(nextUser)
      applyUser(nextUser)
      setStatus(nextUser ? 'authenticated' : 'unauthenticated')
    },
    async signInDemo(role, publicDemo) {
      const result = await api.demoLogin(role, publicDemo)
      sessionCheck.current += 1
      setUser(result.user); applyUser(result.user); setError(null); setStatus('authenticated')
      return result.user
    },
    async signUp(input) {
      const result = await api.register(input)
      sessionCheck.current += 1
      setUser(result.user); applyUser(result.user); setError(null); setStatus('authenticated')
      return result.user
    },
    async signOut() {
      try { await api.logout(); sessionCheck.current += 1; setUser(null); syncDocumentRole(null); setError(null); setStatus('unauthenticated') }
      catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to end your session.'); setStatus('error') }
    },
    refreshSession,
  }), [status, user, error, refreshSession])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
export function useAuth() { const value = useContext(AuthContext); if (!value) throw new Error('useAuth must be used within AuthProvider'); return value }
