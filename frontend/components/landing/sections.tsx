'use client'

import { useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, CheckCircle2, CircleDashed, HelpCircle } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { LogoMark } from '@/components/brand/logo'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { LANDING_MOTION, SCOPE_STATES } from './motion'

function SectionHead({ title, body }: { title: string; body?: string }) {
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center gap-3 text-center">
      <h2 className="text-3xl font-semibold text-balance md:text-4xl">{title}</h2>
      {body && <p className="leading-relaxed text-muted-foreground text-pretty">{body}</p>}
    </div>
  )
}

const EVIDENCE_ITEMS = [
  {
    id: 'card-pay',
    label: 'Online card payments',
    quote: 'pay online with a card',
    state: 'confirmed' as const,
  },
  {
    id: 'storefront',
    label: 'Online store catalog',
    quote: 'an online store',
    state: 'confirmed' as const,
  },
  {
    id: 'shipping',
    label: 'Shipping regions & tax rules',
    quote: '',
    state: 'missing' as const,
  },
] as const

export function Features() {
  const prefersReducedMotion = useReducedMotion()
  const [selectedId, setSelectedId] = useState<string>('card-pay')

  const activeItem = EVIDENCE_ITEMS.find((item) => item.id === selectedId) ?? EVIDENCE_ITEMS[0]

  return (
    <section
      id="features"
      style={{ paddingBlock: 'clamp(4rem, 10vw, 8rem)' }}
      className="scroll-mt-20 bg-background"
    >
      <div className="mx-auto max-w-6xl space-y-12 px-5 md:px-8">
        <SectionHead
          title="Every requirement traced back to the request"
          body="Select a requirement to highlight its exact source words, and see vague phrasing open into clear questions."
        />

        {/* Evidence interaction */}
        <div className="grid gap-6 rounded-2xl border border-border bg-card p-6 lg:grid-cols-12 lg:p-8">
          <div className="flex flex-col justify-between gap-4 lg:col-span-5">
            <div>
              <p className="text-xs font-semibold text-muted-foreground">Example client request</p>
              <p className="mt-3 text-lg leading-relaxed text-foreground">
                “I need{' '}
                <span className="relative inline-block rounded px-1">
                  {activeItem.id === 'storefront' && (
                    <motion.span
                      layoutId="evidence-highlight"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { duration: LANDING_MOTION.story, ease: LANDING_MOTION.ease }
                      }
                      className="absolute inset-0 rounded bg-secondary"
                    />
                  )}
                  <span className="relative">an online store</span>
                </span>{' '}
                where people{' '}
                <span className="relative inline-block rounded px-1">
                  {activeItem.id === 'card-pay' && (
                    <motion.span
                      layoutId="evidence-highlight"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { duration: LANDING_MOTION.story, ease: LANDING_MOTION.ease }
                      }
                      className="absolute inset-0 rounded bg-secondary"
                    />
                  )}
                  <span className="relative">pay online with a card</span>
                </span>
                . Make it look{' '}
                <span className="relative inline-block font-medium text-warning-foreground">
                  modern
                  <motion.span
                    aria-hidden="true"
                    initial={prefersReducedMotion ? { scaleX: 1 } : { scaleX: 0 }}
                    whileInView={{ scaleX: 1 }}
                    viewport={{ once: true, amount: 0.6 }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: LANDING_MOTION.slow, ease: LANDING_MOTION.ease }
                    }
                    style={{ transformOrigin: 'left center' }}
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-warning"
                  />
                </span>
                .”
              </p>
            </div>

            <div className="rounded-xl border border-warning/30 bg-warning-soft/55 p-4 text-sm text-foreground">
              <div className="flex items-center gap-2 font-semibold text-warning-foreground">
                <HelpCircle className="size-4 shrink-0" aria-hidden="true" />
                Gap spotted: “modern” is unclear
              </div>
              <p className="mt-1 text-muted-foreground">
                Do you have reference sites, brand colors, or a preferred layout style?
              </p>
            </div>
          </div>

          {/* Connecting line (desktop) */}
          <div aria-hidden="true" className="hidden items-center justify-center lg:col-span-2 lg:flex">
            <svg viewBox="0 0 120 40" className="h-10 w-full overflow-visible">
              <motion.path
                key={activeItem.id}
                d="M 4 20 C 40 20, 80 20, 116 20"
                fill="none"
                stroke={activeItem.state === 'confirmed' ? 'var(--brand)' : 'var(--destructive)'}
                strokeWidth="2"
                strokeDasharray="4 4"
                initial={prefersReducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: LANDING_MOTION.story, ease: LANDING_MOTION.ease }
                }
              />
            </svg>
          </div>

          {/* Requirements list */}
          <ul className="space-y-3 lg:col-span-5">
            {EVIDENCE_ITEMS.map((item) => {
              const meta = SCOPE_STATES[item.state]
              const Icon = meta.icon
              const isSelected = selectedId === item.id
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onMouseEnter={() => setSelectedId(item.id)}
                    onFocus={() => setSelectedId(item.id)}
                    onClick={() => setSelectedId(item.id)}
                    aria-pressed={isSelected}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      isSelected
                        ? 'border-primary bg-secondary/45'
                        : 'border-border bg-background hover:border-primary/40',
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block text-[15px] font-semibold text-foreground">
                        {item.label}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {item.quote ? `Source: “${item.quote}”` : 'No matching words in request'}
                      </span>
                    </span>
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold',
                        meta.bgClass,
                      )}
                    >
                      <Icon className="size-3.5" aria-hidden="true" />
                      {meta.label}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </section>
  )
}

const FAQS = [
  { id: 'invent', q: 'Does BriefReady invent requirements?', a: 'No. Confirmed and unclear requirements always quote the client’s own words. Anything not in the request is marked as missing, never filled in.' },
  { id: 'who', q: 'Who is it for — clients or freelancers?', a: 'Both. Clients describe and approve scope; freelancers audit requests and send clarification questions.' },
  { id: 'edit', q: 'Can I edit the generated brief?', a: 'Yes. Title, summary, answers, and deliverables are all editable inline, and you can print or share the final brief.' },
  { id: 'data', q: 'Where is my data stored?', a: 'Your workspace projects, clarification sessions, and briefs are stored in your BriefReady account.' },
  { id: 'unclear', q: 'What counts as an unclear requirement?', a: 'Subjective words like “modern”, “fast”, or “simple” that need a measurable definition before work starts.' },
]

export function Faq() {
  return (
    <section
      id="faq"
      style={{ paddingBlock: 'clamp(4rem, 10vw, 8rem)' }}
      className="scroll-mt-20 bg-background"
    >
      <div className="mx-auto max-w-4xl px-5 md:px-8">
        <SectionHead title="Frequently asked questions" />
        <Accordion className="mt-12 rounded-2xl border border-border bg-card px-6">
          {FAQS.map((f) => (
            <AccordionItem key={f.id} value={f.id}>
              <AccordionTrigger className="py-5 text-left text-[15px] font-semibold">
                {f.q}
              </AccordionTrigger>
              <AccordionContent className="pb-5 text-sm leading-relaxed text-muted-foreground">
                {f.a}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  )
}

const FOOTER_COLUMNS = [
  {
    heading: 'Product',
    links: [
      { label: 'Features', href: '/#features' },
      { label: 'How it works', href: '/#process' },
      { label: 'Scenarios', href: '/#scenarios' },
      { label: 'FAQ', href: '/#faq' },
    ],
  },
  {
    heading: 'Workspace',
    links: [
      { label: 'Overview', href: '/dashboard' },
      { label: 'New brief', href: '/dashboard/new' },
      { label: 'My briefs', href: '/dashboard/briefs' },
    ],
  },
  {
    heading: 'Support & Legal',
    links: [
      { label: 'Terms of Use', href: '/terms-of-use' },
      { label: 'Project Agreement', href: '/project-agreement' },
      { label: 'Privacy & AI', href: '/privacy-ai' },
      { label: 'Help Center', href: '/help-center' },
    ],
  },
] as const

const CTA_BRIEF_ROWS = [
  'Storefront & catalog confirmed',
  'Card checkout & receipts confirmed',
  'Design direction & gaps resolved',
] as const

export function CtaFooter() {
  const prefersReducedMotion = useReducedMotion()
  const currentYear = new Date().getFullYear()

  return (
    <footer className="bg-[linear-gradient(135deg,#15803D_0%,#0A0A0A_100%)] text-white">
      <div className="mx-auto max-w-7xl px-5 py-14 md:px-8 md:py-16">
        <div className="flex flex-col gap-6 rounded-2xl border border-white/15 bg-card/10 p-6 sm:p-8 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl">
            <h2 className="text-2xl font-semibold text-balance text-white sm:text-3xl">
              Ready to scope your next project?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-white/80 sm:text-base">
              Paste a client request and get a structured brief in seconds.
            </p>
            <ul className="mt-4 space-y-1.5 text-sm text-white/90">
              {CTA_BRIEF_ROWS.map((label, idx) => (
                <motion.li
                  key={label}
                  initial={prefersReducedMotion ? false : { opacity: 0, x: -6 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true, amount: 0.6 }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { duration: LANDING_MOTION.base, delay: idx * 0.08, ease: LANDING_MOTION.ease }
                  }
                  className="flex items-center gap-2"
                >
                  {idx < 3 ? (
                    <CheckCircle2 className="size-4 text-sidebar-ring" aria-hidden="true" />
                  ) : (
                    <CircleDashed className="size-4 text-white/60" aria-hidden="true" />
                  )}
                  <span>{label}</span>
                </motion.li>
              ))}
            </ul>
          </div>

          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.6 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: LANDING_MOTION.base, delay: 0.24, ease: LANDING_MOTION.ease }
            }
          >
            <Link
              href="/dashboard/new"
              className={cn(
                buttonVariants({ variant: 'secondary', size: 'lg' }),
                'w-full shrink-0 rounded-full bg-card px-6 text-primary hover:bg-secondary sm:w-auto',
              )}
            >
              Generate a brief
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </motion.div>
        </div>

        <div className="mt-12 grid gap-10 md:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div className="flex flex-col gap-3.5 lg:pr-8">
            <Link
              href="/"
              aria-label="BriefReady home"
              className="inline-flex w-fit items-center gap-3 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-navy"
            >
              <LogoMark tone="dark" className="h-9 w-11" />
              <span className="text-lg font-semibold text-white">BriefReady</span>
            </Link>
            <p className="max-w-xs text-sm leading-relaxed text-white/75">
              Evidence-backed project scoping for clients and the people who build for them.
            </p>
          </div>

          {FOOTER_COLUMNS.map((column) => (
            <nav key={column.heading} aria-label={column.heading}>
              <h3 className="text-sm font-semibold text-white">{column.heading}</h3>
              <ul className="mt-3.5 space-y-2">
                {column.links.map((item) => (
                  <li key={item.label}>
                    <Link
                      href={item.href}
                      className="inline-block rounded-sm py-0.5 text-sm text-white/75 transition-colors duration-150 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-navy"
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-12 border-t border-white/15 pt-6">
          <p className="tabular-nums text-sm text-white/65">
            &copy; {currentYear} BriefReady. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  )
}
