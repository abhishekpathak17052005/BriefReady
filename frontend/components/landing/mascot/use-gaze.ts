'use client'

import { useEffect, useRef } from 'react'
import { useReducedMotion } from 'framer-motion'
import { aim, approach, blink, pose, type BlinkState, type GazeTarget } from './gaze'
import type { SpeakerRole } from './scope-story'

export interface MascotRigRefs {
  root: SVGSVGElement | null
  head: SVGGElement | null
  eyes: SVGGElement | null
  leftLid: SVGGElement | null
  rightLid: SVGGElement | null
  brows: SVGGElement | null
  hair: SVGGElement | null
  body: SVGGElement | null
}

function createRigRefs(): MascotRigRefs {
  return {
    root: null,
    head: null,
    eyes: null,
    leftLid: null,
    rightLid: null,
    brows: null,
    hair: null,
    body: null,
  }
}

function applyRigTransforms(
  refs: MascotRigRefs,
  gaze: GazeTarget,
  blinkScaleY: number,
  swayOffset: number
) {
  const p = pose(gaze, swayOffset)
  if (refs.head) {
    refs.head.style.transform = `translate3d(${p.headX.toFixed(2)}px, ${p.headY.toFixed(2)}px, 0) rotate(${p.headRotate.toFixed(2)}deg)`
  }
  if (refs.eyes) {
    refs.eyes.style.transform = `translate3d(${p.eyeX.toFixed(2)}px, ${p.eyeY.toFixed(2)}px, 0)`
  }
  if (refs.brows) {
    refs.brows.style.transform = `translate3d(${(p.eyeX * 0.45).toFixed(2)}px, ${p.browY.toFixed(2)}px, 0)`
  }
  if (refs.hair) {
    refs.hair.style.transform = `translate3d(${p.hairX.toFixed(2)}px, ${p.hairY.toFixed(2)}px, 0)`
  }
  if (refs.body) {
    refs.body.style.transform = `translate3d(${p.bodyX.toFixed(2)}px, ${p.bodyY.toFixed(2)}px, 0)`
  }
  const lidTransform = `scaleY(${blinkScaleY.toFixed(3)})`
  if (refs.leftLid) refs.leftLid.style.transform = lidTransform
  if (refs.rightLid) refs.rightLid.style.transform = lidTransform
}

interface UseGazeOptions {
  containerRef: React.RefObject<HTMLElement | null>
  activeSpeaker: SpeakerRole
  onInViewChange?: (inView: boolean) => void
}

/**
 * Drives both client and freelancer SVG rigs from a single requestAnimationFrame loop
 * via direct DOM transforms (zero React re-renders per frame).
 */
export function useGaze({ containerRef, activeSpeaker, onInViewChange }: UseGazeOptions) {
  const prefersReducedMotion = useReducedMotion()
  const clientRefs = useRef<MascotRigRefs>(createRigRefs())
  const freelancerRefs = useRef<MascotRigRefs>(createRigRefs())
  const activeSpeakerRef = useRef<SpeakerRole>(activeSpeaker)
  activeSpeakerRef.current = activeSpeaker

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let inView = false
    let rafId = 0
    let lastFrameMs = performance.now()
    let lastPointerMoveMs = 0
    let hasPointer = false
    const pointer = { x: 0, y: 0 }

    const currentClient: GazeTarget = { x: 0.45, y: 0.05 }
    const currentFreelancer: GazeTarget = { x: -0.45, y: 0.05 }

    let clientBlink: BlinkState = {
      isBlinking: false,
      scaleY: 1,
      nextBlinkAt: lastFrameMs + 1800,
      blinkEndAt: 0,
    }
    let freelancerBlink: BlinkState = {
      isBlinking: false,
      scaleY: 1,
      nextBlinkAt: lastFrameMs + 2700,
      blinkEndAt: 0,
    }

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      pointer.x = event.clientX
      pointer.y = event.clientY
      hasPointer = true
      lastPointerMoveMs = performance.now()
    }

    const stopLoop = () => {
      if (rafId !== 0) {
        cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    const frame = (nowMs: number) => {
      if (!inView || document.hidden || prefersReducedMotion) {
        stopLoop()
        return
      }

      const dtSeconds = Math.min((nowMs - lastFrameMs) / 1000, 0.08)
      lastFrameMs = nowMs

      const isIdle = !hasPointer || nowMs - lastPointerMoveMs > 3500
      let targetClient: GazeTarget
      let targetFreelancer: GazeTarget

      if (isIdle) {
        const speakerBias = activeSpeakerRef.current === 'client' ? 0.08 : -0.08
        targetClient = { x: 0.62, y: 0.04 + speakerBias * 0.25 }
        targetFreelancer = { x: -0.62, y: 0.04 - speakerBias * 0.25 }
      } else {
        const cRect = clientRefs.current.root?.getBoundingClientRect()
        const fRect = freelancerRefs.current.root?.getBoundingClientRect()
        targetClient = cRect ? aim(cRect, pointer.x, pointer.y) : { x: 0.45, y: 0 }
        targetFreelancer = fRect ? aim(fRect, pointer.x, pointer.y) : { x: -0.45, y: 0 }
      }

      currentClient.x = approach(currentClient.x, targetClient.x, dtSeconds, 7.5)
      currentClient.y = approach(currentClient.y, targetClient.y, dtSeconds, 7.5)
      currentFreelancer.x = approach(currentFreelancer.x, targetFreelancer.x, dtSeconds, 7.5)
      currentFreelancer.y = approach(currentFreelancer.y, targetFreelancer.y, dtSeconds, 7.5)

      clientBlink = blink(clientBlink, nowMs, 1.1)
      freelancerBlink = blink(freelancerBlink, nowMs, 3.7)

      const swayClient = Math.sin(nowMs * 0.0014) * 0.5
      const swayFreelancer = Math.sin(nowMs * 0.0014 + 1.6) * 0.5

      applyRigTransforms(clientRefs.current, currentClient, clientBlink.scaleY, swayClient)
      applyRigTransforms(
        freelancerRefs.current,
        currentFreelancer,
        freelancerBlink.scaleY,
        swayFreelancer
      )

      rafId = requestAnimationFrame(frame)
    }

    const startLoop = () => {
      if (prefersReducedMotion) {
        applyRigTransforms(clientRefs.current, { x: 0.45, y: 0 }, 1, 0)
        applyRigTransforms(freelancerRefs.current, { x: -0.45, y: 0 }, 1, 0)
        return
      }
      if (rafId === 0 && inView && !document.hidden) {
        lastFrameMs = performance.now()
        rafId = requestAnimationFrame(frame)
      }
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        const nextInView = Boolean(entry?.isIntersecting)
        inView = nextInView
        onInViewChange?.(nextInView)
        if (nextInView) {
          startLoop()
        } else {
          stopLoop()
        }
      },
      { threshold: 0.15 }
    )

    observer.observe(container)
    window.addEventListener('pointermove', handlePointerMove, { passive: true })

    const handleVisibility = () => {
      if (document.hidden) {
        stopLoop()
      } else {
        startLoop()
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      stopLoop()
      observer.disconnect()
      window.removeEventListener('pointermove', handlePointerMove)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [containerRef, onInViewChange, prefersReducedMotion])

  return { clientRefs, freelancerRefs }
}
