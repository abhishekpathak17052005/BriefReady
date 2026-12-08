import { cn } from '@/lib/utils'

interface LogoMarkProps {
  className?: string
  tone?: 'light' | 'dark'
}

export function LogoMark({ className, tone = 'light' }: LogoMarkProps) {
  return (
    <span
      className={cn(
        'inline-flex h-8 w-10 shrink-0 items-center justify-center',
        className,
      )}
      aria-hidden="true"
    >
      <img
        src="/briefready-logo.png"
        alt=""
        className={cn(
          'size-full object-contain select-none',
          tone === 'dark' && 'brightness-0 invert',
        )}
      />
    </span>
  )
}

interface LogoProps {
  subtitle?: boolean
  tone?: 'light' | 'dark'
  className?: string
}

export function Logo({ subtitle = true, tone = 'light', className }: LogoProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark tone={tone} />
      <span className="flex flex-col leading-tight">
        <span
          className={cn(
            'text-[15px] font-bold tracking-tight',
            tone === 'dark' ? 'text-white' : 'text-[#075B46]',
          )}
        >
          BriefReady
        </span>
        {subtitle && (
          <span
            className={cn(
              'text-[10px]',
              tone === 'dark' ? 'text-white/75' : 'text-muted-foreground',
            )}
          >
            Evidence-backed scoping
          </span>
        )}
      </span>
    </span>
  )
}
