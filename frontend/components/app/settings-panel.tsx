import { motion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { Check, FlaskConical, KeyRound, Laptop, LogOut, Monitor, Moon, Save, ShieldCheck, Sun, Trash2, User } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EASE_OUT } from '@/components/motion/primitives'
import { useAuth } from '@/components/auth/auth-provider'
import * as authApi from '@/lib/auth-api'
import { actions, useAppState } from '@/lib/store'
import { applyTheme, getStoredTheme, type ThemeMode } from '@/lib/theme'

export function SettingsPanel() {
  const { profile, briefs } = useAppState()
  const auth = useAuth()
  const [name, setName] = useState(profile.name)
  const [saved, setSaved] = useState(false)
  const [theme, setTheme] = useState<ThemeMode>(() => getStoredTheme())

  function handleThemeChange(next: ThemeMode) {
    setTheme(next)
    applyTheme(next)
  }

  // Email OTP MFA state
  const mfaEnabled = Boolean(auth.user?.mfa_enabled)
  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null)
  const [mfaMaskedEmail, setMfaMaskedEmail] = useState('')
  const [mfaOtp, setMfaOtp] = useState('')
  const [disablePassword, setDisablePassword] = useState('')
  const [mfaBusy, setMfaBusy] = useState(false)
  const [mfaError, setMfaError] = useState('')
  const [mfaNotice, setMfaNotice] = useState('')

  // Active server-side sessions state
  const [sessions, setSessions] = useState<authApi.AuthSessionItem[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(true)
  const [sessionsError, setSessionsError] = useState('')
  const [sessionNotice, setSessionNotice] = useState('')
  const [sessionBusy, setSessionBusy] = useState(false)

  async function loadSessions() {
    setSessionsLoading(true)
    setSessionsError('')
    try {
      const res = await authApi.listActiveSessions()
      setSessions(res.items)
    } catch (cause) {
      setSessionsError(cause instanceof Error ? cause.message : 'Unable to load active sessions.')
    } finally {
      setSessionsLoading(false)
    }
  }

  useEffect(() => {
    if (auth.status === 'authenticated') {
      void loadSessions()
    } else {
      setSessionsLoading(false)
    }
  }, [auth.status])

  function save(e: React.FormEvent) {
    e.preventDefault(); actions.saveProfile({ ...profile, name: name.trim() || profile.name })
    setSaved(true); setTimeout(() => setSaved(false), 1600)
  }

  async function startMfaEnable() {
    setMfaBusy(true); setMfaError(''); setMfaNotice('')
    try {
      const challenge = await authApi.requestMfaSetup()
      setMfaChallengeToken(challenge.challenge_token)
      setMfaMaskedEmail(challenge.masked_email)
      setMfaOtp('')
      setMfaNotice(challenge.message)
    } catch (cause) {
      setMfaError(cause instanceof Error ? cause.message : 'Could not send MFA verification email.')
    } finally {
      setMfaBusy(false)
    }
  }

  async function confirmMfaEnable(e: React.FormEvent) {
    e.preventDefault()
    if (!mfaChallengeToken) return
    setMfaBusy(true); setMfaError(''); setMfaNotice('')
    try {
      const res = await authApi.confirmMfaSetup({ challenge_token: mfaChallengeToken, code: mfaOtp })
      auth.syncUser(res.user)
      setMfaChallengeToken(null)
      setMfaOtp('')
      setMfaNotice('Email OTP two-factor authentication is now enabled.')
      void loadSessions()
    } catch (cause) {
      setMfaError(cause instanceof Error ? cause.message : 'Invalid verification code.')
    } finally {
      setMfaBusy(false)
    }
  }

  async function handleDisableMfa(e: React.FormEvent) {
    e.preventDefault()
    setMfaBusy(true); setMfaError(''); setMfaNotice('')
    try {
      const res = await authApi.disableMfa({ password: disablePassword })
      auth.syncUser(res.user)
      setDisablePassword('')
      setMfaNotice('Email OTP two-factor authentication has been turned off.')
    } catch (cause) {
      setMfaError(cause instanceof Error ? cause.message : 'Could not disable MFA.')
    } finally {
      setMfaBusy(false)
    }
  }

  async function handleRevokeSession(sessionId: string, isCurrent: boolean) {
    setSessionBusy(true); setSessionsError(''); setSessionNotice('')
    try {
      await authApi.revokeSession(sessionId)
      if (isCurrent) {
        await auth.refreshSession()
        return
      }
      setSessionNotice('Session revoked.')
      await loadSessions()
    } catch (cause) {
      setSessionsError(cause instanceof Error ? cause.message : 'Could not revoke session.')
    } finally {
      setSessionBusy(false)
    }
  }

  async function handleRevokeOthers() {
    setSessionBusy(true); setSessionsError(''); setSessionNotice('')
    try {
      const res = await authApi.revokeOtherSessions()
      setSessionNotice(res.message)
      await loadSessions()
    } catch (cause) {
      setSessionsError(cause instanceof Error ? cause.message : 'Could not revoke other sessions.')
    } finally {
      setSessionBusy(false)
    }
  }

  async function handleRevokeAll() {
    setSessionBusy(true); setSessionsError(''); setSessionNotice('')
    try {
      await authApi.revokeAllSessions()
      auth.syncUser(null)
    } catch (cause) {
      setSessionsError(cause instanceof Error ? cause.message : 'Could not revoke all sessions.')
    } finally {
      setSessionBusy(false)
    }
  }

  return <div className="grid w-full gap-4 lg:grid-cols-3">
    <section className="rounded-2xl border border-border bg-card p-5 lg:col-span-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-foreground">Appearance</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Choose Light, Dark, or follow your device setting. Applied before first paint.
          </p>
        </div>
        <div role="radiogroup" aria-label="Color theme" className="flex flex-wrap gap-2">
          {([
            { mode: 'light', label: 'Light', icon: Sun },
            { mode: 'dark', label: 'Dark', icon: Moon },
            { mode: 'system', label: 'System', icon: Monitor },
          ] as const).map(({ mode, label, icon: Icon }) => (
            <Button
              key={mode}
              type="button"
              variant={theme === mode ? 'default' : 'outline'}
              size="sm"
              role="radio"
              aria-checked={theme === mode}
              onClick={() => handleThemeChange(mode)}
            >
              <Icon className="size-4" aria-hidden="true" />
              {label}
            </Button>
          ))}
        </div>
      </div>
    </section>

    <motion.form onSubmit={save} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE_OUT }} className="rounded-2xl border border-border bg-card p-5 lg:col-span-2">
      <h2 className="flex items-center gap-2 border-b pb-3.5 text-base font-semibold"><User className="size-4 text-primary" aria-hidden="true" /> Profile</h2>
      <div className="mt-4 flex flex-col gap-1.5"><label htmlFor="display-name" className="text-xs font-medium">Display Name</label><input id="display-name" value={name} onChange={(e) => setName(e.target.value)} className="h-10 rounded-lg border px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" /></div>
      <p className="mt-3 text-xs text-muted-foreground">Account type: <span className="font-semibold text-foreground">{profile.role === 'CLIENT' ? 'Client' : profile.role === 'ADMIN' ? 'Admin' : 'Freelancer'}</span>. Contact support if this is incorrect.</p>
      <div className="mt-4 flex justify-end border-t pt-3.5"><button type="submit" className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-control)] bg-primary px-4 text-sm font-semibold leading-none whitespace-nowrap text-primary-foreground hover:opacity-90 disabled:pointer-events-none disabled:opacity-50">{saved ? <Check className="size-4 shrink-0" /> : <Save className="size-4 shrink-0" />}{saved ? 'Saved' : 'Save Settings'}</button></div>
    </motion.form>

    <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.08, ease: EASE_OUT }} className="glass-panel rounded-2xl border p-5">
      <h2 className="flex items-center gap-2 text-base font-semibold"><FlaskConical className="size-4 text-primary" aria-hidden="true" /> Workspace data</h2>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Sensitive project documents, agreements, and messages are encrypted with AES-256-GCM at rest. {briefs.length} locally cached brief{briefs.length === 1 ? '' : 's'}.</p>
    </motion.section>

    <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.12, ease: EASE_OUT }} className="glass-panel rounded-2xl border p-5 lg:col-span-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3.5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
          <h2 className="text-base font-semibold">Two-Factor Authentication (Email OTP)</h2>
        </div>
        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${mfaEnabled ? 'border-success bg-success-soft text-success' : 'border-border bg-muted text-foreground'}`}>
          {mfaEnabled ? 'Enabled' : 'Disabled'}
        </span>
      </div>
      {mfaError && <p role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{mfaError}</p>}
      {mfaNotice && <p role="status" className="mt-3 rounded-lg border border-success bg-success-soft px-3 py-2 text-xs text-success">{mfaNotice}</p>}
      {!mfaEnabled ? (
        mfaChallengeToken ? (
          <form onSubmit={confirmMfaEnable} className="mt-4 flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium">
              6-digit code sent to {mfaMaskedEmail}
              <input
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                required
                placeholder="123456"
                value={mfaOtp}
                onChange={(e) => setMfaOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="h-10 w-44 rounded-lg border px-3 font-mono text-sm tracking-[0.2em]"
              />
            </label>
            <button type="submit" disabled={mfaBusy || mfaOtp.length !== 6} className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-control)] bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">
              {mfaBusy ? 'Verifying…' : 'Confirm & Enable MFA'}
            </button>
            <button type="button" onClick={() => setMfaChallengeToken(null)} className="inline-flex h-10 items-center rounded-[var(--radius-control)] border px-3 text-xs font-medium text-muted-foreground hover:text-foreground">
              Cancel
            </button>
          </form>
        ) : (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs leading-relaxed text-muted-foreground">Require a 6-digit one-time verification code sent to your account email whenever you sign in.</p>
            <button type="button" onClick={() => void startMfaEnable()} disabled={mfaBusy || auth.status !== 'authenticated'} className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-control)] bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">
              <KeyRound className="size-4" aria-hidden="true" /> {mfaBusy ? 'Sending code…' : 'Enable Email MFA'}
            </button>
          </div>
        )
      ) : (
        <form onSubmit={handleDisableMfa} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Confirm current password to disable MFA
            <input
              type="password"
              required
              value={disablePassword}
              onChange={(e) => setDisablePassword(e.target.value)}
              className="h-10 w-64 rounded-lg border px-3 text-sm"
            />
          </label>
          <button type="submit" disabled={mfaBusy || !disablePassword} className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-control)] border border-destructive bg-destructive-soft px-4 text-sm font-semibold text-destructive hover:bg-destructive-soft disabled:opacity-50">
            {mfaBusy ? 'Updating…' : 'Disable MFA'}
          </button>
        </form>
      )}
    </motion.section>

    <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.16, ease: EASE_OUT }} className="glass-panel rounded-2xl border p-5 lg:col-span-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3.5">
        <div className="flex items-center gap-2">
          <Laptop className="size-4 text-primary" aria-hidden="true" />
          <h2 className="text-base font-semibold">Active Server Sessions &amp; Revocation</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void handleRevokeOthers()} disabled={sessionBusy || sessions.length <= 1} className="inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold hover:bg-muted disabled:opacity-50">
            Revoke other sessions
          </button>
          <button type="button" onClick={() => void handleRevokeAll()} disabled={sessionBusy || sessions.length === 0} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-destructive bg-destructive-soft px-3 text-xs font-semibold text-destructive hover:bg-destructive-soft disabled:opacity-50">
            <LogOut className="size-3.5" aria-hidden="true" /> Sign out everywhere
          </button>
        </div>
      </div>
      {sessionsError && <p role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{sessionsError}</p>}
      {sessionNotice && <p role="status" className="mt-3 rounded-lg border border-success bg-success-soft px-3 py-2 text-xs text-success">{sessionNotice}</p>}
      {sessionsLoading ? (
        <p className="mt-3 text-xs text-muted-foreground">Loading active sessions…</p>
      ) : sessions.length === 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">No active server sessions found.</p>
      ) : (
        <ul className="mt-3 divide-y rounded-xl border bg-card/70">
          {sessions.map((item) => (
            <li key={item.session_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
              <div>
                <p className="font-semibold text-foreground">
                  {item.device_label}
                  {item.is_current && <span className="ml-2 rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground">Current session</span>}
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  Started {new Date(item.created_at).toLocaleString()} · Expires {new Date(item.expires_at).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                disabled={sessionBusy}
                onClick={() => void handleRevokeSession(item.session_id, item.is_current)}
                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive-soft disabled:opacity-50"
              >
                <Trash2 className="size-3.5" aria-hidden="true" /> Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </motion.section>
  </div>
}
