import { AnimatePresence, motion } from 'framer-motion'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { AppShell } from '@/components/app/app-shell'
import { useAuth } from '@/components/auth/auth-provider'
import { EASE_OUT } from '@/components/motion/primitives'
import { PageLoader } from '@/components/ui/page-loader'

export default function DashboardLayout() {
  const location = useLocation()
  const { status, error, refreshSession } = useAuth()
  if (status === 'loading') return <PageLoader message="Loading your session…" />
  if (status === 'error') return <div className="mx-auto max-w-xl p-10 text-center" role="alert"><p>{error || 'Unable to load your session.'}</p><button type="button" onClick={() => void refreshSession()} className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Retry session check</button></div>
  if (status !== 'authenticated') return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />

  return (
    <AppShell>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: EASE_OUT }}
        >
          <Outlet />
        </motion.div>
      </AnimatePresence>
    </AppShell>
  )
}
