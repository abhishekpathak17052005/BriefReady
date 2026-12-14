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
    <div className="relative flex min-h-dvh bg-gradient-to-br from-[#eef5f1] via-[#f4f8f6] to-[#e6f1ec]">
      {/* Subtle ambient depth orbs so frosted glass panels refract softly */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <span className="absolute -left-24 top-10 size-96 rounded-full bg-[#16a673]/10 blur-3xl" />
        <span className="absolute right-0 top-1/3 size-[28rem] rounded-full bg-[#0b5d45]/8 blur-3xl" />
        <span className="absolute bottom-0 left-1/3 size-80 rounded-full bg-[#8fd3b5]/15 blur-3xl" />
      </div>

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
