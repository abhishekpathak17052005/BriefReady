'use client'

import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Sidebar } from './sidebar'
import { Topbar } from './topbar'

export function AppShell({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const mobileTrigger = useRef<HTMLButtonElement>(null)
  const { pathname, hash } = useLocation()

  useEffect(() => {
    setMobileOpen(false)
  }, [pathname, hash])

  useEffect(() => {
    if (!mobileOpen) return
    const trigger = mobileTrigger.current
    const desktop = window.matchMedia('(min-width: 64rem)')
    const onResize = () => { if (desktop.matches) setMobileOpen(false) }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setMobileOpen(false)
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    desktop.addEventListener('change', onResize)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      desktop.removeEventListener('change', onResize)
      window.removeEventListener('keydown', onKeyDown)
      if (!desktop.matches) trigger?.focus()
    }
  }, [mobileOpen])

  return (
    <div className="relative flex min-h-dvh bg-background">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed(true)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className="relative z-10 flex min-w-0 flex-1 flex-col" inert={mobileOpen}>
        <Topbar collapsed={collapsed} onExpand={() => setCollapsed(false)} onOpenMobile={() => setMobileOpen(true)} mobileOpen={mobileOpen} mobileTrigger={mobileTrigger} />
        <main className="workspace-content min-w-0 flex-1 px-3 py-4 sm:px-5 md:px-7 md:py-6">{children}</main>
      </div>
    </div>
  )
}
