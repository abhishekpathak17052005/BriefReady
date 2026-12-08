'use client'

import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export type LiquidGlassVariant = 'card' | 'chrome' | 'popover' | 'dialog' | 'table'

const VARIANT_CLASSES: Record<LiquidGlassVariant, string> = {
  card: 'br-glass-tier-card rounded-2xl',
  chrome: 'br-glass-tier-chrome',
  popover: 'br-glass-tier-popover rounded-[20px]',
  dialog: 'br-glass-tier-dialog',
  table: 'br-glass-tier-table rounded-xl',
}

export interface LiquidGlassSurfaceProps extends HTMLAttributes<HTMLDivElement> {
  variant?: LiquidGlassVariant
}

export function LiquidGlassSurface({
  variant = 'card',
  className,
  children,
  ...props
}: LiquidGlassSurfaceProps) {
  return (
    <div className={cn(VARIANT_CLASSES[variant], className)} {...props}>
      {children}
    </div>
  )
}
