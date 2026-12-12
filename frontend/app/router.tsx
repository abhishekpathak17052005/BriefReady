import { AnimatePresence, motion } from 'framer-motion'
import { Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom'
import Home from './page'
import DashboardLayout from './dashboard/layout'
import Help from './dashboard/help/page'
import NewBrief from './dashboard/new/page'
import ClarificationSession from './dashboard/clarification-sessions/[sessionId]/page'
import ClarificationBrief from './dashboard/clarification-sessions/[sessionId]/brief/page'
import ClarificationFeasibility from './dashboard/clarification-sessions/[sessionId]/feasibility/page'
import ClarificationImplementationPlan from './dashboard/clarification-sessions/[sessionId]/implementation-plan/page'
import ProjectCostEstimate from './dashboard/clarification-sessions/[sessionId]/cost-estimate/page'
import Settings from './dashboard/settings/page'
import SignInPage from './sign-in/page'
import SignUpPage from './sign-up/page'
import { EASE_OUT } from '@/components/motion/primitives'
import { useAuth } from '@/components/auth/auth-provider'
import type { AuthRole } from '@/lib/auth-api'
import { AccessDeniedPage, ClientProjectsPage, ProjectLookupPage, WorkspaceOverview } from '@/components/app/access-pages'
import { FreelancerDiscoveryPage } from '@/components/app/freelancer-discovery'
import { FreelancerAssignmentPage } from '@/components/app/freelancer-assignment-page'
import { FreelancerAvailabilityPage, MyProfilePage, PublicProfileRoutePage } from '@/components/app/profile-pages'
import { Link } from '@/components/navigation/link'
import { roleCanAccessDashboardPath } from '@/lib/auth-navigation'

function RoleGate({ allowed }: { allowed: AuthRole[] }) {
  const { status, user, error } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <div role="status" className="p-10 text-center">Loading your session…</div>
  if (status === 'error') return <div role="alert" className="p-10 text-center">{error || 'Unable to load your session.'}</div>
  if (status !== 'authenticated' || !user) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />
  return allowed.includes(user.role) && roleCanAccessDashboardPath(user.role, location.pathname)
    ? <Outlet />
    : <AccessDeniedPage role={user.role} />
}

function DashboardHome() {
  const { user } = useAuth()
  if (user?.role === 'CLIENT' || user?.role === 'FREELANCER' || user?.role === 'ADMIN') {
    return <WorkspaceOverview role={user.role} />
  }
  return <Navigate to="/sign-in" replace />
}

function FreelancerAssignmentRoute() {
  const { sessionId = '' } = useParams()
  return <FreelancerAssignmentPage sessionId={sessionId} />
}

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
          <Route index element={<DashboardHome />} />
          <Route element={<RoleGate allowed={['CLIENT']} />}>
            <Route path="projects" element={<ClientProjectsPage />} />
            <Route path="find-freelancers" element={<FreelancerDiscoveryPage />} />
            <Route path="approved" element={<ClientProjectsPage />} />
            <Route path="briefs" element={<ClientProjectsPage />} />
            <Route path="briefs/:id" element={<Navigate to="/dashboard/projects" replace />} />
            <Route path="clarifications" element={<ClientProjectsPage />} />
            <Route path="new" element={<NewBrief />} />
            <Route path="pending" element={<ClientProjectsPage />} />
          </Route>
          <Route element={<RoleGate allowed={['CLIENT', 'FREELANCER']} />}>
            <Route path="profile" element={<MyProfilePage />} />
          </Route>
          <Route element={<RoleGate allowed={['FREELANCER']} />}>
            <Route path="assigned" element={<ProjectLookupPage role="FREELANCER" />} />
            <Route path="availability" element={<FreelancerAvailabilityPage />} />
          </Route>
          <Route element={<RoleGate allowed={['ADMIN']} />}>
            <Route path="admin" element={<ProjectLookupPage role="ADMIN" />} />
          </Route>
          <Route element={<RoleGate allowed={['CLIENT', 'ADMIN']} />}>
            <Route path="clarification-sessions/:sessionId/assign-freelancers" element={<FreelancerAssignmentRoute />} />
            <Route path="clarification-sessions/:sessionId/brief" element={<ClarificationBrief />} />
          </Route>
          <Route element={<RoleGate allowed={['CLIENT', 'ADMIN']} />}>
            <Route path="freelancers/:freelancerId" element={<PublicProfileRoutePage targetRole="FREELANCER" />} />
          </Route>
          <Route element={<RoleGate allowed={['FREELANCER', 'ADMIN']} />}>
            <Route path="clients/:clientId" element={<PublicProfileRoutePage targetRole="CLIENT" />} />
          </Route>
          <Route element={<RoleGate allowed={['CLIENT', 'FREELANCER', 'ADMIN']} />}>
            <Route path="clarification-sessions/:sessionId" element={<ClarificationSession />} />
            <Route path="clarification-sessions/:sessionId/feasibility" element={<ClarificationFeasibility />} />
            <Route path="clarification-sessions/:sessionId/cost-estimate" element={<ProjectCostEstimate />} />
            <Route path="clarification-sessions/:sessionId/implementation-plan" element={<ClarificationImplementationPlan />} />
            <Route path="settings" element={<Settings />} />
            <Route path="help" element={<Help />} />
          </Route>
          <Route path="*" element={<main className="mx-auto max-w-xl py-16 text-center"><h1 className="text-2xl font-bold">Page not found</h1><Link href="/dashboard" className="mt-4 inline-block text-primary underline">Return to dashboard</Link></main>} />
        </Route>
      </Routes>
    </AnimatePresence>
  )
}
