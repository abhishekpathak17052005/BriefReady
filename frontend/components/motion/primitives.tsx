'use client'

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import {
  animate,
  motion,
  useInView,
  useMotionValue,
  useSpring,
  useTransform,
} from 'framer-motion'

export const EASE_OUT = [0.22, 1, 0.36, 1] as const

export const staggerContainer = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.06,
      delayChildren: 0.03,
    },
  },
}

export const staggerItem = {
  hidden: { opacity: 0, y: 14, scale: 0.985 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.38, ease: EASE_OUT },
  },
}

/**
 * Brief shimmer reveal hook matching the video's skeleton-to-glass-card reveal.
 */
export function useShimmerReveal(triggerKey: number | string = 0, delayMs = 360) {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setReady(false)
    const timer = window.setTimeout(() => setReady(true), delayMs)
    return () => window.clearTimeout(timer)
  }, [triggerKey, delayMs])

  return ready
}

export function SkeletonGlassCard({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`glass-panel relative overflow-hidden rounded-2xl border p-5 ${className}`}
    >
      <div className="shimmer-surface absolute inset-0 opacity-80" />
      <div className="relative space-y-3">
        <div className="flex items-center justify-between">
          <div className="h-3 w-28 rounded-full bg-[#dcebe3]" />
          <div className="size-8 rounded-lg bg-[#dcebe3]" />
        </div>
        <div className="h-7 w-16 rounded-lg bg-[#d3e6dc]" />
        <div className="h-2.5 w-3/4 rounded-full bg-[#e3efe8]" />
        <div className="h-2 w-1/2 rounded-full bg-[#e9f2ed]" />
      </div>
    </div>
  )
}

export function ScrollReveal({
  children,
  className,
  delay = 0,
  y = 18,
}: {
  children: ReactNode
  className?: string
  delay?: number
  y?: number
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.18 }}
      transition={{ duration: 0.45, delay, ease: EASE_OUT }}
      className={className}
    >
      {children}
    </motion.div>
  )
}

export function AnimatedCounter({
  value,
  duration = 0.85,
  prefix = '',
  suffix = '',
}: {
  value: number
  duration?: number
  prefix?: string
  suffix?: string
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true, amount: 0.5 })
  const [display, setDisplay] = useState(0)

  useEffect(() => {
    if (!inView) return
    const controls = animate(0, value, {
      duration,
      ease: EASE_OUT,
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    })
    return () => controls.stop()
  }, [inView, value, duration])

  return (
    <span ref={ref}>
      {prefix}
      {display}
      {suffix}
    </span>
  )
}

export function Tilt3DStage({
  children,
  className,
  maxRotate = 8,
}: {
  children: ReactNode
  className?: string
  maxRotate?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const mx = useMotionValue(0)
  const my = useMotionValue(0)

  const sx = useSpring(mx, { stiffness: 150, damping: 20, mass: 0.5 })
  const sy = useSpring(my, { stiffness: 150, damping: 20, mass: 0.5 })

  const rotateY = useTransform(sx, [-0.5, 0.5], [-maxRotate, maxRotate])
  const rotateX = useTransform(sy, [-0.5, 0.5], [maxRotate * 0.8, -maxRotate * 0.8])

  const handleMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect) return
    mx.set((e.clientX - rect.left) / rect.width - 0.5)
    my.set((e.clientY - rect.top) / rect.height - 0.5)
  }

  const handleLeave = () => {
    mx.set(0)
    my.set(0)
  }

  return (
    <div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{ perspective: 1200 }}
      className={className}
    >
      <motion.div
        style={{ rotateX, rotateY, transformStyle: 'preserve-3d' }}
        className="relative"
      >
        {children}
      </motion.div>
    </div>
  )
}
