'use client'

import { motion } from 'framer-motion'
import { Link } from '@/components/navigation/link'
import { CircleCheck, FileSearch, FlaskConical, HelpCircle } from 'lucide-react'
import { EASE_OUT } from '@/components/motion/primitives'

export default function Page() {
  return (
    <div className="flex w-full flex-col gap-4">
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: EASE_OUT }}
        className="glass-panel rounded-2xl border p-5"
      >
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <HelpCircle className="size-4 text-brand" aria-hidden="true" /> How BriefReady Works
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground text-pretty">
          BriefReady converts unstructured client requests into verifiable, editable project briefs without guessing unstated technical details.
        </p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <motion.div
            whileHover={{ y: -2 }}
            className="rounded-xl border bg-white/70 p-4 backdrop-blur-xs"
          >
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <FileSearch className="size-4 text-brand" aria-hidden="true" /> Evidence-Backed Requirements
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              Every confirmed or unclear requirement links directly to the client&apos;s exact source quote. Missing decisions are flagged transparently with no invented quotes.
            </p>
          </motion.div>
          <motion.div
            whileHover={{ y: -2 }}
            className="rounded-xl border bg-white/70 p-4 backdrop-blur-xs"
          >
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <CircleCheck className="size-4 text-brand" aria-hidden="true" /> Edit &amp; Copy Workflow
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              Check off deliverables, capture client answers to clarification questions, edit the generated brief inline, and copy the final brief to your clipboard.
            </p>
          </motion.div>
        </div>
        <Link href="/dashboard/new" className="mt-4 inline-block rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-foreground transition hover:opacity-90">
          Try Creating a Brief
        </Link>
      </motion.section>

      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.08, ease: EASE_OUT }}
        className="glass-panel rounded-2xl border p-5"
      >
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <FlaskConical className="size-4 text-brand" aria-hidden="true" /> Frontend Demo Mode
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          This workspace is running without a backend. Creating briefs and applying clarification answers use local demo operations, so you can explore the full interface without connection errors.
        </p>
      </motion.section>
    </div>
  )
}
