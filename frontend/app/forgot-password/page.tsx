import { FormEvent, useState } from 'react'
import { AuthShell } from '@/components/auth/auth-shell'
import { Link } from '@/components/navigation/link'
import { StatefulButton } from '@/components/ui/button-stateful'
import { requestPasswordReset } from '@/lib/auth-api'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const response = await requestPasswordReset(email)
      setMessage(response.message)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not request a password reset. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell mode="sign-in" title="Reset your password" subtitle="Enter the email address for your BriefReady account and we’ll send a secure reset link if it exists.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        {message && <p role="status" className="rounded-xl border border-brand/25 bg-secondary/60 p-3 text-sm text-foreground">{message}</p>}
        <label className="flex flex-col gap-1.5 text-xs font-semibold">
          Email address
          <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} className="h-11 rounded-xl border px-3 text-sm" />
        </label>
        <StatefulButton
          type="submit"
          state={busy ? 'loading' : message ? 'success' : error ? 'error' : 'idle'}
          loadingText="Sending link"
          successText="Link sent"
          errorText="Send reset link"
          disabled={busy}
          className="w-full"
        >
          Send reset link
        </StatefulButton>
      </form>
      <p className="mt-5 text-center text-sm text-muted-foreground">
        Remember your password? <Link href="/sign-in" className="font-semibold text-primary hover:underline">Back to sign in</Link>
      </p>
    </AuthShell>
  )
}
