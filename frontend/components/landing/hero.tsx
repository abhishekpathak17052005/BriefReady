'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Link } from '@/components/navigation/link'
import { Menu, Pause, Play, RotateCcw } from 'lucide-react'
import { Logo } from '@/components/brand/logo'
import TextReveal from '@/components/annnimate/text-reveal/text-reveal'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { EASE_OUT } from '@/components/motion/primitives'
import { cn } from '@/lib/utils'
import { Mascot } from './mascot/mascot'
import { ScopeCard } from './mascot/scope-card'
import { SCOPE_STEPS, useScopeStory } from './mascot/scope-story'
import { useGaze } from './mascot/use-gaze'

const NAV = [
  { href: '/#features', label: 'Features' },
  { href: '/#process', label: 'How it works' },
  { href: '/#scenarios', label: 'Scenarios' },
  { href: '/#faq', label: 'FAQ' },
]

export function LandingNav() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [activeNav, setActiveNav] = useState<string>('/#features')
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const ids = ['features', 'process', 'scenarios', 'faq']
    const sections = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el))
    if (!sections.length) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting)
        if (visible?.target.id) {
          setActiveNav(`/#${visible.target.id}`)
        }
      },
      { rootMargin: '-35% 0px -55% 0px' },
    )
    sections.forEach((section) => observer.observe(section))
    return () => observer.disconnect()
  }, [])

  return (
    <header
      className={cn(
        'sticky top-0 z-40 transition-colors duration-200',
        scrolled
          ? 'glass-chrome border-b border-border/80'
          : 'border-b border-transparent bg-background/80',
      )}
    >
      <div className="relative mx-auto flex h-16 max-w-7xl items-center justify-between gap-1 px-3 sm:gap-6 sm:px-5 md:px-8">
        <Link href="/" aria-label="BriefReady home">
          <Logo subtitle={false} />
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-8 text-sm font-medium text-foreground/80 lg:flex">
          {NAV.map((n) => {
            const isActive = activeNav === n.href
            return (
              <Link
                key={n.href}
                href={n.href}
                onClick={() => setActiveNav(n.href)}
                className={cn(
                  'relative py-2 transition-colors hover:text-primary',
                  isActive && 'text-primary',
                )}
              >
                {n.label}
                {isActive && (
                  <motion.span
                    layoutId="landing-nav-underline"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-primary"
                  />
                )}
              </Link>
            )
          })}
        </nav>
        <div className="flex shrink-0 items-center gap-1 sm:gap-3">
          <Link href="/sign-in" className="inline-flex min-h-11 items-center px-1.5 text-xs font-semibold text-foreground/80 transition-colors hover:text-primary sm:text-sm">
            Sign in
          </Link>
          <div className="hidden sm:block">
            <Link href="/dashboard/new" className={cn(buttonVariants({ variant: 'default', size: 'sm' }), 'rounded-full px-4')}>
              Start a brief
            </Link>
          </div>
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger
              aria-label="Open menu"
              className={cn(buttonVariants({ variant: 'ghost', size: 'icon' }), 'lg:hidden')}
            >
              <Menu className="size-5" aria-hidden="true" />
            </SheetTrigger>
            <SheetContent side="right" className="w-[min(20rem,88vw)]">
              <SheetHeader>
                <SheetTitle>Navigation</SheetTitle>
              </SheetHeader>
              <nav aria-label="Mobile main navigation" className="mt-4 flex flex-col gap-1 px-4">
                {NAV.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => {
                      setActiveNav(item.href)
                      setMobileOpen(false)
                    }}
                    className="flex min-h-11 items-center rounded-lg px-3 text-[15px] font-medium text-foreground hover:bg-secondary"
                  >
                    {item.label}
                  </Link>
                ))}
                <Link
                  href="/dashboard/new"
                  onClick={() => setMobileOpen(false)}
                  className={cn(buttonVariants({ variant: 'default' }), 'mt-3 w-full justify-center')}
                >
                  Start a brief
                </Link>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  )
}

export function Hero() {
  const stageRef = useRef<HTMLDivElement>(null)
  const prefersReducedMotion = useReducedMotion()
  const [state, dispatch] = useScopeStory()

  const activeStep = SCOPE_STEPS[state.stepIndex] ?? SCOPE_STEPS[0]
  const allConfirmed = activeStep.rows.every((row) => row.status === 'confirmed')

  const handleInViewChange = useCallback(
    (inView: boolean) => {
      dispatch({ type: 'SET_IN_VIEW', inView })
    },
    [dispatch]
  )

  const { clientRefs, freelancerRefs } = useGaze({
    containerRef: stageRef,
    activeSpeaker: activeStep.speaker,
    onInViewChange: handleInViewChange,
  })

  useEffect(() => {
    const onVisibilityChange = () => {
      dispatch({ type: 'SET_DOCUMENT_HIDDEN', hidden: document.hidden })
    }
    onVisibilityChange()
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [dispatch])

  useEffect(() => {
    if (
      prefersReducedMotion ||
      !state.isPlaying ||
      !state.isInView ||
      state.isPausedByHoverOrFocus ||
      state.isDocumentHidden
    ) {
      return
    }
    const timer = window.setInterval(() => {
      dispatch({ type: 'TICK' })
    }, 2200)
    return () => window.clearInterval(timer)
  }, [
    dispatch,
    prefersReducedMotion,
    state.isDocumentHidden,
    state.isInView,
    state.isPausedByHoverOrFocus,
    state.isPlaying,
  ])

  return (
    <section className="relative overflow-hidden bg-background">
      {/* Perspective-room grid backdrop in --primary at 7% opacity, faded behind text */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{
          maskImage:
            'radial-gradient(ellipse 85% 68% at 50% 62%, rgba(0,0,0,0.95) 28%, rgba(0,0,0,0.18) 68%, transparent 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 85% 68% at 50% 62%, rgba(0,0,0,0.95) 28%, rgba(0,0,0,0.18) 68%, transparent 100%)',
        }}
      >
        <div
          className="absolute inset-x-[-15%] top-[18%] bottom-[-12%] opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(to right, var(--primary) 1px, transparent 1px), linear-gradient(to bottom, var(--primary) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
            transform: 'perspective(820px) rotateX(48deg)',
            transformOrigin: 'center top',
          }}
        />
      </div>

      <div className="relative mx-auto max-w-7xl px-4 pt-10 pb-10 sm:px-5 sm:pt-14 sm:pb-14 md:px-8 lg:pt-16">
        {/* Quiet, high-legibility headline & actions */}
        <div className="mx-auto flex max-w-2xl flex-col items-center text-center">
          <TextReveal type="words" duration={0.6} stagger={0.04} start="top 95%">
            <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-5xl lg:text-[3.25rem] lg:leading-[1.08]">
              Turn messy client requests into clear project briefs
            </h1>
          </TextReveal>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            Paste a rough message or call note. BriefReady surfaces gaps, guides clarification, and builds an evidence-backed scope both sides agree on.
          </p>

          <div className="mt-7 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row">
            <motion.div
              animate={
                allConfirmed && !prefersReducedMotion
                  ? { scale: [1, 1.035, 1] }
                  : { scale: 1 }
              }
              transition={{ duration: 0.45, ease: EASE_OUT }}
              className="w-full sm:w-auto"
            >
              <Link
                href="/dashboard/new"
                className={cn(buttonVariants({ variant: 'default', size: 'lg' }), 'w-full rounded-full px-6 sm:w-auto')}
              >
                Generate a free brief
              </Link>
            </motion.div>

            <Link
              href="/dashboard"
              className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'w-full rounded-full px-6 sm:w-auto')}
            >
              Explore the workspace
            </Link>
          </div>
        </div>

        {/* Interactive Client – Brief – Freelancer Stage */}
        <div
          ref={stageRef}
          onMouseEnter={() => dispatch({ type: 'SET_HOVER_FOCUS', active: true })}
          onMouseLeave={() => dispatch({ type: 'SET_HOVER_FOCUS', active: false })}
          onFocusCapture={() => dispatch({ type: 'SET_HOVER_FOCUS', active: true })}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              dispatch({ type: 'SET_HOVER_FOCUS', active: false })
            }
          }}
          className="mt-10 sm:mt-12"
        >
          {/* Live speech caption for mobile/tablet + polite screen-reader announcement only on user interaction */}
          <div
            aria-live={state.userInteracted ? 'polite' : 'off'}
            className="mx-auto mb-4 max-w-xl lg:sr-only"
          >
            <div className="glass-panel rounded-2xl border px-4 py-3 text-sm text-foreground">
              <span className="font-semibold text-primary">
                {activeStep.speaker === 'client' ? 'Client: ' : 'Freelancer: '}
              </span>
              {activeStep.line}
            </div>
          </div>

          <div className="grid grid-cols-2 items-end gap-4 sm:gap-6 lg:grid-cols-[minmax(0,250px)_minmax(0,1fr)_minmax(0,250px)] lg:gap-8">
            {/* Client (left) */}
            <div className="order-2 flex flex-col items-center lg:order-1 lg:items-start">
              <div className="hidden min-h-[84px] w-full items-end pb-3 lg:flex">
                <AnimatePresence mode="wait">
                  {activeStep.speaker === 'client' && (
                    <motion.div
                      key={`client-bubble-${activeStep.index}`}
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.98 }}
                      transition={{ duration: 0.24, ease: EASE_OUT }}
                      className="glass-panel relative rounded-2xl rounded-bl-sm border px-4 py-3 text-xs leading-relaxed text-foreground shadow-sm"
                    >
                      {activeStep.line}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              <div className="w-[140px] sm:w-[190px] lg:w-full">
                <Mascot
                  variant="client"
                  rigRefs={clientRefs}
                  isSpeaking={activeStep.speaker === 'client'}
                  onSpeak={() => dispatch({ type: 'ADVANCE_BY_SPEAKER', speaker: 'client' })}
                />
              </div>
            </div>

            {/* Center requirement card */}
            <div className="order-1 col-span-2 mx-auto w-full max-w-lg lg:order-2 lg:col-span-1 lg:self-center">
              <ScopeCard
                rows={activeStep.rows}
                highlightRowId={activeStep.highlightRowId}
                speaker={activeStep.speaker}
                stepIndex={activeStep.index}
                allConfirmed={allConfirmed}
              />
            </div>

            {/* Freelancer (right) */}
            <div className="order-3 flex flex-col items-center lg:items-end">
              <div className="hidden min-h-[84px] w-full items-end justify-end pb-3 lg:flex">
                <AnimatePresence mode="wait">
                  {activeStep.speaker === 'freelancer' && (
                    <motion.div
                      key={`freelancer-bubble-${activeStep.index}`}
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.98 }}
                      transition={{ duration: 0.24, ease: EASE_OUT }}
                      className="glass-panel relative rounded-2xl rounded-br-sm border px-4 py-3 text-xs leading-relaxed text-foreground shadow-sm"
                    >
                      {activeStep.line}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              <div className="w-[140px] sm:w-[190px] lg:w-full">
                <Mascot
                  variant="freelancer"
                  rigRefs={freelancerRefs}
                  isSpeaking={activeStep.speaker === 'freelancer'}
                  onSpeak={() => dispatch({ type: 'ADVANCE_BY_SPEAKER', speaker: 'freelancer' })}
                />
              </div>
            </div>
          </div>

          {/* Story playback controls */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
            <Button
              variant="outline"
              size="sm"
              onClick={() => dispatch({ type: 'TOGGLE_PLAY' })}
              className="rounded-full"
            >
              {state.isPlaying ? (
                <>
                  <Pause className="size-3.5" aria-hidden="true" />
                  Pause story
                </>
              ) : (
                <>
                  <Play className="size-3.5" aria-hidden="true" />
                  Play story
                </>
              )}
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => dispatch({ type: 'REPLAY' })}
              className="rounded-full"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Replay
            </Button>

            <span className="px-2">
              Click either character to step through the conversation
            </span>
          </div>
        </div>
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
