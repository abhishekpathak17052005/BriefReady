'use client'

import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowRight, Briefcase, Eye, EyeOff, Loader2, Lock, Mail, User, UserCheck } from 'lucide-react'
import { AuthShell } from '@/components/auth/auth-shell'
import { EASE_OUT } from '@/components/motion/primitives'
import { Link } from '@/components/navigation/link'
import { actions } from '@/lib/store'
import type { Role } from '@/lib/types'
import { cn } from '@/lib/utils'

const ROLE_OPTIONS: { role: Role; label: string; description: string; icon: typeof UserCheck }[] = [
  {
    role: 'client',
    label: 'Client',
    description: 'Describe projects, answer questions, approve scope',
    icon: UserCheck,
  },
  {
    role: 'freelancer',
    label: 'Freelancer',
    description: 'Audit requests, inspect quotes, scope deliverables',
    icon: Briefcase,
  },
]

export default function SignUpPage() {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('client')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setError(null)

    if (name.trim().length < 2) {
      setError('Please enter your full name (at least 2 characters).')
      return
    }
    const trimmedEmail = email.trim()
    if (!trimmedEmail || !trimmedEmail.includes('@') || !trimmedEmail.includes('.')) {
      setError('Please enter a valid email address.')
      return
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters long.')
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setBusy(true)
    window.setTimeout(() => {
      const result = actions.signUp({ name, email: trimmedEmail, password, role })
      if (!result.ok) {
        setBusy(false)
        setError(result.error)
        return
      }
      navigate('/dashboard')
    }, 450)
  }

  return (
    <AuthShell
      mode="sign-up"
      title="Create your account"
      subtitle="Set up your BriefReady workspace in seconds and start turning ideas into clear briefs."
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
          <label htmlFor="signup-name" className="text-xs font-semibold text-foreground/90">
            Full name
          </label>
          <div className="relative">
            <User className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              id="signup-name"
              type="text"
              autoComplete="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Abhishek Pathak"
              className="h-11 w-full rounded-xl border border-border bg-white/80 pr-3.5 pl-10 text-sm outline-none transition-shadow focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/30"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="signup-email" className="text-xs font-semibold text-foreground/90">
            Work email
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              id="signup-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@studio.com"
              className="h-11 w-full rounded-xl border border-border bg-white/80 pr-3.5 pl-10 text-sm outline-none transition-shadow focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/30"
            />
          </div>
        </div>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-xs font-semibold text-foreground/90">How will you use BriefReady?</legend>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {ROLE_OPTIONS.map((option) => {
              const Icon = option.icon
              const selected = role === option.role
              return (
                <button
                  key={option.role}
                  type="button"
                  onClick={() => setRole(option.role)}
                  aria-pressed={selected}
                  className={cn(
                    'flex items-start gap-2.5 rounded-xl border p-3 text-left transition-all',
                    selected
                      ? 'border-brand bg-secondary/70 ring-1 ring-brand/40'
                      : 'border-border bg-white/65 hover:bg-white/90',
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg',
                      selected ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-foreground">{option.label}</span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                      {option.description}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </fieldset>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="signup-password" className="text-xs font-semibold text-foreground/90">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                id="signup-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min. 6 chars"
                className="h-11 w-full rounded-xl border border-border bg-white/80 pr-10 pl-10 text-sm outline-none transition-shadow focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/30"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="signup-confirm-password" className="text-xs font-semibold text-foreground/90">
              Confirm password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                id="signup-confirm-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat password"
                className="h-11 w-full rounded-xl border border-border bg-white/80 pr-3.5 pl-10 text-sm outline-none transition-shadow focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/30"
              />
            </div>
          </div>
        </div>

        <motion.button
          type="submit"
          disabled={busy}
          whileHover={{ scale: busy ? 1 : 1.01 }}
          whileTap={{ scale: busy ? 1 : 0.99 }}
          className="mt-1 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm shadow-primary/20 transition-opacity hover:opacity-95 disabled:opacity-70"
        >
          {busy ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Creating workspace…
            </>
          ) : (
            <>
              Create account <ArrowRight className="size-4" aria-hidden="true" />
            </>
          )}
        </motion.button>
      </form>

      <p className="mt-6 border-t border-border/70 pt-5 text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link href="/sign-in" className="font-semibold text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </AuthShell>
  )
}
