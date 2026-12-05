import { AnimatePresence, motion } from 'framer-motion'
import { Outlet, useLocation } from 'react-router-dom'
import { AppShell } from '@/components/app/app-shell'
import { EASE_OUT } from '@/components/motion/primitives'

export default function DashboardLayout() {
  const location = useLocation()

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
