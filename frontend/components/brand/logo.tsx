import { FileCheck2 } from 'lucide-react'
import { cn } from '@/lib/utils'

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground',
        className,
      )}
      aria-hidden="true"
    >
      <FileCheck2 className="size-4" strokeWidth={2} />
    </span>
  )
}

export function Logo({ subtitle = true, className }: { subtitle?: boolean; className?: string }) {
  return (
    <span className={cn('flex items-center gap-2', className)}>
      <LogoMark />
      <span className="flex flex-col leading-tight">
        <span className="flex items-center gap-1.5">
          <span className="text-sm font-bold tracking-tight text-foreground">BriefReady</span>
          <span className="rounded bg-secondary px-1 py-0.5 text-[9px] font-semibold text-secondary-foreground">AI</span>
        </span>
        {subtitle && <span className="text-[10px] text-muted-foreground">Evidence-backed scoping</span>}
      </span>
    </span>
  )
}
