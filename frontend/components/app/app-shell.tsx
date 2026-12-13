'use client'

import { useState } from 'react'
import { Sidebar } from './sidebar'
import { Topbar } from './topbar'

export function AppShell({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  return (
    <div className="relative flex min-h-dvh overflow-x-clip bg-gradient-to-br from-[#f2f7f4] via-[#f6faf8] to-[#eaf3ee]">
      {/* Subtle ambient depth orbs so frosted glass panels refract softly */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <span className="absolute -left-24 top-10 size-96 rounded-full bg-[#16a673]/8 blur-3xl" />
        <span className="absolute right-0 top-1/3 size-[28rem] rounded-full bg-[#0b5d45]/6 blur-3xl" />
        <span className="absolute bottom-0 left-1/3 size-80 rounded-full bg-[#8fd3b5]/12 blur-3xl" />
      </div>

      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((prev) => !prev)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <Topbar collapsed={collapsed} onExpand={() => setCollapsed(false)} onOpenMobile={() => setMobileOpen(true)} />
        <main className="flex-1 px-5 py-5 md:px-7 md:py-6">{children}</main>
      </div>
    </div>
  )
}
