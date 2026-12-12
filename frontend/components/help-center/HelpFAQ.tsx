'use client'

import { ChevronDown } from 'lucide-react'
import type { HelpFAQ as HelpFAQType } from '@/lib/help-center/types'
import { cn } from '@/lib/utils'

interface HelpFAQProps {
  faqs: HelpFAQType[]
  openFaqId: string | null
  onToggleFaq: (faqId: string) => void
}

export function HelpFAQ({ faqs, openFaqId, onToggleFaq }: HelpFAQProps) {
  return (
    <section aria-labelledby="help-faq-heading" className="glass-panel rounded-2xl border p-5 md:p-6">
      <div className="border-b border-border/60 pb-4">
        <h2 id="help-faq-heading" className="text-base font-semibold text-foreground">
          Frequently asked questions
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Direct answers grounded in BriefReady workflows and the Project Services Agreement.
        </p>
      </div>

      {faqs.length === 0 ? (
        <p className="mt-4 text-xs text-muted-foreground">
          No FAQ entries matched your current search query.
        </p>
      ) : (
        <div className="mt-4 divide-y divide-border/60">
          {faqs.map((faq) => {
            const isOpen = openFaqId === faq.id
            const panelId = `faq-panel-${faq.id}`
            return (
              <div key={faq.id} className="py-3 first:pt-0 last:pb-0">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => onToggleFaq(faq.id)}
                  className="flex w-full items-center justify-between gap-4 py-1 text-left text-sm font-semibold text-foreground transition hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-md"
                >
                  <span>{faq.question}</span>
                  <ChevronDown
                    className={cn(
                      'size-4 shrink-0 text-muted-foreground transition-transform duration-200',
                      isOpen && 'rotate-180 text-brand',
                    )}
                    aria-hidden="true"
                  />
                </button>
                {isOpen ? (
                  <div
                    id={panelId}
                    className="mt-2 pr-6 text-xs leading-relaxed text-muted-foreground"
                  >
                    {faq.answer}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

