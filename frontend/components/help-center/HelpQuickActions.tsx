'use client'

import { ArrowUpRight } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import type { HelpQuickAction } from '@/lib/help-center/types'
import { HELP_ICONS } from './icons'

interface HelpQuickActionsProps {
  actions: HelpQuickAction[]
}

export function HelpQuickActions({ actions }: HelpQuickActionsProps) {
  return (
    <section aria-labelledby="help-quick-actions-heading">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="help-quick-actions-heading" className="text-sm font-semibold text-foreground">
          Quick actions
        </h2>
        <span className="text-xs text-muted-foreground">Jump straight to your workspace</span>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {actions.map((action) => {
          const Icon = HELP_ICONS[action.icon]
          return (
            <Link
              key={action.id}
              href={action.href}
              className="group glass-panel flex flex-col justify-between rounded-xl border p-3.5 transition hover:border-brand/40 hover:bg-white/95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="inline-flex size-8 items-center justify-center rounded-lg bg-brand/10 text-brand">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <ArrowUpRight
                  className="size-4 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-brand"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-3">
                <p className="text-xs font-semibold text-foreground">{action.title}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  {action.description}
                </p>
              </div>
            </Link>
          )
        })}
      </div>
    </section>
  )
}

