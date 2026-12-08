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
        tone === 'dark' ? 'text-white' : 'text-[#075B46]',
        className,
      )}
      aria-hidden="true"
    >
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 96" fill="none" className="size-full">
        <path
          fill="currentColor"
          d="M27.5 22.5C38.5 11.2 49.2 6.8 60 6.8c10.8 0 21.5 4.4 32.5 15.7-11.2-7.4-21.8-10.3-32.5-10.3-10.7 0-21.3 2.9-32.5 10.3Z"
        />
        <path
          fill="currentColor"
          d="M16.5 67.5C29.2 81.8 44.1 89.2 60 89.2c15.9 0 30.8-7.4 43.5-21.7-13.2 10.4-27.7 15.2-43.5 15.2-15.8 0-30.3-4.8-43.5-15.2Z"
        />
        <circle cx="32.5" cy="27.5" r="9.2" fill="currentColor" />
        <path
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12.5 55.5c0-9.6 7.4-16.2 17.8-16.2 6.4 0 12.1 2.7 16.5 6.8l9.2 7.2-5.4 6.2-11.2-7.6c-2.6 5.4-4.2 10.2-4.8 14.2H17.2c-3.1-2.8-4.7-6.3-4.7-10.6Zm16.6-14.4 3.4 9.5 3.4-9.5h-6.8Zm3.4 10.8-2.2-6.2 2.2-2.2 2.2 2.2-2.2 6.2Z"
        />
        <circle cx="85.5" cy="27.5" r="9.2" fill="currentColor" />
        <path
          fill="currentColor"
          d="M68.2 46.8c3.6-4.7 9.8-7.5 17.3-7.5 7.3 0 13.4 2.7 17.1 7.2H68.2Z"
        />
        <path
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
          d="M73.5 49.2h35.2l-5.4 18.2H69.5l4-18.2Zm16.3 11.4a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z"
        />
        <path
          fill="currentColor"
          d="M55.8 50.8c2.6-2 6-2.4 9-.9l7.6 3.7-2.6 5.2-6.6-2.8c-1.8-.8-3.9-.3-5.1 1.2l-2.3-6.4Z"
        />
        <path
          fill="currentColor"
          d="M44.2 54.6 53 49.5c1.7 3.7 4.7 6.8 8.7 8.4l8.8 3.6c1.5.6 2.2 2.3 1.5 3.7-.7 1.4-2.3 2-3.8 1.4l-1.5-.6 1.2.9c1.2.9 1.4 2.6.5 3.8-.9 1.2-2.6 1.4-3.8.5l-1.4-1 .8.7c1.1.9 1.2 2.5.3 3.6-.9 1.1-2.5 1.2-3.6.3l-1.2-1 .5.5c.9.9.9 2.4 0 3.3-.9.9-2.4.9-3.3 0l-11.2-10.2c-2.6-2.4-3.1-6.2-1.2-9.2l.1-3.6Z"
        />
      </svg>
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
        <span className="flex items-center gap-1.5">
          <span
            className={cn(
              'text-[15px] font-bold tracking-tight',
              tone === 'dark' ? 'text-white' : 'text-[#075B46]',
            )}
          >
            BriefReady
          </span>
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
