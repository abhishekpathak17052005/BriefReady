'use client'

import { useState } from 'react'
import { Sidebar } from './sidebar'
import { Topbar } from './topbar'

export function AppShell({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  return (
    <div className="relative flex min-h-dvh overflow-x-clip bg-background">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed(true)}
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
