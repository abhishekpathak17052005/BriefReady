import { FormEvent, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AuthShell } from '@/components/auth/auth-shell'
import { useAuth } from '@/components/auth/auth-provider'
import { Link } from '@/components/navigation/link'
import { authenticatedDashboardPath } from '@/lib/auth-navigation'
import { Briefcase, User } from 'lucide-react'

const DEMO_ACCOUNTS = {
  client: { email: 'client@demo.briefready.ai', password: 'demo1234', label: 'Client', icon: User },
  freelancer: { email: 'freelancer@demo.briefready.ai', password: 'demo1234', label: 'Freelancer', icon: Briefcase },
}

export default function SignInPage() {
  const auth = useAuth(); const navigate = useNavigate(); const location = useLocation()
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('')
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false)
  
  async function handleSignIn(loginEmail: string, loginPassword: string) {
    if (busy) return
    setBusy(true); setError('')
    try {
      const user = await auth.signIn(loginEmail, loginPassword)
      const requestedPath = (location.state as { from?: string } | null)?.from
      navigate(authenticatedDashboardPath(user.role, requestedPath), { replace: true })
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not sign in. Please try again.') }
    finally { setBusy(false) }
  }
  
  async function submit(event: FormEvent) {
    event.preventDefault()
    await handleSignIn(email, password)
  }
  
  async function handleDemoLogin(accountType: 'client' | 'freelancer') {
    const account = DEMO_ACCOUNTS[accountType]
    await handleSignIn(account.email, account.password)
  }
  
  return <AuthShell mode="sign-in" title="Welcome back" subtitle="Sign in to your BriefReady workspace to manage project briefs and clarifications.">
    <form onSubmit={submit} className="flex flex-col gap-4">
      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      
      <div className="rounded-xl border border-brand/20 bg-secondary/50 p-3">
        <p className="mb-2 text-xs font-semibold text-primary">Quick Demo Access</p>
        <div className="grid grid-cols-2 gap-2">
          {(Object.entries(DEMO_ACCOUNTS) as [keyof typeof DEMO_ACCOUNTS, typeof DEMO_ACCOUNTS.client][]).map(([key, account]) => {
            const Icon = account.icon
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleDemoLogin(key)}
                disabled={busy}
                className="flex items-center justify-center gap-2 rounded-lg border border-border bg-white px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-primary hover:text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {account.label}
              </button>
            )
          })}
        </div>
        <p className="mt-2 text-[10px] text-muted-foreground">
          Demo accounts with pre-populated data
        </p>
      </div>
      
      <div className="relative">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center text-xs">
          <span className="bg-white px-2 text-muted-foreground">Or sign in with your account</span>
        </div>
      </div>
      
      <label className="flex flex-col gap-1.5 text-xs font-semibold">Email address<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 rounded-xl border px-3 text-sm" /></label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold">Password<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 rounded-xl border px-3 text-sm" /></label>
      <div className="-mt-2 flex justify-end">
        <Link href="/forgot-password" className="text-xs font-semibold text-primary hover:underline">Forgot password?</Link>
      </div>
      <button disabled={busy} className="h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-60">{busy ? 'Signing in…' : 'Sign in to workspace'}</button>
    </form>
    <p className="mt-5 text-center text-sm text-muted-foreground">New to BriefReady? <Link href="/sign-up" className="font-semibold text-primary hover:underline">Create an account</Link></p>
  </AuthShell>
}
