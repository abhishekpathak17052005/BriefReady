'use client'

import { motion } from 'framer-motion'
import Image from '@/components/ui/image'
import { Link } from '@/components/navigation/link'
import {
  ArrowRight,
  Check,
  ClipboardCopy,
  FileSearch,
  ListChecks,
  MessageSquareText,
  PenLine,
  Quote,
  ScanSearch,
  Send,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { LogoMark } from '@/components/brand/logo'
import {
  AnimatedCounter,
  EASE_OUT,
  ScrollReveal,
  staggerContainer,
  staggerItem,
} from '@/components/motion/primitives'
import { cn } from '@/lib/utils'
import { ResultsChart } from './results-chart'

function SectionHead({ eyebrow, title, body }: { eyebrow: string; title: string; body?: string }) {
  return (
    <ScrollReveal className="mx-auto flex max-w-2xl flex-col items-center gap-3 text-center">
      <span className="text-xs font-semibold tracking-widest text-brand uppercase">{eyebrow}</span>
      <h2 className="text-3xl font-bold tracking-tight text-balance md:text-4xl">{title}</h2>
      {body && <p className="leading-relaxed text-muted-foreground text-pretty">{body}</p>}
    </ScrollReveal>
  )
}

const FEATURES = [
  { icon: FileSearch, title: 'Evidence-backed scope', body: 'Every confirmed requirement links to the exact sentence the client wrote.' },
  { icon: ScanSearch, title: 'Gap detection', body: 'Missing decisions like budget, platforms, or content ownership are flagged automatically.' },
  { icon: MessageSquareText, title: 'Clarification questions', body: 'Vague words like “modern” or “fast” become specific questions to answer.' },
  { icon: ListChecks, title: 'Deliverable checklist', body: 'Requirements turn into a trackable list your team can tick off.' },
  { icon: Users, title: 'Client & freelancer views', body: 'Switch roles to submit and approve, or to audit and build.' },
  { icon: ClipboardCopy, title: 'Copy-ready briefs', body: 'Export a clean Markdown brief to paste into any tool or proposal.' },
]

export function Features() {
  return (
    <section id="features" className="scroll-mt-20 bg-background py-20">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHead eyebrow="Features" title="Everything you need to scope with confidence" body="From first message to signed-off brief, without guessing what the client meant." />
        <motion.div
          variants={staggerContainer}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.15 }}
          className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {FEATURES.map((f) => (
            <motion.article
              key={f.title}
              variants={staggerItem}
              whileHover={{ y: -5, transition: { duration: 0.2, ease: EASE_OUT } }}
              className="glass-panel group rounded-2xl border p-6 transition-shadow hover:border-brand/40 hover:shadow-lg"
            >
              <span className="flex size-12 items-center justify-center rounded-xl bg-secondary text-primary transition-all duration-200 group-hover:scale-105 group-hover:bg-primary group-hover:text-primary-foreground">
                <f.icon className="size-6" aria-hidden="true" />
              </span>
              <h3 className="mt-5 text-lg font-semibold">{f.title}</h3>
              <p className="mt-2 leading-relaxed text-muted-foreground">{f.body}</p>
            </motion.article>
          ))}
        </motion.div>
      </div>
    </section>
  )
}

export function ResultsBand() {
  return (
    <section id="results" className="scroll-mt-20 bg-background pb-20">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <ScrollReveal className="grid gap-10 overflow-hidden rounded-3xl bg-primary p-8 text-primary-foreground md:p-12 lg:grid-cols-2 lg:items-center">
          <div className="flex flex-col gap-6">
            <h2 className="text-3xl font-bold tracking-tight text-balance md:text-4xl">
              Clarity that climbs with <span className="text-chart-4">every step</span>
            </h2>
            <p className="max-w-md leading-relaxed text-primary-foreground/80">
              Average clarity score across demo briefs, from the client&apos;s raw message to final approval.
            </p>
            <dl className="grid grid-cols-2 gap-6">
              <div className="border-l-2 border-chart-4/50 pl-4">
                <dt className="text-sm text-primary-foreground/70">Fewer scope revisions</dt>
                <dd className="text-3xl font-bold"><AnimatedCounter value={3} suffix="×" /></dd>
              </div>
              <div className="border-l-2 border-chart-4/50 pl-4">
                <dt className="text-sm text-primary-foreground/70">Avg. clarity at approval</dt>
                <dd className="text-3xl font-bold"><AnimatedCounter value={96} /></dd>
              </div>
              <div className="border-l-2 border-chart-4/50 pl-4">
                <dt className="text-sm text-primary-foreground/70">Quotes traced to source</dt>
                <dd className="text-3xl font-bold"><AnimatedCounter value={100} suffix="%" /></dd>
              </div>
              <div className="border-l-2 border-chart-4/50 pl-4">
                <dt className="text-sm text-primary-foreground/70">From request to brief</dt>
                <dd className="text-3xl font-bold">&lt; 1 min</dd>
              </div>
            </dl>
          </div>
          <div className="rounded-2xl bg-primary-foreground/5 p-4 ring-1 ring-primary-foreground/10">
            <ResultsChart />
          </div>
        </ScrollReveal>
      </div>
    </section>
  )
}

const STEPS = [
  { icon: PenLine, title: 'Describe', body: 'Paste or type the client’s request in plain language.' },
  { icon: ScanSearch, title: 'Analyze', body: 'BriefReady sorts requirements into confirmed, unclear, and missing.' },
  { icon: Send, title: 'Clarify', body: 'Answer generated questions to close every gap.' },
  { icon: ShieldCheck, title: 'Approve', body: 'Sign off on the brief and share it with your builder.' },
]

export function Process() {
  return (
    <section id="process" className="scroll-mt-20 bg-card py-20">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHead eyebrow="Our process" title="A simple 4-step workflow" body="The same path every time, so nothing slips through between kickoff and delivery." />
        <motion.ol
          variants={staggerContainer}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.2 }}
          className="mt-14 grid gap-8 md:grid-cols-4"
        >
          {STEPS.map((s, i) => (
            <motion.li
              key={s.title}
              variants={staggerItem}
              whileHover={{ y: -4 }}
              className="relative flex flex-col items-center text-center"
            >
              {i < STEPS.length - 1 && (
                <span className="absolute top-8 left-[calc(50%+3rem)] hidden h-px w-[calc(100%-6rem)] border-t-2 border-dashed border-brand/30 md:block" aria-hidden="true" />
              )}
              <span className="relative flex size-16 items-center justify-center rounded-2xl bg-secondary text-primary transition-transform">
                <s.icon className="size-7" aria-hidden="true" />
                <span className="absolute -top-2 -left-2 flex size-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                  {i + 1}
                </span>
              </span>
              <h3 className="mt-5 text-lg font-semibold">{s.title}</h3>
              <p className="mt-2 max-w-56 leading-relaxed text-muted-foreground">{s.body}</p>
            </motion.li>
          ))}
        </motion.ol>
      </div>
    </section>
  )
}

export function Testimonial() {
  return (
    <section className="bg-card pb-20">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <ScrollReveal className="grid overflow-hidden rounded-3xl border bg-secondary lg:grid-cols-2">
          <Image
            src="/images/team-review.png"
            alt="A client and a freelancer reviewing a project brief together on a laptop"
            width={1200}
            height={800}
            className="h-full min-h-72 w-full object-cover"
          />
          <div className="flex flex-col justify-center gap-6 p-8 md:p-12">
            <Quote className="size-10 text-brand" aria-hidden="true" />
            <blockquote className="text-2xl leading-snug font-semibold text-balance">
              &ldquo;We used to discover missing requirements halfway through a build. Now the gaps show up before we quote.&rdquo;
            </blockquote>
            <div>
              <p className="font-semibold">Priya Menon</p>
              <p className="text-sm text-muted-foreground">Founder, Northline Studio</p>
            </div>
          </div>
        </ScrollReveal>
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
  return (
    <section id="pricing" className="scroll-mt-20 bg-background py-20">
      <div className="mx-auto max-w-6xl px-5 md:px-8">
        <SectionHead eyebrow="Pricing" title="Simple, transparent pricing" />
        <motion.div
          variants={staggerContainer}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.15 }}
          className="mt-14 grid gap-6 md:grid-cols-3 md:items-center"
        >
          {PLANS.map((p) => (
            <motion.article
              key={p.name}
              variants={staggerItem}
              whileHover={{ y: -5, transition: { duration: 0.2, ease: EASE_OUT } }}
              className={cn(
                'flex flex-col gap-6 rounded-2xl border p-7 transition-shadow',
                p.featured ? 'bg-primary text-primary-foreground shadow-xl md:py-10' : 'glass-panel hover:shadow-md',
              )}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">{p.name}</h3>
                {p.featured && <span className="rounded-full bg-card px-2.5 py-0.5 text-xs font-semibold text-primary">Popular</span>}
              </div>
              <p>
                <span className="text-4xl font-bold">{p.price}</span>
                <span className={cn('text-sm', p.featured ? 'text-primary-foreground/70' : 'text-muted-foreground')}> /mo</span>
              </p>
              <p className={cn('-mt-4 text-sm', p.featured ? 'text-primary-foreground/70' : 'text-muted-foreground')}>{p.note}</p>
              <ul className="flex flex-col gap-3 text-sm">
                {p.features.map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <Check className={cn('size-4', p.featured ? 'text-chart-4' : 'text-brand')} aria-hidden="true" /> {f}
                  </li>
                ))}
              </ul>
              <Link
                href="/dashboard/new"
                className={cn(
                  'mt-2 rounded-xl px-4 py-3 text-center font-semibold transition-transform active:scale-[0.98]',
                  p.featured ? 'bg-card text-primary hover:opacity-90' : 'border hover:bg-muted',
                )}
              >
                Get started
              </Link>
            </motion.article>
          ))}
        </motion.div>
      </div>
    </section>
  )
}

const FAQS = [
  { q: 'Does BriefReady invent requirements?', a: 'No. Confirmed and unclear requirements always quote the client’s own words. Anything not in the request is marked as missing, never filled in.' },
  { q: 'Who is it for — clients or freelancers?', a: 'Both. Clients describe and approve scope; freelancers audit requests and send clarification questions. Switch roles anytime.' },
  { q: 'Can I edit the generated brief?', a: 'Yes. Title, summary, answers, and deliverables are all editable inline, and you can copy the final brief as Markdown.' },
  { q: 'Where is my data stored?', a: 'In this demo, everything stays in your browser. Nothing is sent to a server.' },
  { q: 'What counts as an unclear requirement?', a: 'Subjective words like “modern”, “fast”, or “simple” that need a measurable definition before work starts.' },
  { q: 'Can I cancel anytime?', a: 'Yes. Plans are month-to-month and the Starter tier is free forever.' },
]

export function Faq() {
  return (
    <section id="faq" className="scroll-mt-20 bg-card py-20">
      <div className="mx-auto max-w-5xl px-5 md:px-8">
        <SectionHead eyebrow="FAQ" title="Frequently asked questions" />
        <motion.div
          variants={staggerContainer}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.15 }}
          className="mt-12 grid gap-4 md:grid-cols-2"
        >
          {FAQS.map((f) => (
            <motion.details
              key={f.q}
              variants={staggerItem}
              className="glass-panel group rounded-xl border p-5 transition-shadow open:shadow-sm"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
                {f.q}
                <span className="text-xl text-brand transition-transform group-open:rotate-45" aria-hidden="true">+</span>
              </summary>
              <p className="mt-3 leading-relaxed text-muted-foreground">{f.a}</p>
            </motion.details>
          ))}
        </motion.div>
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
      { label: 'Results', href: '/#results' },
      { label: 'Pricing', href: '/#pricing' },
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
      { label: 'FAQ', href: '/#faq' },
    ],
  },
] as const

export function CtaFooter() {
  const currentYear = new Date().getFullYear()

  return (
    <footer className="bg-primary text-primary-foreground">
      <div className="mx-auto max-w-7xl px-5 py-14 md:px-8 md:py-16">
        {/* A. CTA Banner */}
        <div className="flex flex-col gap-6 rounded-2xl border border-white/15 bg-white/10 p-6 sm:p-8 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl">
            <h2 className="text-2xl font-bold tracking-tight text-balance text-white sm:text-3xl">
              Ready to scope your next project?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-white/80 sm:text-base">
              Paste a client request and get a structured brief in seconds.
            </p>
          </div>
          <Link
            href="/dashboard/new"
            className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-full bg-white px-6 py-3.5 text-sm font-semibold text-primary shadow-sm transition-colors duration-150 hover:bg-secondary active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-primary sm:w-auto"
          >
            Generate a brief <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        {/* B. 4-Column Navigation Grid */}
        <div className="mt-12 grid gap-10 md:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div className="flex flex-col gap-3.5 lg:pr-8">
            <Link
              href="/"
              aria-label="BriefReady home"
              className="inline-flex w-fit items-center gap-3 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-primary"
            >
              <LogoMark tone="dark" className="h-9 w-11" />
              <span className="text-lg font-bold tracking-tight text-white">BriefReady</span>
            </Link>
            <p className="max-w-xs text-sm leading-relaxed text-white/75">
              Evidence-backed project scoping for clients and the people who build for them.
            </p>
          </div>

          {FOOTER_COLUMNS.map((column) => (
            <nav key={column.heading} aria-label={column.heading}>
              <h3 className="text-sm font-semibold tracking-wide text-white">{column.heading}</h3>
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

        {/* C. Copyright Row */}
        <div className="mt-12 border-t border-white/15 pt-6">
          <p className="text-sm text-white/65">
            &copy; {currentYear} BriefReady. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  )
}
