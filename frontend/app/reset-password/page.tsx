import { FormEvent, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AuthShell } from '@/components/auth/auth-shell'
import { Link } from '@/components/navigation/link'
import { buttonVariants } from '@/components/ui/button'
import { StatefulButton } from '@/components/ui/button-stateful'
import { resetPassword } from '@/lib/auth-api'
import { cn } from '@/lib/utils'

export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token') ?? ''
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setError('')
    setMessage('')
    if (password !== confirmation) {
      setError('The passwords do not match.')
      return
    }
    setBusy(true)
    try {
      const response = await resetPassword(token, password)
      setMessage(response.message)
      setPassword('')
      setConfirmation('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'This reset link is invalid or expired. Request a new one.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell mode="sign-in" title="Choose a new password" subtitle="Set a new password for your BriefReady account.">
      {!token ? (
        <div className="space-y-4">
          <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">This reset link is missing or invalid. Request a new link to continue.</p>
          <Link href="/forgot-password" className={cn(buttonVariants({ variant: 'default' }), 'w-full')}>Request a reset link</Link>
        </div>
      ) : message ? (
        <div className="space-y-4">
          <p role="status" className="rounded-xl border border-brand/25 bg-secondary/60 p-3 text-sm text-foreground">{message}</p>
          <Link href="/sign-in" className={cn(buttonVariants({ variant: 'default' }), 'w-full')}>Back to sign in</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          <label className="flex flex-col gap-1.5 text-xs font-semibold">
            New password
            <input type="password" autoComplete="new-password" minLength={8} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} className="h-11 rounded-xl border px-3 text-sm" />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-semibold">
            Confirm new password
            <input type="password" autoComplete="new-password" minLength={8} maxLength={128} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="h-11 rounded-xl border px-3 text-sm" />
          </label>
          <StatefulButton
            type="submit"
            state={busy ? 'loading' : error ? 'error' : 'idle'}
            loadingText="Updating password"
            errorText="Update password"
            disabled={busy}
            className="w-full"
          >
            Update password
          </StatefulButton>
        </form>
      )}
      <p className="mt-5 text-center text-sm text-muted-foreground">
        <Link href="/sign-in" className="font-semibold text-primary hover:underline">Back to sign in</Link>
      </p>
    </AuthShell>
  )
}
