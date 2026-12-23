import { useRef, useState } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { cn } from '@/lib/utils'
import './process-rail.css'

if (typeof window !== 'undefined') {
  gsap.registerPlugin(useGSAP, ScrollTrigger)
}

export interface ProcessRailStep {
  num: string
  title: string
  text: string
  image: string
  alt: string
}

export interface ProcessRailProps {
  steps: readonly ProcessRailStep[]
  className?: string
  sticky?: boolean
}

export default function ProcessRail({
  steps,
  className,
  sticky = true,
}: ProcessRailProps) {
  const trackRef = useRef<HTMLElement>(null)
  const lineFillRef = useRef<HTMLDivElement>(null)
  const beadRef = useRef<HTMLDivElement>(null)
  const [activeIndex, setActiveIndex] = useState(0)

  useGSAP(
    () => {
      const track = trackRef.current
      const lineFill = lineFillRef.current
      const bead = beadRef.current
      if (!track || !lineFill || !bead) return

      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (reduced) {
        gsap.set(lineFill, { scaleX: 1 })
        gsap.set(bead, { left: '100%' })
        setActiveIndex(steps.length - 1)
        return
      }

      gsap.set(lineFill, { scaleX: 0 })
      gsap.set(bead, { left: '0%' })

      const isDesktopSticky = sticky && window.innerWidth >= 1024 && window.innerHeight >= 640

      const tween = gsap.to(
        { p: 0 },
        {
          p: 1,
          ease: 'none',
          scrollTrigger: {
            trigger: track,
            start: isDesktopSticky ? 'top top' : 'top 80%',
            end: isDesktopSticky ? 'bottom bottom' : 'bottom 60%',
            scrub: 0.45,
            onUpdate: (self) => {
              const progress = self.progress
              gsap.set(lineFill, { scaleX: progress })
              gsap.set(bead, { left: `${(progress * 100).toFixed(2)}%` })
              const next = Math.min(
                steps.length - 1,
                Math.max(0, Math.floor(progress * steps.length)),
              )
              setActiveIndex((prev) => (prev === next ? prev : next))
            },
          },
        },
      )

      return () => {
        tween.scrollTrigger?.kill()
        tween.kill()
      }
    },
    { scope: trackRef, dependencies: [steps.length, sticky] },
  )

  const scrollToStep = (idx: number) => {
    setActiveIndex(idx)
    const track = trackRef.current
    if (!track || window.innerWidth < 1024 || window.innerHeight < 640) return
    const scrollable = Math.max(1, track.offsetHeight - window.innerHeight)
    const y = track.offsetTop + (idx / Math.max(1, steps.length - 1)) * scrollable
    window.scrollTo({
      top: y,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }

  return (
    <section
      ref={trackRef}
      id="process"
      aria-labelledby="process-rail-heading"
      className={cn('br-pr-track scroll-mt-20', sticky && 'br-pr-track--sticky', className)}
    >
      <div className="br-pr-stage">
        <div className="mx-auto w-full max-w-7xl px-5 md:px-8">
          <div className="mb-10 max-w-2xl">
            <h2 id="process-rail-heading" className="text-3xl font-semibold text-foreground md:text-4xl">
              How it works
            </h2>
            <p className="mt-2 text-muted-foreground">
              Five steps from an unclear request to agreed, tracked delivery.
            </p>
          </div>

          <div className="br-pr-rail-wrap">
            <div className="br-pr-line-bg" aria-hidden="true" />
            <div ref={lineFillRef} className="br-pr-line-fill" aria-hidden="true" />
            <div ref={beadRef} className="br-pr-bead" aria-hidden="true" />

            <ol className="relative grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-5 lg:gap-4">
              {steps.map((step, idx) => {
                const isActive = idx === activeIndex
                const isVisited = idx <= activeIndex
                return (
                  <li
                    key={step.num}
                    className={cn(
                      'flex flex-col transition-opacity duration-200',
                      isVisited ? 'opacity-100' : 'opacity-65 lg:opacity-50',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => scrollToStep(idx)}
                      aria-current={isActive ? 'step' : undefined}
                      className="flex flex-col items-start text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
                    >
                      <span
                        className={cn(
                          'tabular-nums relative z-10 flex size-10 items-center justify-center rounded-full border text-xs font-semibold transition-colors',
                          isActive
                            ? 'border-primary bg-primary text-primary-foreground'
                            : isVisited
                              ? 'border-primary bg-secondary text-primary'
                              : 'border-border bg-card text-muted-foreground',
                        )}
                      >
                        {step.num}
                      </span>

                      <div className="mt-4 w-full overflow-hidden rounded-xl border border-border bg-background p-3">
                        <img
                          src={step.image}
                          alt={step.alt}
                          width={240}
                          height={150}
                          loading="lazy"
                          className="h-auto w-full object-contain"
                        />
                      </div>

                      <h3 className="mt-3 text-[15px] font-semibold text-foreground">
                        {step.title}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {step.text}
                      </p>
                    </button>
                  </li>
                )
              })}
            </ol>
          </div>
        </div>
      </div>
    </section>
  )
}
