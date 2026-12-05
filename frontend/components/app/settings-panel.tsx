'use client'

import { motion } from 'framer-motion'
import { useState } from 'react'
import { Briefcase, Check, FlaskConical, RotateCcw, Save, User, UserCheck } from 'lucide-react'
import { EASE_OUT } from '@/components/motion/primitives'
import { actions, useAppState } from '@/lib/store'
import type { Role } from '@/lib/types'
import { cn } from '@/lib/utils'

const ROLES: { role: Role; title: string; body: string; icon: typeof User }[] = [
  { role: 'client', title: 'Client / Project Owner', body: 'Submit project ideas, clarify scope, and approve the final brief.', icon: UserCheck },
  { role: 'freelancer', title: 'Freelancer / Builder', body: 'Audit client requests, inspect source quotes, and copy clarification questions.', icon: Briefcase },
]

export function SettingsPanel() {
  const { profile, briefs } = useAppState()
  const [name, setName] = useState(profile.name)
  const [role, setRole] = useState<Role>(profile.role)
  const [saved, setSaved] = useState(false)

  function save(e: React.FormEvent) {
    e.preventDefault()
    actions.saveProfile({ name: name.trim() || profile.name, role })
    setSaved(true)
    setTimeout(() => setSaved(false), 1600)
  }

  return (
    <div className="grid w-full gap-4 lg:grid-cols-3">
      <motion.form
        onSubmit={save}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: EASE_OUT }}
        className="glass-panel rounded-2xl border p-5 lg:col-span-2"
      >
        <h2 className="flex items-center gap-2 border-b pb-3.5 text-base font-semibold">
          <User className="size-4 text-primary" aria-hidden="true" /> Workspace Profile &amp; Role
        </h2>
        <div className="mt-4 flex flex-col gap-1.5">
          <label htmlFor="display-name" className="text-xs font-medium">Display Name</label>
          <input
            id="display-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-10 rounded-lg border px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <fieldset className="mt-4">
          <legend className="mb-1.5 text-xs font-medium">Active Role</legend>
          <div className="grid gap-2.5 md:grid-cols-2">
            {ROLES.map((r) => (
              <label
                key={r.role}
                className={cn(
                  'flex cursor-pointer gap-2.5 rounded-lg border p-3.5 transition-colors',
                  role === r.role ? 'border-brand bg-secondary/60 ring-1 ring-brand/40' : 'hover:bg-muted/50',
                )}
              >
                <input type="radio" name="role" value={r.role} checked={role === r.role} onChange={() => setRole(r.role)} className="sr-only" />
                <r.icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  <span className="block text-xs font-semibold">{r.title}</span>
                  <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{r.body}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="mt-4 flex justify-end border-t pt-3.5">
          <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90">
            {saved ? <Check className="size-3.5" aria-hidden="true" /> : <Save className="size-3.5" aria-hidden="true" />}
            {saved ? 'Saved' : 'Save Settings'}
          </button>
        </div>
      </motion.form>

      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.08, ease: EASE_OUT }}
        className="glass-panel rounded-2xl border p-5"
      >
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <FlaskConical className="size-4 text-primary" aria-hidden="true" /> Frontend Demo Mode
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          Brief generation and clarification updates run locally with demo data. No backend requests are sent, and your demo briefs stay saved in this browser.
        </p>
        <span className="mt-3 inline-block rounded-full border border-brand/30 bg-secondary px-2.5 py-1 text-xs font-semibold text-primary">
          Active · Frontend only
        </span>
      </motion.section>

      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.14, ease: EASE_OUT }}
        className="glass-panel rounded-2xl border p-6 md:p-8"
      >
        <h2 className="text-xl font-semibold">Sample &amp; Session Data</h2>
        <p className="mt-3 leading-relaxed text-muted-foreground">
          {briefs.length} brief{briefs.length === 1 ? '' : 's'} stored in this browser. Resetting restores the three sample briefs and the default profile.
        </p>
        <button
          type="button"
          onClick={() => {
            if (window.confirm('Reset all demo data?')) {
              actions.resetDemo()
              setName('Abhishek Pathak')
              setRole('client')
            }
          }}
          className="mt-4 inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 font-semibold text-destructive hover:bg-muted"
        >
          <RotateCcw className="size-4" aria-hidden="true" /> Reset demo data
        </button>
      </motion.section>
    </div>
  )
}
