import { CheckCircle2, CircleDashed, FileSignature, HelpCircle, type LucideIcon } from 'lucide-react'

export const LANDING_EASE = [0.22, 1, 0.36, 1] as const

export const LANDING_MOTION = {
  fast: 0.15,
  base: 0.25,
  slow: 0.45,
  story: 0.7,
  ease: LANDING_EASE,
  pop: {
    type: 'spring' as const,
    stiffness: 320,
    damping: 24,
  },
} as const

export type ScopeStateKey = 'missing' | 'unclear' | 'confirmed' | 'agreed'

export interface ScopeStateMeta {
  label: string
  tokenClass: string
  bgClass: string
  icon: LucideIcon
}

export const SCOPE_STATES: Record<ScopeStateKey, ScopeStateMeta> = {
  missing: {
    label: 'Missing',
    tokenClass: 'text-destructive',
    bgClass: 'bg-destructive/10 text-destructive',
    icon: CircleDashed,
  },
  unclear: {
    label: 'Unclear',
    tokenClass: 'text-warning',
    bgClass: 'bg-warning-soft text-warning-foreground',
    icon: HelpCircle,
  },
  confirmed: {
    label: 'Confirmed',
    tokenClass: 'text-brand',
    bgClass: 'bg-secondary text-primary',
    icon: CheckCircle2,
  },
  agreed: {
    label: 'Agreed',
    tokenClass: 'text-primary',
    bgClass: 'bg-primary text-primary-foreground',
    icon: FileSignature,
  },
}

export const EXAMPLE_REQUEST =
  'I need an online store where people pay online with a card. Make it look modern.'
