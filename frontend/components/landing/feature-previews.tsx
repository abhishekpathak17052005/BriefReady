'use client'

import { FileCheck2, FileSignature, Flag } from 'lucide-react'
import FeatureDialog from '@/components/annnimate/feature-dialog/feature-dialog'

const PREVIEW_FEATURES = [
  {
    label: 'Scope validation',
    title: 'AI Feasibility Reports',
    summary: 'Separates Confirmed, Unclear, and Missing requirements before anyone quotes or starts building.',
    icon: FileCheck2,
    details: [
      'Every confirmed item stays traced to the client’s original input.',
      'Open decisions remain marked unresolved—AI never invents approved scope.',
      'Identifies technical dependencies, risks, and implementation options.',
    ],
    note: 'AI assists requirement discovery and analysis; clients and freelancers always approve final scope.',
  },
  {
    label: 'Mutual commitment',
    title: 'Electronic Project Agreements',
    summary: 'Freezes the agreed scope, deliverables, and commercial terms after negotiation wraps up.',
    icon: FileSignature,
    details: [
      'Negotiations preserve the two-counter-offer limit per party.',
      'Both client and freelancer must accept the exact same offer version.',
      'Signed agreements lock the baseline before execution begins.',
    ],
    note: 'Formal amendments are tracked separately so later edits never silently alter an executed agreement.',
  },
  {
    label: 'Execution tracking',
    title: 'Freelancer-Defined Delivery Phases',
    summary: 'Once signed, the freelancer structures the phase-wise delivery plan for client review.',
    icon: Flag,
    details: [
      'Freelancers alone create, edit, and revise the delivery phases.',
      'Clients can inspect timelines, comment on phases, and track approvals.',
      'Milestones tie directly into the project progress workspace.',
    ],
    note: 'BriefReady coordinates milestone tracking; automated live payment release remains partially built.',
  },
] as const

export function FeaturePreviews() {
  return (
    <section
      aria-labelledby="product-previews-heading"
      style={{ paddingBlock: 'clamp(3.5rem, 8vw, 6rem)' }}
      className="bg-background"
    >
      <div className="mx-auto max-w-6xl px-5 md:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <h2 id="product-previews-heading" className="text-3xl font-semibold text-balance md:text-4xl">
            Built for both sides of the project
          </h2>
          <p className="mt-3 text-muted-foreground text-pretty">
            Open any capability below to inspect how BriefReady structures scoping, agreements, and delivery.
          </p>
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {PREVIEW_FEATURES.map((item) => (
            <FeatureDialog
              key={item.title}
              label={item.label}
              title={item.title}
              summary={item.summary}
              icon={item.icon}
              details={item.details}
              note={item.note}
            />
          ))}
        </div>
      </div>
    </section>
  )
}
