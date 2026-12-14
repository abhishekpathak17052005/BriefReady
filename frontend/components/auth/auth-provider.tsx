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
function applyUser(user: AuthUser | null) {
  if (user) actions.saveProfile({ name: user.full_name, email: user.email, role: user.role as AuthRole })
}
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [status, setStatus] = useState<AuthState['status']>('loading')
  const [error, setError] = useState<string | null>(null)
  const mounted = useRef(false)
  const refreshSession = useCallback(async () => {
    setStatus('loading')
    setError(null)
    try {
      migratePersistedWorkspace()
      const current = await api.currentUser()
      if (!mounted.current) return
      setUser(current)
      applyUser(current)
      setStatus(current ? 'authenticated' : 'unauthenticated')
    } catch (cause) {
      if (!mounted.current) return
      setError(cause instanceof Error ? cause.message : 'Unable to check your session.')
      setStatus('error')
    }
  }, [])
  useEffect(() => {
    mounted.current = true
    void refreshSession()
    return () => { mounted.current = false }
  }, [refreshSession])
  const value = useMemo<AuthState>(() => ({ status, user, error,
    async signIn(email, password) {
      const result = await api.login({ email, password })
      if (result.mfa_required || !result.user) {
        return result
      }
      setUser(result.user); applyUser(result.user); setError(null); setStatus('authenticated')
      return result
    },
    async completeMfaSignIn(challengeToken, code) {
      const result = await api.verifyMfaLogin({ challenge_token: challengeToken, code })
      setUser(result.user); applyUser(result.user); setError(null); setStatus('authenticated')
      return result.user
    },
    syncUser(nextUser) {
      setUser(nextUser)
      applyUser(nextUser)
      setStatus(nextUser ? 'authenticated' : 'unauthenticated')
    },
    async signInDemo(role, publicDemo) { const result = await api.demoLogin(role, publicDemo); setUser(result.user); applyUser(result.user); setError(null); setStatus('authenticated'); return result.user },
    async signUp(input) { const result = await api.register(input); setUser(result.user); applyUser(result.user); setError(null); setStatus('authenticated'); return result.user },
    async signOut() {
      try { await api.logout(); setUser(null); setError(null); setStatus('unauthenticated') }
      catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to end your session.'); setStatus('error') }
    },
    refreshSession,
  }), [status, user, error, refreshSession])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
export function useAuth() { const value = useContext(AuthContext); if (!value) throw new Error('useAuth must be used within AuthProvider'); return value }
