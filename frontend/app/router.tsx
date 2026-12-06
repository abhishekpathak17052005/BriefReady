import { AnimatePresence, motion } from 'framer-motion'
import { Route, Routes, useLocation } from 'react-router-dom'
import Home from './page'
import DashboardLayout from './dashboard/layout'
import Dashboard from './dashboard/page'
import Approved from './dashboard/approved/page'
import Briefs from './dashboard/briefs/page'
import BriefDetail from './dashboard/briefs/[id]/page'
import Clarifications from './dashboard/clarifications/page'
import Help from './dashboard/help/page'
import NewBrief from './dashboard/new/page'
import ClarificationSession from './dashboard/clarification-sessions/[sessionId]/page'
import Pending from './dashboard/pending/page'
import Settings from './dashboard/settings/page'
import SignInPage from './sign-in/page'
import SignUpPage from './sign-up/page'
import { EASE_OUT } from '@/components/motion/primitives'

export default function AppRouter() {
  const location = useLocation()

  return (
    <AnimatePresence mode="wait" initial={false}>
      <Routes location={location} key={location.pathname.startsWith('/dashboard') ? '/dashboard' : location.pathname}>
        <Route
          path="/"
          element={
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
            >
              <Home />
            </motion.div>
          }
        />
        <Route
          path="/sign-in"
          element={
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
            >
              <SignInPage />
            </motion.div>
          }
        />
        <Route
          path="/sign-up"
          element={
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
            >
              <SignUpPage />
            </motion.div>
          }
        />
        <Route path="/dashboard" element={<DashboardLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="approved" element={<Approved />} />
          <Route path="briefs" element={<Briefs />} />
          <Route path="briefs/:id" element={<BriefDetail />} />
          <Route path="clarifications" element={<Clarifications />} />
          <Route path="help" element={<Help />} />
          <Route path="new" element={<NewBrief />} />
          <Route path="clarification-sessions/:sessionId" element={<ClarificationSession />} />
          <Route path="pending" element={<Pending />} />
          <Route path="settings" element={<Settings />} />
        </Route>
      </Routes>
    </AnimatePresence>
  )
}
