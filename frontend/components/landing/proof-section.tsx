'use client'

import { useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Briefcase, ChevronLeft, ChevronRight, Quote, User } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { LANDING_MOTION } from './motion'
import { TESTIMONIALS } from '@/lib/testimonials'

const EXAMPLE_SCENARIOS = [
  {
    id: 'client-scenario',
    label: 'Example scenario · Client',
    icon: User,
    title: 'Turning a brief chat note into a clear scope before hiring',
    body: 'A clinic owner wants an online appointment portal and writes a two-sentence message. BriefReady flags missing details—doctor schedules, reminder channel, cancellation rules—and turns them into a structured brief the owner can review before sending proposals.',
  },
  {
    id: 'freelancer-scenario',
    label: 'Example scenario · Freelancer',
    icon: Briefcase,
    title: 'Quoting against confirmed requirements instead of guesses',
    body: 'A developer receives a project request for a custom storefront. Instead of guessing whether tax invoices or multi-variant stock are in scope, they inspect the confirmed requirements, ask focused counter-questions, and sign an agreement tied to the agreed milestones.',
  },
] as const

export function ProofSection() {
  const prefersReducedMotion = useReducedMotion()
  const [index, setIndex] = useState(0)
  const [direction, setDirection] = useState<1 | -1>(1)

  if (TESTIMONIALS.length === 0) {
    return (
      <section id="scenarios" className="scroll-mt-20 bg-card py-20">
        <div className="mx-auto max-w-6xl px-5 md:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-semibold text-balance md:text-4xl">
              Example scenarios
            </h2>
            <p className="mt-3 text-muted-foreground text-pretty">
              Illustrative workflows showing how clients and freelancers use BriefReady. Not customer testimonials or measured results.
            </p>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-2">
            {EXAMPLE_SCENARIOS.map((scenario) => {
              const Icon = scenario.icon
              return (
                <Card key={scenario.id} className="border-border bg-background">
                  <CardHeader className="gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex size-10 items-center justify-center rounded-xl bg-secondary text-primary">
                        <Icon className="size-5" aria-hidden="true" />
                      </span>
                      <Badge variant="secondary">{scenario.label}</Badge>
                    </div>
                    <CardTitle className="text-lg font-semibold leading-snug">
                      {scenario.title}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {scenario.body}
                    </p>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </div>
      </section>
    )
  }

  const current = TESTIMONIALS[index % TESTIMONIALS.length]
  const goPrev = () => {
    setDirection(-1)
    setIndex((i) => (i - 1 + TESTIMONIALS.length) % TESTIMONIALS.length)
  }
  const goNext = () => {
    setDirection(1)
    setIndex((i) => (i + 1) % TESTIMONIALS.length)
  }
  const initials = current.name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] ?? '')
    .join('')
    .toUpperCase()

  return (
    <section id="testimonials" className="scroll-mt-20 bg-card py-20">
      <div className="mx-auto max-w-4xl px-5 md:px-8">
        <div className="rounded-2xl border border-border bg-background p-6 sm:p-10">
          <Quote className="size-8 text-primary" aria-hidden="true" />

          <AnimatePresence mode="wait">
            <motion.blockquote
              key={current.name}
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -20 }}
              transition={prefersReducedMotion ? { duration: 0 } : { duration: LANDING_MOTION.base, ease: LANDING_MOTION.ease }}
              className="mt-5 text-xl leading-relaxed font-medium text-foreground sm:text-2xl"
            >
              “{current.quote}”
            </motion.blockquote>
          </AnimatePresence>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6">
            <div className="flex items-center gap-3">
              <Avatar>
                {current.avatarUrl && <AvatarImage src={current.avatarUrl} alt={current.name} />}
                <AvatarFallback>{initials}</AvatarFallback>
              </Avatar>
              <div>
                <p className="font-semibold text-foreground">{current.name}</p>
                <p className="text-xs text-muted-foreground">{current.role}</p>
              </div>
            </div>

            {TESTIMONIALS.length > 1 && (
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="icon-sm" onClick={goPrev} aria-label="Previous testimonial">
                  <ChevronLeft className="size-4" aria-hidden="true" />
                </Button>
                <span className="tabular-nums text-xs text-muted-foreground">
                  {(index % TESTIMONIALS.length) + 1} / {TESTIMONIALS.length}
                </span>
                <Button type="button" variant="outline" size="icon-sm" onClick={goNext} aria-label="Next testimonial">
                  <ChevronRight className="size-4" aria-hidden="true" />
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
