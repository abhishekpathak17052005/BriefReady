import { useEffect } from 'react'
import { MotionConfig } from 'framer-motion'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/sonner'
import { applyTheme, getStoredTheme } from '@/lib/theme'

export function RootLayout({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const mode = getStoredTheme()
    applyTheme(mode)

    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => {
      if (getStoredTheme() === 'system') applyTheme('system')
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider>
        <div className="min-h-dvh bg-background font-sans text-foreground antialiased">
          {children}
        </div>
        <Toaster />
      </TooltipProvider>
    </MotionConfig>
  )
}
