'use client'

import { Navigate, useParams } from 'react-router-dom'

export default function Page() {
  const { sessionId = '' } = useParams()

  return (
    <Navigate
      to={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/feasibility`}
      replace
    />
  )
}
