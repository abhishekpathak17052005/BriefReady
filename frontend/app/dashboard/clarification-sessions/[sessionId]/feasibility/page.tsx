'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { useAuth } from '@/components/auth/auth-provider'
import { FeasibilityDashboard } from '@/components/app/feasibility-dashboard'
import {
  getClarificationSession,
  getSessionFeasibility,
  type ClarificationSession,
  type FeasibilityReport,
} from '@/lib/clarification-api'
import { safeFeasibilityErrorMessage } from '@/lib/feasibility'

export default function ClarificationFeasibilityPage() {
  const { user } = useAuth()
  const { sessionId = '' } = useParams()
  const [session, setSession] = useState<ClarificationSession | null>(null)
  const [report, setReport] = useState<FeasibilityReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  async function loadAll() {
    if (!sessionId) return
    setLoading(true)
    setError('')
    try {
      const [loadedSession, loadedReport] = await Promise.all([
        getClarificationSession(sessionId),
        getSessionFeasibility(sessionId),
      ])
      setSession(loadedSession)
      setReport(loadedReport)
    } catch (cause) {
      setError(safeFeasibilityErrorMessage(cause, 'Could not load feasibility assessment.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [sessionId])

  return (
    <div className="flex flex-col gap-4">
      <Link
        href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}`}
        className="inline-flex w-fit items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-950"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        Back to clarification &amp; PRD
      </Link>

      {loading && !session ? (
        <div role="status" className="glass-panel flex items-center justify-center gap-3 rounded-xl border p-8 text-sm text-slate-600">
          <Loader2 className="size-5 animate-spin text-emerald-700" aria-hidden="true" />
          Loading session feasibility workspace…
        </div>
      ) : (
        <>
          <FeasibilityDashboard
            sessionId={sessionId}
            report={report}
            loading={loading}
            loadError={error}
            session={session}
            readOnly={user?.role === 'FREELANCER'}
            userRole={user?.role === 'FREELANCER' || user?.role === 'ADMIN' ? user.role : 'CLIENT'}
            canApprovePlan={user?.role === 'CLIENT' || user?.role === 'FREELANCER'}
            onReportChange={(updated) => {
              setReport(updated)
              setError('')
            }}
            onRetryLoad={() => void loadAll()}
          />
        </>
      )}
    </div>
  )
}
