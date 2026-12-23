import { forwardRef, useImperativeHandle, useRef } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { cn } from '@/lib/utils'
import './elastic-divider.css'

if (typeof window !== 'undefined') {
  gsap.registerPlugin(useGSAP)
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

export interface ElasticDividerHandle {
  flick: (x?: number, strength?: number, direction?: number) => void
}

export interface ElasticDividerProps {
  className?: string
  color?: string
  weight?: number
  frequency?: number
  damping?: number
  sensitivity?: number
  maxAmplitude?: number
}

const ElasticDivider = forwardRef<ElasticDividerHandle, ElasticDividerProps>(
  function ElasticDivider(
    {
      className = '',
      color = 'var(--border)',
      weight: weightProp = 1,
      frequency: frequencyProp = 2.6,
      damping: dampingProp = 0.65,
      sensitivity: sensitivityProp = 0.9,
      maxAmplitude: maxAmplitudeProp = 26,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement>(null)
    const svgRef = useRef<SVGSVGElement>(null)
    const pathRef = useRef<SVGPathElement>(null)
    const flickFnRef = useRef<((x?: number, strength?: number, direction?: number) => void) | null>(null)

    useImperativeHandle(
      ref,
      () => ({
        flick: (x, strength, direction) => flickFnRef.current?.(x, strength, direction),
      }),
      [],
    )

    useGSAP(
      (_context, contextSafe) => {
        const container = containerRef.current
        const svg = svgRef.current
        const path = pathRef.current
        if (!container || !svg || !path) return

        const weight = clamp(weightProp, 0.25, 8)
        const frequency = clamp(frequencyProp, 0.1, 12)
        const damping = clamp(dampingProp, 0.05, 6)
        const sensitivity = Math.max(0, sensitivityProp)
        const maxAmplitude = Math.max(0, maxAmplitudeProp)

        const SPEED_TO_AMP = 0.012
        const AMP_MIN = 2.5
        const ATTACK_DUR = 0.08
        const RING_DUR = damping * 4.2
        const RING_EASE = `elastic.out(1, ${clamp(1 / (frequency * RING_DUR), 0.05, 1).toFixed(3)})`
        const FLICK_X_MIN = 0.12
        const TOUCH_REACH = 24
        const SWIPE_MIN = 14
        const SPEED_DT_MIN = 0.004

        const bend = { x: 0, y: 0 }
        let width = 0
        let midY = 0
        let isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        let liveTl: gsap.core.Timeline | null = null
        let prevX: number | null = null
        let prevY: number | null = null
        let prevT = 0
        let touchStart: { x: number; y: number } | null = null
        let touchDone = false

        const draw = () => {
          path.setAttribute(
            'd',
            `M0,${midY} Q${bend.x.toFixed(2)},${(midY + bend.y * 2).toFixed(2)} ${width},${midY}`,
          )
        }

        const measure = () => {
          width = container.clientWidth
          const height = container.clientHeight
          midY = Math.round(height / 2) + (Math.round(weight) % 2 ? 0.5 : 0)
          svg.setAttribute('viewBox', `0 0 ${Math.max(1, width)} ${Math.max(1, height)}`)
          bend.x = clamp(bend.x || width / 2, width * FLICK_X_MIN, width * (1 - FLICK_X_MIN))
          draw()
        }

        const buildFlick = (x: number, amp: number) => {
          const tl = gsap.timeline({ onUpdate: draw })
          if (isReduced) {
            tl.to(bend, { x, y: amp * 0.35, duration: ATTACK_DUR, ease: 'sine.out' }).to(bend, {
              y: 0,
              duration: 0.45,
              ease: 'expo.out',
            })
            return tl
          }
          tl.to(bend, { x, y: amp, duration: ATTACK_DUR, ease: 'sine.out' }).to(bend, {
            y: 0,
            duration: RING_DUR,
            ease: RING_EASE,
          })
          return tl
        }

        const runFlick = (x?: number, strength?: number, direction?: number) => {
          const at = clamp(x ?? width / 2, width * FLICK_X_MIN, width * (1 - FLICK_X_MIN))
          const amp = clamp((strength ?? 0.5) * maxAmplitude, 0, maxAmplitude) * ((direction ?? 1) < 0 ? -1 : 1)
          liveTl?.kill()
          liveTl = buildFlick(at, amp)
        }
        const flick = contextSafe ? contextSafe(runFlick) : runFlick
        flickFnRef.current = flick

        const onPointerMove = (e: PointerEvent) => {
          if (e.pointerType === 'touch') return
          const rect = container.getBoundingClientRect()
          const x = e.clientX - rect.left
          const y = e.clientY - rect.top
          const now = performance.now()
          if (prevX !== null && prevY !== null) {
            const dt = (now - prevT) / 1000
            if (dt >= SPEED_DT_MIN) {
              const crossed = (prevY - midY) * (y - midY) <= 0
              if (crossed && x >= 0 && x <= width) {
                const vy = (y - prevY) / dt
                const amp = clamp(Math.abs(vy) * SPEED_TO_AMP * sensitivity, 0, maxAmplitude)
                if (amp >= AMP_MIN) {
                  liveTl?.kill()
                  liveTl = buildFlick(
                    clamp(x, width * FLICK_X_MIN, width * (1 - FLICK_X_MIN)),
                    amp * (vy >= 0 ? 1 : -1),
                  )
                }
              }
            }
          }
          prevX = x
          prevY = y
          prevT = now
        }

        const onTouchStart = (e: TouchEvent) => {
          const t = e.touches[0]
          if (!t) return
          const rect = container.getBoundingClientRect()
          touchStart = { x: t.clientX - rect.left, y: t.clientY - rect.top }
          touchDone = false
        }

        const onTouchMove = (e: TouchEvent) => {
          if (touchDone || !touchStart) return
          const t = e.touches[0]
          if (!t) return
          const rect = container.getBoundingClientRect()
          const x = t.clientX - rect.left
          const y = t.clientY - rect.top
          if (Math.abs(y - midY) <= TOUCH_REACH && Math.abs(x - touchStart.x) >= SWIPE_MIN) {
            touchDone = true
            flick(clamp(x, width * FLICK_X_MIN, width * (1 - FLICK_X_MIN)), 0.55, 1)
          }
        }

        const onMotionChange = (e: MediaQueryListEvent) => {
          isReduced = e.matches
        }
        const motionMq = window.matchMedia('(prefers-reduced-motion: reduce)')
        motionMq.addEventListener('change', onMotionChange)

        const ro = new ResizeObserver(measure)
        ro.observe(container)
        measure()

        container.addEventListener('pointermove', onPointerMove, { passive: true })
        container.addEventListener('touchstart', onTouchStart, { passive: true })
        container.addEventListener('touchmove', onTouchMove, { passive: true })

        return () => {
          liveTl?.kill()
          ro.disconnect()
          motionMq.removeEventListener('change', onMotionChange)
          container.removeEventListener('pointermove', onPointerMove)
          container.removeEventListener('touchstart', onTouchStart)
          container.removeEventListener('touchmove', onTouchMove)
          flickFnRef.current = null
        }
      },
      { scope: containerRef, dependencies: [weightProp, frequencyProp, dampingProp, sensitivityProp, maxAmplitudeProp] },
    )

    return (
      <div
        ref={containerRef}
        aria-hidden="true"
        className={cn('eldv_divider mx-auto max-w-6xl px-5 md:px-8', className)}
      >
        <svg ref={svgRef} className="eldv_svg" preserveAspectRatio="none">
          <path ref={pathRef} className="eldv_path" stroke={color} strokeWidth={weightProp} />
        </svg>
      </div>
    )
  },
)

export default ElasticDivider
