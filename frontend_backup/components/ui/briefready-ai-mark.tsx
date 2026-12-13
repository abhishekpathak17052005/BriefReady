import { cn } from '@/lib/utils'

interface BriefReadyAiMarkProps {
  className?: string
}

/**
 * Compact BriefReady brand mark used wherever AI assistance is indicated.
 */
export function BriefReadyAiMark({ className }: BriefReadyAiMarkProps) {
  const isWhite = Boolean(className && /\btext-white\b/.test(className))
  return (
    <img
      src="/briefready-logo.png"
      alt=""
      aria-hidden="true"
      className={cn(
        'size-4 shrink-0 object-contain select-none',
        isWhite && 'brightness-0 invert',
        className,
      )}
    />
  )
}

export default BriefReadyAiMark
