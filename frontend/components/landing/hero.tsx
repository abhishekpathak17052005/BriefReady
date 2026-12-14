'use client'

import { useRef } from 'react'
import { motion } from 'framer-motion'
import Image from '@/components/ui/image'
import { Link } from '@/components/navigation/link'
import { ArrowRight, CheckCircle2, Menu, Play, Quote, TrendingUp } from 'lucide-react'
import { Logo } from '@/components/brand/logo'
import { AnimatedCounter, EASE_OUT, Tilt3DStage } from '@/components/motion/primitives'

const NAV = [
  { href: '/#features', label: 'Features' },
  { href: '/#process', label: 'How it works' },
  { href: '/#results', label: 'Results' },
  { href: '/#pricing', label: 'Pricing' },
  { href: '/#faq', label: 'FAQ' },
]

export function LandingNav() {
  const mobileMenu = useRef<HTMLDetailsElement>(null)

  return (
    <motion.header
      initial={{ y: -12, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.35, ease: EASE_OUT }}
      className="glass-chrome sticky top-0 z-40 border-b border-border/60"
    >
      <div className="relative mx-auto flex h-16 max-w-7xl items-center justify-between gap-1 px-3 sm:gap-6 sm:px-5 md:px-8">
        <Link href="/" aria-label="BriefReady home">
          <Logo subtitle={false} />
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-8 text-sm font-medium text-foreground/80 lg:flex">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="transition-colors hover:text-primary">{n.label}</Link>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-1 sm:gap-3">
          <Link href="/sign-in" className="inline-flex min-h-11 items-center px-1.5 text-xs font-semibold text-foreground/80 transition-colors hover:text-primary sm:text-sm">
            Sign in
          </Link>
          <motion.div className="hidden sm:block" whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}>
            <Link href="/dashboard/new" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-95">
              Start a brief <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </motion.div>
          <details ref={mobileMenu} className="lg:hidden" onKeyDown={(event) => {
            if (event.key === 'Escape' && mobileMenu.current?.open) {
              mobileMenu.current.open = false
              mobileMenu.current.querySelector('summary')?.focus()
            }
          }}>
            <summary className="grid size-11 cursor-pointer list-none place-items-center rounded-lg hover:bg-muted [&::-webkit-details-marker]:hidden">
              <Menu className="size-5" aria-hidden="true" /><span className="sr-only">Menu</span>
            </summary>
            <nav aria-label="Mobile main navigation" className="br-popup-surface absolute inset-x-3 top-full mt-1 grid gap-1 p-2">
              {NAV.map((item) => (
                <Link key={item.href} href={item.href} onClick={() => { if (mobileMenu.current) mobileMenu.current.open = false }} className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium hover:bg-secondary">{item.label}</Link>
              ))}
              <Link href="/dashboard/new" className="flex min-h-11 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground sm:hidden">Start a brief <ArrowRight className="size-4" aria-hidden="true" /></Link>
            </nav>
          </details>
        </div>
      </div>
    </motion.header>
  )
}

export function Hero() {
  return (
    <section className="relative overflow-hidden bg-gradient-to-br from-background via-card to-secondary/50">
      <div className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-brand/12 blur-3xl" aria-hidden="true" />
      <div className="pointer-events-none absolute bottom-10 -left-24 size-80 rounded-full bg-primary/8 blur-3xl" aria-hidden="true" />
      <div className="relative mx-auto grid max-w-7xl items-center gap-9 px-4 pt-10 pb-12 sm:gap-12 sm:px-5 sm:pt-14 sm:pb-20 md:px-8 lg:grid-cols-2 lg:pt-20">
        <div className="flex flex-col gap-6">
          <motion.span
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: EASE_OUT }}
            className="w-fit rounded-full border border-brand/30 bg-secondary px-3 py-1 text-xs font-semibold tracking-wider text-primary uppercase"
          >
            AI scoping for clients &amp; freelancers
          </motion.span>
          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.06, ease: EASE_OUT }}
            className="text-[clamp(2.25rem,9vw,3rem)] leading-[1.05] font-bold tracking-tight text-balance md:text-6xl"
          >
            Turn vague ideas into briefs <span className="text-brand">you can build.</span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.12, ease: EASE_OUT }}
            className="max-w-lg text-base leading-relaxed text-muted-foreground text-pretty sm:text-lg"
          >
            BriefReady reads a client&apos;s request, separates what&apos;s confirmed from what&apos;s unclear or missing, and backs every requirement with the exact quote it came from.
          </motion.p>
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.18, ease: EASE_OUT }}
            className="grid gap-3 sm:flex sm:flex-wrap sm:items-center"
          >
            <motion.div whileHover={{ y: -2, scale: 1.02 }} whileTap={{ scale: 0.98 }}>
              <Link href="/dashboard/new" className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary px-6 py-3.5 text-base font-semibold text-primary-foreground shadow-md shadow-primary/20 hover:opacity-95 sm:w-auto">
                Generate a free brief <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </motion.div>
            <motion.div whileHover={{ y: -2 }} whileTap={{ scale: 0.98 }}>
              <Link href="/dashboard" className="inline-flex w-full items-center justify-center gap-2 rounded-full border bg-card px-6 py-3.5 text-base font-semibold transition-colors hover:bg-muted sm:w-auto">
                <Play className="size-4 fill-current text-brand" aria-hidden="true" /> Explore the workspace
              </Link>
            </motion.div>
          </motion.div>
          <motion.ul
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.45, delay: 0.25 }}
            className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-foreground/80"
          >
            {['No sign-up for the demo', 'Exact source quotes', 'Copy-ready output'].map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                <CheckCircle2 className="size-4 text-brand" aria-hidden="true" /> {t}
              </li>
            ))}
          </motion.ul>
        </div>

        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.55, delay: 0.14, ease: EASE_OUT }}
        >
          <Tilt3DStage maxRotate={9} className="relative">
            <div className="absolute inset-x-8 bottom-0 top-12 rounded-[2.5rem] bg-secondary" aria-hidden="true" />
            <div style={{ transform: 'translateZ(20px)' }}>
              <Image
                src="/images/hero-brief.png"
                alt="3D clipboard holding a project brief with green checkmarks and a magnifying glass"
                width={1408}
                height={768}
                priority
                className="relative w-full rounded-3xl shadow-sm"
              />
            </div>

            <div
              style={{ transform: 'translateZ(55px)' }}
              className="glass-panel absolute top-2 left-1 rounded-xl border p-2 shadow-lg sm:top-6 sm:left-0 sm:rounded-2xl sm:p-4 md:left-2"
            >
              <p className="text-lg font-bold tabular-nums sm:text-2xl">
                +<AnimatedCounter value={64} suffix="%" />
              </p>
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <TrendingUp className="size-3.5 text-brand" aria-hidden="true" /> Scope clarity
              </p>
            </div>

            <div
              style={{ transform: 'translateZ(75px)' }}
              className="glass-panel absolute right-1 bottom-1 max-w-[52%] rounded-xl border p-2 shadow-lg sm:right-0 sm:bottom-10 sm:max-w-56 sm:rounded-2xl sm:p-4 md:right-2"
            >
              <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                <Quote className="size-3.5" aria-hidden="true" /> Evidence
              </p>
              <p className="mt-1 text-sm leading-snug">&ldquo;pay online with a card&rdquo;</p>
              <p className="mt-2 inline-block rounded-md bg-secondary px-2 py-0.5 text-xs font-semibold text-primary">Confirmed</p>
            </div>

            <div
              style={{ transform: 'translateZ(65px)' }}
              className="glass-panel absolute -top-4 right-6 hidden rounded-2xl border p-4 shadow-lg md:block"
            >
              <p className="text-2xl font-bold tabular-nums">
                <AnimatedCounter value={3} />
              </p>
              <p className="text-xs text-muted-foreground">Questions found</p>
            </div>
          </Tilt3DStage>
        </motion.div>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.4 }}
        transition={{ duration: 0.45, ease: EASE_OUT }}
        className="mx-auto max-w-7xl px-5 pb-16 md:px-8"
      >
        <div className="glass-panel flex flex-col items-center gap-6 rounded-2xl border px-6 py-6 md:flex-row md:justify-between">
          <p className="text-sm font-semibold text-muted-foreground">Built for teams that scope work</p>
          <ul className="flex flex-wrap justify-center gap-x-10 gap-y-3 text-lg font-bold text-foreground/60">
            {['Freelancers', 'Design studios', 'Dev agencies', 'Product teams', 'Consultants'].map((t) => (
              <li key={t} className="transition-colors hover:text-primary">{t}</li>
            ))}
          </ul>
        </div>
      </motion.div>
    </section>
  )
}
