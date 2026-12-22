'use client'

import { useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ArrowRight,
  Check,
  ClipboardCopy,
  FileCheck2,
  FileSearch,
  Handshake,
  HelpCircle,
  ListChecks,
  PencilLine,
  ScanSearch,
  Users,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { LogoMark } from '@/components/brand/logo'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Stepper, type StepperItem } from '@/components/ui/stepper'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { EASE_OUT } from '@/components/motion/primitives'
import { cn } from '@/lib/utils'

function SectionHead({ title, body }: { title: string; body?: string }) {
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center gap-3 text-center">
      <h2 className="text-3xl font-semibold text-balance md:text-4xl">{title}</h2>
      {body && <p className="leading-relaxed text-muted-foreground text-pretty">{body}</p>}
    </div>
  )
}

const FEATURES = [
  {
    id: 'evidence',
    icon: FileSearch,
    label: 'Evidence links',
    title: 'Evidence-backed scope',
    body: 'Every confirmed requirement links to the exact sentence the client wrote.',
    quote: 'Patients should pick a doctor and get email reminders before the visit.',
    status: 'Confirmed',
    result: 'Appointment booking with email reminders mapped to source text.',
  },
  {
    id: 'gaps',
    icon: ScanSearch,
    label: 'Gap detection',
    title: 'Gap detection',
    body: 'Missing decisions like platforms, roles, or content ownership are flagged automatically.',
    quote: 'Build something modern and fast for our store.',
    status: 'Unclear',
    result: 'Flags target devices, speed budget, and catalog size as open questions.',
  },
  {
    id: 'checklist',
    icon: ListChecks,
    label: 'Deliverables',
    title: 'Deliverable checklist',
    body: 'Requirements turn into a trackable list your team can verify and tick off.',
    quote: 'Admin can block holidays and update doctor schedules.',
    status: 'Confirmed',
    result: 'Schedule management added as a testable admin milestone.',
  },
  {
    id: 'roles',
    icon: Users,
    label: 'Client & builder',
    title: 'Client & freelancer views',
    body: 'Clients submit and approve scope; freelancers inspect feasibility and deliver.',
    quote: 'Both sides review the same agreed terms before execution starts.',
    status: 'Confirmed',
    result: 'Shared project state with role-scoped actions.',
  },
  {
    id: 'export',
    icon: ClipboardCopy,
    label: 'Export',
    title: 'Copy-ready briefs',
    body: 'Export a clean brief to share in proposals, agreements, or implementation plans.',
    quote: 'One approved version referenced across proposals and milestones.',
    status: 'Confirmed',
    result: 'Ready to print or share as a structured document.',
  },
] as const

export function Features() {
  const prefersReducedMotion = useReducedMotion()
  const [activeTab, setActiveTab] = useState<string>(FEATURES[0].id)

  return (
    <section id="features" className="scroll-mt-20 bg-background py-20">
      <div className="mx-auto max-w-6xl px-5 md:px-8">
        <SectionHead
          title="Everything you need to scope with confidence"
          body="From first message to signed-off brief, without guessing what the client meant."
        />

        <Tabs value={activeTab} onValueChange={setActiveTab} className="mt-12">
          <TabsList className="mx-auto flex h-auto w-full flex-wrap justify-center gap-1 bg-muted p-1.5 sm:w-fit">
            {FEATURES.map((f) => {
              const Icon = f.icon
              return (
                <TabsTrigger
                  key={f.id}
                  value={f.id}
                  className="min-h-10 gap-2 px-3.5 text-sm font-semibold"
                >
                  <Icon className="size-4" aria-hidden="true" />
                  <span>{f.label}</span>
                </TabsTrigger>
              )
            })}
          </TabsList>

          {FEATURES.map((f) => (
            <TabsContent key={f.id} value={f.id} className="mt-6">
              <AnimatePresence mode="wait">
                <motion.div
                  key={f.id}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
                  transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.22, ease: EASE_OUT }}
                  className="grid gap-6 rounded-2xl border border-border bg-card p-6 md:grid-cols-2 md:p-8"
                >
                  <div className="flex flex-col justify-center gap-3">
                    <span className="flex size-11 items-center justify-center rounded-xl bg-secondary text-primary">
                      <f.icon className="size-5" aria-hidden="true" />
                    </span>
                    <h3 className="text-2xl font-semibold text-foreground">{f.title}</h3>
                    <p className="leading-relaxed text-muted-foreground">{f.body}</p>
                  </div>

                  <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-background p-5">
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">Example source note</p>
                      <p className="mt-2 inline rounded bg-secondary px-1.5 py-0.5 text-sm font-medium text-primary">
                        “{f.quote}”
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                      <span className="text-sm text-foreground">{f.result}</span>
                      <Badge variant={f.status === 'Confirmed' ? 'secondary' : 'outline'}>
                        {f.status}
                      </Badge>
                    </div>
                  </div>
                </motion.div>
              </AnimatePresence>
            </TabsContent>
          ))}
        </Tabs>
      </div>
    </section>
  )
}

const PROCESS_STEPS: readonly StepperItem[] = [
  {
    id: 'describe',
    icon: PencilLine,
    title: 'Describe',
    description: 'Paste or type the client’s request in plain language.',
  },
  {
    id: 'clarify',
    icon: HelpCircle,
    title: 'Clarify',
    description: 'Answer focused questions to close unclear or missing decisions.',
  },
  {
    id: 'approve',
    icon: FileCheck2,
    title: 'Approve',
    description: 'Review the evidence-backed brief and lock the confirmed scope.',
  },
  {
    id: 'agree',
    icon: Handshake,
    title: 'Agree',
    description: 'Select a freelancer, agree on milestones, and start delivery.',
  },
]

export function Process() {
  return (
    <section id="process" className="scroll-mt-20 bg-card py-20">
      <div className="mx-auto max-w-6xl px-5 md:px-8">
        <SectionHead
          title="A simple 4-step workflow"
          body="The same path every time, so nothing slips through between kickoff and delivery."
        />
        <div className="mt-14">
          <Stepper steps={PROCESS_STEPS} activeIndex={3} ariaLabel="How BriefReady works" />
        </div>
      </div>
    </section>
  )
}

const PLANS = [
  { name: 'Starter', price: '$0', note: 'For trying it out', features: ['5 briefs per month', 'Evidence linking', 'Copy as Markdown'], featured: false },
  { name: 'Pro', price: '$19', note: 'For active freelancers', features: ['Unlimited briefs', 'Client approval flow', 'Deliverable tracking', 'Priority support'], featured: true },
  { name: 'Studio', price: '$49', note: 'For agencies & teams', features: ['Everything in Pro', 'Shared workspace', 'Role-based views', 'Brief analytics'], featured: false },
]

export function Pricing() {
  const [selectedPlan, setSelectedPlan] = useState('Pro')

  return (
    <section id="pricing" className="scroll-mt-20 bg-background py-20">
      <div className="mx-auto max-w-6xl px-5 md:px-8">
        <SectionHead
          title="Simple, transparent pricing"
          body="Draft plan structure shown for workspace preview."
        />
        <div className="mt-14 grid gap-6 md:grid-cols-3 md:items-stretch">
          {PLANS.map((p) => {
            const isSelected = selectedPlan === p.name
            return (
              <Card
                key={p.name}
                onClick={() => setSelectedPlan(p.name)}
                className={cn(
                  'relative flex cursor-pointer flex-col border transition-colors',
                  isSelected
                    ? 'border-primary bg-card'
                    : 'border-border bg-card hover:border-primary/40',
                )}
              >
                {isSelected && (
                  <motion.span
                    layoutId="pricing-selected-ring"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-primary"
                  />
                )}
                <CardHeader className="gap-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-lg font-semibold">{p.name}</CardTitle>
                    {p.featured && <Badge variant="secondary">Recommended</Badge>}
                  </div>
                  <p className="tabular-nums">
                    <span className="text-4xl font-semibold text-foreground">{p.price}</span>
                    <span className="text-sm text-muted-foreground"> /mo</span>
                  </p>
                  <p className="text-sm text-muted-foreground">{p.note}</p>
                </CardHeader>
                <CardContent className="flex-1">
                  <ul className="flex flex-col gap-3 text-sm text-foreground">
                    {p.features.map((f) => (
                      <li key={f} className="flex items-center gap-2">
                        <Check className="size-4 text-brand" aria-hidden="true" /> {f}
                      </li>
                    ))}
                  </ul>
                </CardContent>
                <CardFooter>
                  <Link
                    href="/dashboard/new"
                    className={cn(
                      buttonVariants({ variant: isSelected ? 'default' : 'outline', size: 'lg' }),
                      'w-full justify-center',
                    )}
                  >
                    Get started
                  </Link>
                </CardFooter>
              </Card>
            )
          })}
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
  { id: 'cancel', q: 'Can I cancel anytime?', a: 'Yes. The Starter tier is free for trying out the workflow.' },
]

export function Faq() {
  return (
    <section id="faq" className="scroll-mt-20 bg-background py-20">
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
      { label: 'Pricing', href: '/#pricing' },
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

export function CtaFooter() {
  const currentYear = new Date().getFullYear()

  return (
    <footer className="bg-primary text-primary-foreground">
      <div className="mx-auto max-w-7xl px-5 py-14 md:px-8 md:py-16">
        <div className="flex flex-col gap-6 rounded-2xl border border-white/15 bg-white/10 p-6 sm:p-8 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl">
            <h2 className="text-2xl font-semibold text-balance text-white sm:text-3xl">
              Ready to scope your next project?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-white/80 sm:text-base">
              Paste a client request and get a structured brief in seconds.
            </p>
          </div>
          <Link
            href="/dashboard/new"
            className={cn(
              buttonVariants({ variant: 'secondary', size: 'lg' }),
              'w-full shrink-0 rounded-full bg-white px-6 text-primary hover:bg-secondary sm:w-auto',
            )}
          >
            Generate a brief
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-12 grid gap-10 md:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div className="flex flex-col gap-3.5 lg:pr-8">
            <Link
              href="/"
              aria-label="BriefReady home"
              className="inline-flex w-fit items-center gap-3 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-primary"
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
                      className="inline-block rounded-sm py-0.5 text-sm text-white/75 transition-colors duration-150 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-primary"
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
