'use client'

import { useState } from 'react'
import { Check, Copy, Lock, Mail, ShieldAlert, UserCheck, Wrench } from 'lucide-react'
import type { HelpSupportContacts } from '@/lib/help-center/types'

interface HelpContactProps {
  title: string
  description: string
  contacts: HelpSupportContacts
}

const ISSUE_REPORT_TEMPLATE = [
  'Page or feature:',
  'Project ID (if applicable):',
  'Error message:',
  'Steps to reproduce:',
  '(Do not include passwords, API keys, or session tokens.)',
].join('\n')

export function HelpContact({ title, description, contacts }: HelpContactProps) {
  const [copied, setCopied] = useState(false)

  async function handleCopyTemplate() {
    try {
      await navigator.clipboard.writeText(ISSUE_REPORT_TEMPLATE)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  const channels = [
    {
      label: 'General support',
      detail: 'Workflow guidance, projects, and agreement questions.',
      contact: contacts.generalEmail,
      icon: Mail,
    },
    {
      label: 'Account access assistance',
      detail: 'Sign-in issues, role updates, or profile access.',
      contact: contacts.generalEmail,
      icon: UserCheck,
    },
    {
      label: 'Privacy enquiries',
      detail: 'Data access, correction, or account deletion requests.',
      contact: contacts.privacyEmail,
      icon: Lock,
    },
    {
      label: 'Security reporting',
      detail: 'Suspected fraud, unauthorised access, or vulnerabilities.',
      contact: contacts.securityEmail,
      icon: ShieldAlert,
    },
  ]

  return (
    <section aria-labelledby="help-contact-heading" className="glass-panel rounded-2xl border p-5 md:p-6">
      <h2 id="help-contact-heading" className="text-base font-semibold text-foreground">
        {title}
      </h2>
      <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
        {description}
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {channels.map((item) => {
          const Icon = item.icon
          return (
            <div
              key={item.label}
              className="rounded-xl border border-border/70 bg-white/75 p-4"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <Icon className="size-4 text-brand" aria-hidden="true" />
                {item.label}
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                {item.detail}
              </p>
              <p className="mt-2.5 font-mono text-[11px] font-medium text-foreground">
                {item.contact}
              </p>
            </div>
          )
        })}
      </div>

      <div className="mt-4 rounded-xl border border-border/70 bg-white/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Wrench className="size-4 text-brand" aria-hidden="true" />
            Technical issue reporting checklist
          </p>
          <button
            type="button"
            onClick={() => void handleCopyTemplate()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-white px-2.5 py-1 text-[11px] font-medium text-foreground transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            {copied ? (
              <>
                <Check className="size-3 text-brand" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="size-3" aria-hidden="true" />
                Copy issue template
              </>
            )}
          </button>
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
          Include the page name, error message, and reproduction steps when emailing{' '}
          <span className="font-mono text-foreground">{contacts.generalEmail}</span>. Never share
          passwords, API keys, or session tokens.
        </p>
      </div>
    </section>
  )
}

