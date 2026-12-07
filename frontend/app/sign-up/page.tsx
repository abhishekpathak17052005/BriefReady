import { FormEvent, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AuthShell } from '@/components/auth/auth-shell'
import { useAuth } from '@/components/auth/auth-provider'
import { Link } from '@/components/navigation/link'
import { dashboardLandingPath } from '@/lib/auth-navigation'

export default function SignUpPage() {
  const auth = useAuth(); const navigate = useNavigate()
  const [fullName, setFullName] = useState(''); const [email, setEmail] = useState('')
  const [accountType, setAccountType] = useState<'CLIENT' | 'FREELANCER'>('CLIENT')
  const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState('')
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy) return
    if (password !== confirm) { setError('Passwords do not match.'); return }
    setBusy(true); setError('')
    try {
      const user = await auth.signUp({ full_name: fullName, email, password, account_type: accountType })
      navigate(dashboardLandingPath(user.role), { replace: true })
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create your account. Please try again.') }
    finally { setBusy(false) }
  }
  return <AuthShell mode="sign-up" title="Create your account" subtitle="Set up your BriefReady account and start turning ideas into clear briefs.">
    <form onSubmit={submit} className="flex flex-col gap-4">
      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <label className="flex flex-col gap-1.5 text-xs font-semibold">Full name<input autoComplete="name" required minLength={2} value={fullName} onChange={(e) => setFullName(e.target.value)} className="h-11 rounded-xl border px-3 text-sm" /></label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold">Work email<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 rounded-xl border px-3 text-sm" /></label>
      <fieldset><legend className="mb-2 text-xs font-semibold">Account type</legend><div className="grid grid-cols-2 gap-2">
        {(['CLIENT', 'FREELANCER'] as const).map((type) => <button key={type} type="button" aria-pressed={accountType === type} onClick={() => setAccountType(type)} className={`rounded-xl border p-3 text-sm font-semibold ${accountType === type ? 'border-primary bg-secondary text-primary' : 'border-border'}`}>{type === 'CLIENT' ? 'Client' : 'Freelancer'}</button>)}
      </div></fieldset>
      <label className="flex flex-col gap-1.5 text-xs font-semibold">Password<input type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 rounded-xl border px-3 text-sm" /><span className="font-normal text-muted-foreground">At least 8 characters.</span></label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold">Confirm password<input type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} className="h-11 rounded-xl border px-3 text-sm" /></label>
      <button disabled={busy} className="h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-60">{busy ? 'Creating account…' : 'Create account'}</button>
    </form>
    <p className="mt-5 text-center text-sm text-muted-foreground">Already have an account? <Link href="/sign-in" className="font-semibold text-primary hover:underline">Sign in</Link></p>
  </AuthShell>
}
