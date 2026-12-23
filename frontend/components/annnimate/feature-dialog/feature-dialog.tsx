import { useCallback, useEffect, useId, useRef, useState } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { CustomEase } from 'gsap/CustomEase'
import { ArrowUpRight, CheckCircle2, X, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

if (typeof window !== 'undefined') {
  gsap.registerPlugin(useGSAP, CustomEase)
  if (!gsap.parseEase('annnimate')) {
    CustomEase.create('annnimate', 'M0,0 C0.3,0.9 0.1,1 1,1')
  }
  if (!gsap.parseEase('annnimateInOut')) {
    CustomEase.create('annnimateInOut', 'M0,0 C0.7,0 0.16,1 1,1')
  }
}

export interface FeatureDialogProps {
  label: string
  title: string
  summary: string
  icon: LucideIcon
  details: readonly string[]
  note?: string
  className?: string
}

export default function FeatureDialog({
  label,
  title,
  summary,
  icon: Icon,
  details,
  note,
  className,
}: FeatureDialogProps) {
  const titleId = useId()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const closeBtnRef = useRef<HTMLButtonElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const close = useCallback(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced || !panelRef.current || !backdropRef.current) {
      setOpen(false)
      triggerRef.current?.focus()
      return
    }
    const tl = gsap.timeline({
      onComplete: () => {
        setOpen(false)
        triggerRef.current?.focus()
      },
    })
    tl.to(panelRef.current, { y: 40, opacity: 0, duration: 0.22, ease: 'annnimateInOut' }, 0)
    tl.to(backdropRef.current, { opacity: 0, duration: 0.2, ease: 'power2.out' }, 0)
  }, [])

  useGSAP(
    () => {
      if (!open || !panelRef.current || !backdropRef.current) return
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (reduced) {
        gsap.set(backdropRef.current, { opacity: 1 })
        gsap.set(panelRef.current, { y: 0, opacity: 1 })
        closeBtnRef.current?.focus()
        return
      }
      gsap.fromTo(
        backdropRef.current,
        { opacity: 0 },
        { opacity: 1, duration: 0.24, ease: 'power2.out' },
      )
      gsap.fromTo(
        panelRef.current,
        { y: 64, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.42,
          ease: 'annnimate',
          onComplete: () => closeBtnRef.current?.focus(),
        },
      )
    },
    { scope: containerRef, dependencies: [open] },
  )

  useEffect(() => {
    if (!open) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, close])

  return (
    <div ref={containerRef} className={cn('h-full', className)}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        className="group flex h-full w-full flex-col justify-between rounded-2xl border border-border bg-card p-6 text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="flex size-10 items-center justify-center rounded-xl bg-secondary text-primary">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <ArrowUpRight
              className="size-4 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary"
              aria-hidden="true"
            />
          </div>
          <p className="mt-4 text-xs font-semibold text-primary">{label}</p>
          <h3 className="mt-1 text-lg font-semibold text-foreground">{title}</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{summary}</p>
        </div>

        <span className="mt-5 text-xs font-semibold text-foreground underline-offset-4 group-hover:text-primary group-hover:underline">
          Inspect details
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="fixed inset-0 z-[var(--z-modal)] flex items-end justify-center p-4 sm:items-center"
        >
          <div
            ref={backdropRef}
            onClick={close}
            className="absolute inset-0 bg-foreground/35 backdrop-blur-[4px]"
            aria-hidden="true"
          />
          <div
            ref={panelRef}
            className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
          >
            <div className="h-1 bg-primary" />
            <div className="p-6 sm:p-8">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-xs font-semibold text-primary">{label}</p>
                    <h2 id={titleId} className="mt-0.5 text-xl font-semibold text-foreground">
                      {title}
                    </h2>
                  </div>
                </div>
                <Button
                  ref={closeBtnRef}
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={close}
                  aria-label={`Close ${title} details`}
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </div>

              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{summary}</p>

              <ul className="mt-5 space-y-2.5 border-t border-border pt-5">
                {details.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-foreground">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              {note && (
                <p className="mt-5 rounded-xl border border-border bg-background p-3.5 text-xs leading-relaxed text-muted-foreground">
                  {note}
                </p>
              )}

              <div className="mt-6 flex justify-end">
                <Button type="button" variant="outline" onClick={close}>
                  Close
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
