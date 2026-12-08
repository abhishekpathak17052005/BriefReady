'use client'

import { motion } from 'framer-motion'
import { Link } from '@/components/navigation/link'
import { useState } from 'react'
import { ArrowLeft, Check, CheckCircle2, ClipboardCopy, Quote, RotateCcw, Send } from 'lucide-react'
import { AnimatedCounter, EASE_OUT, staggerContainer, staggerItem } from '@/components/motion/primitives'
import { clarityScore } from '@/lib/brief-engine'
import { actions, openClarifications, useAppState } from '@/lib/store'
import type { Brief, Clarification, RequirementStatus } from '@/lib/types'
import { cn } from '@/lib/utils'
import { BriefId, RequirementBadge, RoleBadge, StatusBadge } from './badges'

const GROUPS: { status: RequirementStatus; label: string; hint: string }[] = [
  { status: 'confirmed', label: 'Confirmed', hint: 'Verified in the source request' },
  { status: 'unclear', label: 'Unclear', hint: 'Needs a measurable definition' },
  { status: 'missing', label: 'Missing', hint: 'Not specified in the request' },
]

function briefAsText(b: Brief) {
  const lines = [`# ${b.title} (${b.id})`, '', b.summary, '', '## Requirements']
  for (const r of b.requirements) {
    lines.push(`- [${r.status.toUpperCase()}] ${r.text}${r.evidence ? ` — "${r.evidence}"` : ''}`)
  }
  lines.push('', '## Clarifications')
  for (const c of b.clarifications) lines.push(`- Q: ${c.question}`, `  A: ${c.answer?.trim() || '(open)'}`)
  lines.push('', '## Deliverables')
  for (const d of b.deliverables) lines.push(`- [${d.done ? 'x' : ' '}] ${d.label}`)
  return lines.join('\n')
}

function ScoreRing({ value }: { value: number }) {
  const r = 34
  const c = 2 * Math.PI * r
  return (
    <div className="relative size-18 shrink-0" role="img" aria-label={`Clarity score ${value} out of 100`}>
      <svg viewBox="0 0 80 80" className="size-full -rotate-90">
        <circle cx="40" cy="40" r={r} fill="none" stroke="var(--muted)" strokeWidth="8" />
        <motion.circle
          cx="40"
          cy="40"
          r={r}
          fill="none"
          stroke="var(--brand)"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c - (value / 100) * c }}
          transition={{ duration: 0.9, ease: EASE_OUT }}
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-lg font-bold"><AnimatedCounter value={value} duration={0.85} /></span>
        <span className="text-[9px] font-semibold tracking-wider text-muted-foreground uppercase">Clarity</span>
      </span>
    </div>
  )
}

function ClarificationItem({ briefId, item }: { briefId: string; item: Clarification }) {
  const [draft, setDraft] = useState(item.answer ?? '')
  const saved = (item.answer ?? '') === draft && !!draft.trim()
  return (
    <li className="rounded-xl border p-4">
      <label htmlFor={item.id} className="font-medium text-pretty">{item.question}</label>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input
          id={item.id}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              e.preventDefault()
              actions.answerClarification(briefId, item.id, draft)
            }
          }}
          placeholder="Type the client's answer…"
          className="h-10 flex-1 rounded-lg border bg-background/60 px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <button
          type="button"
          onClick={() => actions.answerClarification(briefId, item.id, draft)}
          disabled={saved || !draft.trim()}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 whitespace-nowrap text-sm font-semibold text-primary-foreground disabled:bg-secondary disabled:text-primary"
        >
          {saved ? <><Check className="size-4" aria-hidden="true" /> Saved</> : <><Send className="size-4" aria-hidden="true" /> Save answer</>}
        </button>
      </div>
    </li>
  )
}

export function BriefDetail({ id }: { id: string }) {
  const { briefs } = useAppState()
  const brief = briefs.find((b) => b.id === id)
  const [copied, setCopied] = useState(false)

  if (!brief) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border bg-card p-10 text-center">
        <p className="text-lg font-semibold">Brief not found</p>
        <p className="text-muted-foreground">It may have been deleted from this browser.</p>
        <Link href="/dashboard/briefs" className="mt-2 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground">Back to briefs</Link>
      </div>
    )
  }

  const score = clarityScore(brief)
  const open = openClarifications(brief)
  const done = brief.deliverables.filter((d) => d.done).length

  async function copy() {
    await navigator.clipboard.writeText(briefAsText(brief!))
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div className="flex flex-col gap-4">
      <Link href="/dashboard/briefs" className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden="true" /> All briefs
      </Link>

      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.38, ease: EASE_OUT }}
        className="glass-panel flex flex-col gap-4 rounded-2xl border p-4 md:flex-row md:items-start md:justify-between md:p-5"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <BriefId id={brief.id} />
            <StatusBadge status={brief.status} />
            <RoleBadge role={brief.createdBy} />
          </div>
          <label className="sr-only" htmlFor="brief-title">Brief title</label>
          <input
            id="brief-title"
            value={brief.title}
            onChange={(e) => actions.updateBriefText(brief.id, { title: e.target.value })}
            className="-mx-2 rounded-lg px-2 text-xl font-bold tracking-tight outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring md:text-2xl"
          />
          <label className="sr-only" htmlFor="brief-summary">Brief summary</label>
          <textarea
            id="brief-summary"
            value={brief.summary}
            onChange={(e) => actions.updateBriefText(brief.id, { summary: e.target.value })}
            rows={2}
            className="-mx-2 resize-none rounded-lg px-2 py-1 text-sm leading-relaxed text-muted-foreground outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <div className="flex items-center gap-4 md:flex-col md:items-end">
          <ScoreRing value={score} />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={copy} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[9px] border px-3 text-[13px] font-semibold leading-none whitespace-nowrap hover:bg-muted">
              {copied ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : <ClipboardCopy className="size-3.5 shrink-0" aria-hidden="true" />}
              {copied ? 'Copied' : 'Copy brief'}
            </button>
            {brief.status === 'draft' ? (
              <button
                type="button"
                onClick={() => actions.setStatus(brief.id, 'approved')}
                disabled={open > 0}
                title={open > 0 ? 'Answer all clarifications before approving' : undefined}
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[9px] bg-primary px-3 text-[13px] font-semibold leading-none whitespace-nowrap text-primary-foreground disabled:pointer-events-none disabled:opacity-50"
              >
                <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" /> Approve brief
              </button>
            ) : (
              <button type="button" onClick={() => actions.setStatus(brief.id, 'draft')} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[9px] border px-3 text-[13px] font-semibold leading-none whitespace-nowrap hover:bg-muted">
                <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" /> Reopen
              </button>
            )}
          </div>
          {brief.status === 'draft' && open > 0 && (
            <p className="text-xs text-warning-foreground">{open} open question{open === 1 ? '' : 's'} before approval</p>
          )}
        </div>
      </motion.section>

      <div className="grid gap-4 xl:grid-cols-5">
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.08, ease: EASE_OUT }}
          aria-labelledby="req-heading"
          className="glass-panel flex flex-col gap-4 rounded-2xl border p-4 xl:col-span-3"
        >
          <h2 id="req-heading" className="text-base font-semibold">Requirements</h2>
          {GROUPS.map((g) => {
            const items = brief.requirements.filter((r) => r.status === g.status)
            if (!items.length) return null
            return (
              <div key={g.status} className="flex flex-col gap-3">
                <p className="text-sm font-semibold text-foreground/80">
                  {g.label} · <span className="font-normal text-muted-foreground">{g.hint}</span>
                </p>
                <motion.ul
                  variants={staggerContainer}
                  initial="hidden"
                  animate="visible"
                  className="flex flex-col gap-3"
                >
                  {items.map((r) => (
                    <motion.li
                      key={r.id}
                      variants={staggerItem}
                      whileHover={{ y: -2, transition: { duration: 0.16 } }}
                      className="rounded-xl border bg-white/75 p-4 backdrop-blur-xs transition-shadow hover:shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <p className="font-medium">{r.text}</p>
                        <RequirementBadge status={r.status} />
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{r.category}</p>
                      {r.evidence ? (
                        <blockquote className="mt-3 flex gap-2 rounded-lg bg-secondary/60 p-3 text-sm text-primary">
                          <Quote className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                          <span>&ldquo;{r.evidence}&rdquo;</span>
                        </blockquote>
                      ) : (
                        <p className="mt-3 rounded-lg bg-muted p-3 text-sm text-muted-foreground">No source evidence available</p>
                      )}
                    </motion.li>
                  ))}
                </motion.ul>
              </div>
            )
          })}
        </motion.section>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.14, ease: EASE_OUT }}
          className="flex flex-col gap-4 xl:col-span-2"
        >
          <section aria-labelledby="clr-heading" className="glass-panel flex flex-col gap-3 rounded-2xl border p-4">
            <div className="flex items-center justify-between">
              <h2 id="clr-heading" className="text-base font-semibold">Clarifications</h2>
              <span className="text-xs text-muted-foreground">{brief.clarifications.length - open}/{brief.clarifications.length} answered</span>
            </div>
            {brief.clarifications.length ? (
              <ul className="flex flex-col gap-2.5">
                {brief.clarifications.map((c) => <ClarificationItem key={c.id} briefId={brief.id} item={c} />)}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">No open questions. Scope is clear.</p>
            )}
          </section>

          <section aria-labelledby="del-heading" className="glass-panel flex flex-col gap-3 rounded-2xl border p-4">
            <div className="flex items-center justify-between">
              <h2 id="del-heading" className="text-base font-semibold">Deliverables</h2>
              <span className="text-xs text-muted-foreground">{done}/{brief.deliverables.length} done</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-primary to-brand"
                animate={{ width: `${brief.deliverables.length ? (done / brief.deliverables.length) * 100 : 0}%` }}
                transition={{ duration: 0.45, ease: EASE_OUT }}
              />
            </div>
            <ul className="flex flex-col gap-0.5">
              {brief.deliverables.map((d) => (
                <li key={d.id}>
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-lg p-1.5 text-sm hover:bg-white/65">
                    <input type="checkbox" checked={d.done} onChange={() => actions.toggleDeliverable(brief.id, d.id)} className="size-3.5 accent-[var(--brand)]" />
                    <span className={cn(d.done && 'text-muted-foreground line-through')}>{d.label}</span>
                  </label>
                </li>
              ))}
            </ul>
          </section>

          <section className="glass-panel rounded-2xl border p-4">
            <h2 className="text-base font-semibold">Original request</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{brief.description}</p>
          </section>
        </motion.div>
      </div>
    </div>
  )
}
