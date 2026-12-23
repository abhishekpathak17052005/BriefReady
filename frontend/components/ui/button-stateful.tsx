'use client'

import { Check, Loader2, X } from 'lucide-react'
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type Variants,
} from 'framer-motion'
import {
  forwardRef,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type { Button as ButtonPrimitive } from '@base-ui/react/button'
import type { VariantProps } from 'class-variance-authority'
import { Button, buttonVariants } from '@/components/ui/button'
import { EASE_OUT } from '@/components/motion/primitives'
import { cn } from '@/lib/utils'

export type ButtonState = 'idle' | 'loading' | 'success' | 'error'

export interface StatefulButtonProps
  extends Omit<ButtonPrimitive.Props, 'children'>,
    VariantProps<typeof buttonVariants> {
  state?: ButtonState
  children: ReactNode
  loadingText?: ReactNode
  successText?: ReactNode
  errorText?: ReactNode
  icon?: ReactNode
}

const SPRING_SWAP = {
  type: 'spring',
  stiffness: 460,
  damping: 30,
  mass: 0.55,
} as const

const ICON_VARIANTS: Variants = {
  initial: { opacity: 0, width: 0, scale: 0.75 },
  animate: {
    opacity: 1,
    width: '1.35rem',
    scale: 1,
    transition: SPRING_SWAP,
  },
  exit: {
    opacity: 0,
    width: 0,
    scale: 0.75,
    transition: { duration: 0.16, ease: EASE_OUT },
  },
}

function IconSlot({ keyId, children }: { keyId: string; children: ReactNode }) {
  const reduce = useReducedMotion()
  return (
    <motion.span
      key={keyId}
      variants={ICON_VARIANTS}
      initial={reduce ? { opacity: 0 } : 'initial'}
      animate={reduce ? { opacity: 1 } : 'animate'}
      exit={reduce ? { opacity: 0 } : 'exit'}
      transition={reduce ? { duration: 0.12 } : undefined}
      className="inline-grid shrink-0 place-items-center overflow-hidden"
    >
      {children}
    </motion.span>
  )
}

function TextSlot({ value, children }: { value: string; children: ReactNode }) {
  const reduce = useReducedMotion()
  const measureRef = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState<number>()

  useLayoutEffect(() => {
    const nextWidth = measureRef.current?.offsetWidth
    if (!nextWidth) return
    setWidth((current) => (current === nextWidth ? current : nextWidth))
  })

  return (
    <motion.span
      initial={false}
      animate={width !== undefined ? { width } : undefined}
      transition={reduce ? { duration: 0 } : SPRING_SWAP}
      className="relative inline-block overflow-hidden whitespace-nowrap align-bottom"
    >
      <span
        ref={measureRef}
        aria-hidden="true"
        className="invisible inline-block whitespace-nowrap"
      >
        {children}
      </span>

      <AnimatePresence initial={false}>
        <motion.span
          key={`text-${value}`}
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12 }}
          animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: -12 }}
          transition={reduce ? { duration: 0.12 } : SPRING_SWAP}
          className="absolute left-0 top-0 inline-block whitespace-nowrap"
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </motion.span>
  )
}

export const StatefulButton = forwardRef<HTMLButtonElement, StatefulButtonProps>(
  function StatefulButton(
    {
      state = 'idle',
      children,
      loadingText = 'Saving',
      successText = 'Saved',
      errorText = 'Try again',
      icon,
      disabled,
      variant = 'default',
      size = 'default',
      type = 'button',
      className,
      ...rest
    },
    ref
  ) {
    const isBusy = state === 'loading'
    const stateText =
      state === 'loading'
        ? loadingText
        : state === 'success'
          ? successText
          : state === 'error'
            ? errorText
            : children
    const textKey = typeof stateText === 'string' ? `${state}-${stateText}` : state

    return (
      <Button
        ref={ref}
        type={type}
        variant={variant}
        size={size}
        disabled={Boolean(disabled) || isBusy}
        aria-busy={isBusy}
        className={cn(
          state === 'error' && variant === 'default' && 'bg-destructive-soft text-destructive hover:bg-destructive/20',
          state === 'success' && variant === 'default' && 'bg-success-soft text-success hover:bg-success/20',
          className
        )}
        {...rest}
      >
        <span
          aria-live="polite"
          className="relative inline-flex items-center justify-center gap-1.5 overflow-hidden"
        >
          <AnimatePresence initial={false}>
            {state === 'loading' ? (
              <IconSlot keyId="loading-icon">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              </IconSlot>
            ) : null}
            {state === 'success' ? (
              <IconSlot keyId="success-icon">
                <Check className="size-4" aria-hidden="true" />
              </IconSlot>
            ) : null}
            {state === 'error' ? (
              <IconSlot keyId="error-icon">
                <X className="size-4" aria-hidden="true" />
              </IconSlot>
            ) : null}
          </AnimatePresence>

          <TextSlot value={textKey}>{stateText}</TextSlot>

          <AnimatePresence initial={false}>
            {state === 'idle' && icon ? <IconSlot keyId="idle-icon">{icon}</IconSlot> : null}
          </AnimatePresence>
        </span>
      </Button>
    )
  }
)

export default StatefulButton
