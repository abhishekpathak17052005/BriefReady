import { motion } from 'framer-motion'
import { useState } from 'react'
import { Check, FlaskConical, Save, User } from 'lucide-react'
import { EASE_OUT } from '@/components/motion/primitives'
import { actions, useAppState } from '@/lib/store'

export function SettingsPanel() {
  const { profile, briefs } = useAppState()
  const [name, setName] = useState(profile.name)
  const [saved, setSaved] = useState(false)
  function save(e: React.FormEvent) {
    e.preventDefault(); actions.saveProfile({ ...profile, name: name.trim() || profile.name })
    setSaved(true); setTimeout(() => setSaved(false), 1600)
  }
  return <div className="grid w-full gap-4 lg:grid-cols-3">
    <motion.form onSubmit={save} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE_OUT }} className="glass-panel rounded-2xl border p-5 lg:col-span-2">
      <h2 className="flex items-center gap-2 border-b pb-3.5 text-base font-semibold"><User className="size-4 text-primary" aria-hidden="true" /> Profile</h2>
      <div className="mt-4 flex flex-col gap-1.5"><label htmlFor="display-name" className="text-xs font-medium">Display Name</label><input id="display-name" value={name} onChange={(e) => setName(e.target.value)} className="h-10 rounded-lg border px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" /></div>
      <p className="mt-3 text-xs text-muted-foreground">Account type: <span className="font-semibold text-foreground">{profile.role === 'CLIENT' ? 'Client' : profile.role === 'ADMIN' ? 'Admin' : 'Freelancer'}</span>. Contact support if this is incorrect.</p>
      <div className="mt-4 flex justify-end border-t pt-3.5"><button type="submit" className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-control)] bg-primary px-4 text-sm font-semibold leading-none whitespace-nowrap text-primary-foreground hover:opacity-90 disabled:pointer-events-none disabled:opacity-50">{saved ? <Check className="size-4 shrink-0" /> : <Save className="size-4 shrink-0" />}{saved ? 'Saved' : 'Save Settings'}</button></div>
    </motion.form>
    <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.08, ease: EASE_OUT }} className="glass-panel rounded-2xl border p-5">
      <h2 className="flex items-center gap-2 text-base font-semibold"><FlaskConical className="size-4 text-primary" aria-hidden="true" /> Workspace data</h2>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Project workspace data is stored in this browser. Authentication is managed by your BriefReady server session.</p>
    </motion.section>
    <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.14, ease: EASE_OUT }} className="glass-panel rounded-2xl border p-6 md:col-span-3">
      <h2 className="text-xl font-semibold">Sample &amp; Session Data</h2><p className="mt-3 leading-relaxed text-muted-foreground">{briefs.length} locally cached brief{briefs.length === 1 ? '' : 's'}.</p>
    </motion.section>
  </div>
}
