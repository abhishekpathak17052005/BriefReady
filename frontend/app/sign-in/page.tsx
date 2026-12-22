import { FormEvent, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AuthShell } from '@/components/auth/auth-shell'
import { useAuth } from '@/components/auth/auth-provider'
import { Link } from '@/components/navigation/link'
import { Button } from '@/components/ui/button'
import { StatefulButton } from '@/components/ui/button-stateful'
import * as authApi from '@/lib/auth-api'
import { authenticatedDashboardPath } from '@/lib/auth-navigation'
import { Briefcase, KeyRound, ShieldCheck, User } from 'lucide-react'

export default function SignInPage() {
  const auth = useAuth(); const navigate = useNavigate(); const location = useLocation()
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('')
  const [error, setError] = useState(''); const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null)
  const [mfaMaskedEmail, setMfaMaskedEmail] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [publicDemoEnabled, setPublicDemoEnabled] = useState(false)
  const [demoPending, setDemoPending] = useState(false)
  const [demoError, setDemoError] = useState('')
  const startedPublicDemo = useRef(false)
  const localDemo = authApi.canShowDemoLogin()
  const publicDemoDestination = !localDemo && !publicDemoEnabled
  const publicClientLink = publicDemoDestination ? authApi.publicDemoLink('client') : null
  const publicFreelancerLink = publicDemoDestination ? authApi.publicDemoLink('freelancer') : null
  const requestedDemo = new URLSearchParams(location.search).get('demo')
  const demoRole = requestedDemo === 'client' || requestedDemo === 'freelancer' ? requestedDemo : null

  useEffect(() => {
    let active = true
    void authApi.isPublicDemoEnabled()
      .then((enabled) => { if (active) setPublicDemoEnabled(enabled) })
      .catch(() => {})
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!publicDemoEnabled || auth.status === 'loading' || busy || startedPublicDemo.current) return
    if (!demoRole) return
    startedPublicDemo.current = true
    void handleDemoSignIn(demoRole)
  }, [publicDemoEnabled, auth.status, busy, demoRole])

  function navigateToWorkspace(role: authApi.AuthRole) {
    const requestedPath = (location.state as { from?: string } | null)?.from
    navigate(authenticatedDashboardPath(role, requestedPath), { replace: true })
  }

  async function handleSignIn(loginEmail: string, loginPassword: string) {
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await auth.signIn(loginEmail, loginPassword)
      if (result.mfa_required && result.challenge_token) {
        setMfaChallengeToken(result.challenge_token)
        setMfaMaskedEmail(result.masked_email || loginEmail)
        setOtpCode('')
        setNotice(`Enter the 6-digit verification code sent to ${result.masked_email || loginEmail}.`)
        return
      }
      if (result.user) navigateToWorkspace(result.user.role)
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not sign in. Please try again.') }
    finally { setBusy(false) }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    await handleSignIn(email, password)
  }

  async function submitMfa(event: FormEvent) {
    event.preventDefault()
    if (busy || !mfaChallengeToken) return
    setBusy(true); setError(''); setNotice('')
    try {
      const user = await auth.completeMfaSignIn(mfaChallengeToken, otpCode)
      navigateToWorkspace(user.role)
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Invalid verification code.') }
    finally { setBusy(false) }
  }

  async function resendOtp() {
    if (busy || !mfaChallengeToken) return
    setBusy(true); setError(''); setNotice('')
    try {
      const res = await authApi.resendMfaLogin({ challenge_token: mfaChallengeToken })
      setNotice(res.message)
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not resend verification code.') }
    finally { setBusy(false) }
  }

  async function handleDemoSignIn(role: authApi.DemoRole, destination?: string | null) {
    if (busy || demoPending) return
    setDemoPending(true)
    setDemoError('')
    try {
      if (destination) {
        if (!await authApi.isPublicDemoEnabled(new URL(destination).origin)) {
          setDemoError('The demo workspace is currently unavailable. Please try again later.')
          return
        }
        window.location.assign(destination)
        return
      }
      const user = await auth.signInDemo(role, publicDemoEnabled)
      navigateToWorkspace(user.role)
    }
    catch (cause) {
      setDemoError(!destination && cause instanceof Error
        ? cause.message
        : 'The demo workspace is currently unavailable. Please try again later.')
    }
    finally { setDemoPending(false) }
  }

  if (mfaChallengeToken) {
    return (
      <AuthShell mode="sign-in" title="Two-factor verification" subtitle={`Verify your sign-in with the 6-digit email code sent to ${mfaMaskedEmail}.`}>
        <form onSubmit={submitMfa} className="flex flex-col gap-4">
          {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
          <label className="flex flex-col gap-1.5 text-xs font-semibold">
            6-digit verification code
            <input
              type="text"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              autoComplete="one-time-code"
              required
              placeholder="123456"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="h-11 rounded-xl border px-3 font-mono text-base tracking-[0.25em]"
            />
          </label>
          <StatefulButton
            type="submit"
            state={busy ? 'loading' : error ? 'error' : 'idle'}
            loadingText="Verifying"
            errorText="Verify & sign in"
            disabled={busy || otpCode.length !== 6}
            className="w-full"
          >
            <ShieldCheck className="size-4" aria-hidden="true" />
            Verify &amp; sign in
          </StatefulButton>
          <div className="flex items-center justify-between gap-2 text-xs">
            <Button type="button" variant="ghost" size="sm" onClick={() => void resendOtp()} disabled={busy} className="text-primary">
              <KeyRound className="size-3.5" aria-hidden="true" /> Resend code
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setMfaChallengeToken(null)
                setOtpCode('')
                setError('')
                setNotice('')
              }}
              className="text-muted-foreground"
            >
              Use another account
            </Button>
          </div>
        </form>
      </AuthShell>
    )
  }

  return <AuthShell mode="sign-in" title="Welcome back" subtitle="Sign in to your BriefReady workspace to manage project briefs and clarifications.">
    {(localDemo || publicDemoEnabled || (publicClientLink && publicFreelancerLink)) && <div className="mb-4 rounded-xl border border-brand/20 bg-secondary/50 p-3">
      <p className="mb-2 text-xs font-semibold text-primary">Quick demo access</p>
      <div className="grid gap-2 min-[380px]:grid-cols-2">
        {([
          { role: 'client', label: 'Demo client', icon: User, href: publicClientLink },
          { role: 'freelancer', label: 'Demo freelancer', icon: Briefcase, href: publicFreelancerLink },
        ] as const).map(({ role, label, icon: Icon, href }) => (
          <Button
            key={role}
            type="button"
            variant="outline"
            onClick={() => void handleDemoSignIn(role, href)}
            disabled={busy || demoPending || (publicDemoEnabled && auth.status === 'loading')}
            className="w-full"
          >
            <Icon className="size-3.5 shrink-0" aria-hidden="true" /> {label}
          </Button>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{localDemo ? 'Uses the demo accounts on your local backend.' : 'Try either role with a sample project. No account setup needed.'}</p>
      {demoPending && <p role="status" className="mt-2 text-sm text-primary">Opening your demo workspace…</p>}
      {demoError && <p role="alert" className="mt-2 text-sm text-destructive">{demoError}</p>}
    </div>}
    <form onSubmit={submit} className="flex flex-col gap-4">
      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

      <label className="flex flex-col gap-1.5 text-xs font-semibold">Email address<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 rounded-xl border px-3 text-sm" /></label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold">Password<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 rounded-xl border px-3 text-sm" /></label>
      <div className="-mt-2 flex justify-end">
        <Link href="/forgot-password" className="text-xs font-semibold text-primary hover:underline">Forgot password?</Link>
      </div>
      <StatefulButton
        type="submit"
        state={busy ? 'loading' : error ? 'error' : 'idle'}
        loadingText="Signing in"
        errorText="Sign in to workspace"
        disabled={busy}
        className="w-full"
      >
        Sign in to workspace
      </StatefulButton>
    </form>
    <p className="mt-5 text-center text-sm text-muted-foreground">New to BriefReady? <Link href="/sign-up" className="font-semibold text-primary hover:underline">Create an account</Link></p>
  </AuthShell>
}
