import { Route, Routes } from 'react-router-dom'
import Home from './page'
import DashboardLayout from './dashboard/layout'
import Dashboard from './dashboard/page'
import Approved from './dashboard/approved/page'
import Briefs from './dashboard/briefs/page'
import BriefDetail from './dashboard/briefs/[id]/page'
import Clarifications from './dashboard/clarifications/page'
import Help from './dashboard/help/page'
import NewBrief from './dashboard/new/page'
import Pending from './dashboard/pending/page'
import Settings from './dashboard/settings/page'

export default function AppRouter() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/dashboard" element={<DashboardLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="approved" element={<Approved />} />
        <Route path="briefs" element={<Briefs />} />
        <Route path="briefs/:id" element={<BriefDetail />} />
        <Route path="clarifications" element={<Clarifications />} />
        <Route path="help" element={<Help />} />
        <Route path="new" element={<NewBrief />} />
        <Route path="pending" element={<Pending />} />
        <Route path="settings" element={<Settings />} />
      </Route>
    </Routes>
  )
}
