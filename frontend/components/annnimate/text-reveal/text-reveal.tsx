import { useEffect, useRef, useState, type ReactNode } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'
import './text-reveal.css'

if (typeof window !== 'undefined') {
  gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText)
}

export interface TextRevealProps {
  className?: string
  children: ReactNode
  type?: 'lines' | 'words' | 'chars'
  start?: string
  end?: string
  scrub?: boolean | number
  duration?: number
  stagger?: number
  ease?: string
  yPercent?: number
  onComplete?: () => void
}

export default function TextReveal({
  className = '',
  children,
  type = 'words',
  start = 'top 88%',
  end = '',
  scrub = false,
  duration = 0.65,
  stagger = 0.045,
  ease = 'expo.out',
  yPercent = 105,
  onComplete,
}: TextRevealProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const splitRef = useRef<SplitText | null>(null)
  const [fontsLoaded, setFontsLoaded] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined' || !document.fonts?.ready) {
      setFontsLoaded(true)
      return
    }
    let mounted = true
    document.fonts.ready.then(() => {
      if (mounted) setFontsLoaded(true)
    })
    return () => {
      mounted = false
    }
  }, [])

  useGSAP(
    () => {
      if (!fontsLoaded || !textRef.current || !containerRef.current) return
      const el = textRef.current

      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        gsap.set(el, { autoAlpha: 1 })
        return
      }

      const typesToSplit =
        type === 'lines' ? 'lines' : type === 'words' ? 'lines,words' : 'lines,words,chars'

      const split = new SplitText(el, {
        type: typesToSplit,
        linesClass: 'split-line',
        wordsClass: 'split-word',
        charsClass: 'split-char',
      })
      splitRef.current = split

      const targets = split[type]
      gsap.set(targets, { yPercent, force3D: true, willChange: 'transform' })
      gsap.set(el, { autoAlpha: 1 })

      const scrubValue = scrub === true ? true : typeof scrub === 'number' ? scrub : false

      const tween = gsap.to(targets, {
        yPercent: 0,
        duration,
        stagger,
        ease,
        force3D: true,
        scrollTrigger: {
          trigger: containerRef.current,
          start,
          end: end || undefined,
          scrub: scrubValue,
          once: !scrubValue,
        },
        onComplete: () => {
          gsap.set(targets, { willChange: 'auto' })
          onComplete?.()
        },
      })

      return () => {
        tween.scrollTrigger?.kill()
        tween.kill()
        split.revert()
        splitRef.current = null
      }
    },
    {
      scope: containerRef,
      dependencies: [fontsLoaded, type, start, end, scrub, duration, stagger, ease, yPercent],
    },
  )

  return (
    <div ref={containerRef} className={className}>
      <div ref={textRef} data-anm-scroll-text-reveal>
        {children}
      </div>
    </div>
  )
}
