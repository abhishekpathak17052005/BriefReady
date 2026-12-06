'use client'

import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2, Lock, Mail, Sparkles } from 'lucide-react'
import { AuthShell } from '@/components/auth/auth-shell'
import { EASE_OUT } from '@/components/motion/primitives'
import { Link } from '@/components/navigation/link'
import { DEMO_ACCOUNT, actions } from '@/lib/store'

export default function SignInPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setError(null)

    const trimmedEmail = email.trim()
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.')
      return
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }

    setBusy(true)
    window.setTimeout(() => {
      const result = actions.signIn(trimmedEmail, password)
      if (!result.ok) {
        setBusy(false)
        setError(result.error)
        return
      }
      navigate('/dashboard')
    }, 450)
  }

  function handleDemoSignIn() {
    if (busy) return
    setError(null)
    setEmail(DEMO_ACCOUNT.email)
    setPassword(DEMO_ACCOUNT.password)
    setBusy(true)
    window.setTimeout(() => {
      actions.signIn(DEMO_ACCOUNT.email, DEMO_ACCOUNT.password)
      navigate('/dashboard')
    }, 350)
  }

  return (
    <AuthShell
      mode="sign-in"
      title="Welcome back"
      subtitle="Sign in to your BriefReady workspace to manage project briefs and clarifications."
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <AnimatePresence>
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="signin-email" className="text-xs font-semibold text-foreground/90">
            Email address
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              id="signin-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              className="h-11 w-full rounded-xl border border-border bg-white/80 pr-3.5 pl-10 text-sm outline-none transition-shadow focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/30"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="signin-password" className="text-xs font-semibold text-foreground/90">
              Password
            </label>
            <span className="text-xs text-muted-foreground">Min. 6 characters</span>
          </div>
          <div className="relative">
            <Lock className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              id="signin-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="h-11 w-full rounded-xl border border-border bg-white/80 pr-10 pl-10 text-sm outline-none transition-shadow focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/30"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground select-none">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="size-4 rounded border-border accent-primary"
          />
          Keep me signed in on this device
        </label>

        <motion.button
          type="submit"
          disabled={busy}
          whileHover={{ scale: busy ? 1 : 1.01 }}
          whileTap={{ scale: busy ? 1 : 0.99 }}
          className="mt-1 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm shadow-primary/20 transition-opacity hover:opacity-95 disabled:opacity-70"
        >
          {busy ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Signing in…
            </>
          ) : (
            <>
              Sign in to workspace <ArrowRight className="size-4" aria-hidden="true" />
            </>
          )}
        </motion.button>
      </form>

      <div className="mt-6 border-t border-border/70 pt-5">
        <div className="rounded-2xl border border-brand/25 bg-secondary/55 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                <Sparkles className="size-3.5" aria-hidden="true" /> Quick demo access
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                <span className="font-mono text-foreground">{DEMO_ACCOUNT.email}</span> ·{' '}
                <span className="font-mono text-foreground">{DEMO_ACCOUNT.password}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={handleDemoSignIn}
              disabled={busy}
              className="inline-flex shrink-0 items-center justify-center rounded-xl border border-brand/30 bg-white px-3.5 py-2 text-xs font-semibold text-primary shadow-2xs transition-colors hover:bg-secondary disabled:opacity-60"
            >
              Use demo account
            </button>
          </div>
        </div>

        <p className="mt-5 text-center text-sm text-muted-foreground">
          New to BriefReady?{' '}
          <Link href="/sign-up" className="font-semibold text-primary hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </AuthShell>
  )
}
