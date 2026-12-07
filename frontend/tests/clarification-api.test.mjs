import assert from 'node:assert/strict'
import { after, afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
  server: { middlewareMode: true },
  appType: 'custom',
})
const api = await vite.ssrLoadModule('/lib/clarification-api.ts')
const authApi = await vite.ssrLoadModule('/lib/auth-api.ts')
const authNavigation = await vite.ssrLoadModule('/lib/auth-navigation.ts')
const projectEmptyState = await vite.ssrLoadModule('/lib/project-empty-state.ts')
const authProvider = await vite.ssrLoadModule('/components/auth/auth-provider.tsx')
const workspaceStore = await vite.ssrLoadModule('/lib/store.ts')
const print = await vite.ssrLoadModule('/lib/brief-print.ts')
const prd = await vite.ssrLoadModule('/lib/prd-document.ts')
const prdEditor = await vite.ssrLoadModule('/components/app/prd-brief-editor.tsx')
const feasibility = await vite.ssrLoadModule('/lib/feasibility.ts')
const feasibilityDash = await vite.ssrLoadModule('/components/app/feasibility-dashboard.tsx')
const freelancerPanel = await vite.ssrLoadModule('/components/app/freelancer-assignment-panel.tsx')
const BASE_URL = api.API_BASE_URL
const originalFetch = globalThis.fetch
const originalWindow = globalThis.window

function csrfMockResponse(url, init) {
  if (url === `${BASE_URL}/api/v1/auth/csrf`) {
    assert.equal(init.credentials, 'include')
    return new Response(JSON.stringify({ csrf_token: 'test-csrf' }), { status: 200 })
  }
  return null
}

after(async () => {
  globalThis.fetch = originalFetch
  globalThis.window = originalWindow
  await vite.close()
})

afterEach(() => {
  globalThis.fetch = originalFetch
  globalThis.window = originalWindow
})

test('creates a backend session with the Pydantic request field', async () => {
  const response = { session_id: 'session-1', original_request: 'An online store' }
  globalThis.fetch = async (url, init) => {
    const csrf = csrfMockResponse(url, init)
    if (csrf) return csrf
    assert.equal(url, `${BASE_URL}/api/v1/clarification-sessions`)
    assert.equal(init.method, 'POST')
    assert.equal(init.credentials, 'include')
    assert.equal(init.headers['X-CSRF-Token'], 'test-csrf')
    assert.deepEqual(JSON.parse(init.body), { project_description: 'An online store' })
    return new Response(JSON.stringify(response), { status: 201 })
  }

  assert.deepEqual(await api.createClarificationSession('An online store'), response)
})

test('retrieves a session using its session ID', async () => {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, `${BASE_URL}/api/v1/clarification-sessions/session%2F1`)
    assert.equal(init.method, undefined)
    return new Response(JSON.stringify({ session_id: 'session/1' }), { status: 200 })
  }

  assert.deepEqual(await api.getClarificationSession('session/1'), { session_id: 'session/1' })
})

test('lists projects with server-side pagination, status, and admin scope filters', async () => {
  const response = { items: [], total: 0, offset: 20, limit: 20 }
  globalThis.fetch = async (url, init) => {
    assert.equal(url, `${BASE_URL}/api/v1/clarification-sessions?offset=20&limit=20&status=complete&scope=legacy`)
    assert.equal(init.method, undefined)
    assert.equal(init.credentials, 'include')
    return new Response(JSON.stringify(response), { status: 200 })
  }
  assert.deepEqual(await api.listClarificationSessions({ offset: 20, limit: 20, status: 'complete', scope: 'legacy' }), response)
})

test('discovers active freelancers and gets project assignments through authenticated APIs', async () => {
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    const csrf = csrfMockResponse(url, init)
    if (csrf) return csrf
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers })
    if (url.startsWith(`${BASE_URL}/api/v1/users/freelancers`)) {
      assert.equal(init.credentials, 'include')
      return new Response(JSON.stringify({ items: [{ id: 'freelancer-2', full_name: 'Builder Two' }], total: 21, offset: 20, limit: 20 }), { status: 200 })
    }
    if (url === `${BASE_URL}/api/v1/clarification-sessions/session-1/assignments` && (!init.method || init.method === 'GET')) {
      return new Response(JSON.stringify({ assigned_freelancers: [{ id: 'freelancer-1', full_name: 'Builder One', active: true }] }), { status: 200 })
    }
    assert.equal(url, `${BASE_URL}/api/v1/clarification-sessions/session-1/assignments`)
    assert.equal(init.method, 'PUT')
    assert.equal(init.credentials, 'include')
    assert.ok(init.headers['X-CSRF-Token'])
    return new Response(JSON.stringify({ message: 'Project assignments updated' }), { status: 200 })
  }
  const directory = await api.listFreelancers({ offset: 20, limit: 20, search: 'Builder' })
  assert.equal(calls[0].url, `${BASE_URL}/api/v1/users/freelancers?offset=20&limit=20&search=Builder`)
  const assignments = await api.getProjectAssignments('session-1')
  await api.updateProjectAssignments('session-1', ['freelancer-1', 'freelancer-2'])
  await api.updateProjectAssignments('session-1', [])
  assert.equal(directory.items[0].id, 'freelancer-2')
  assert.equal(assignments.assigned_freelancers[0].id, 'freelancer-1')
  const updates = calls.filter((call) => call.method === 'PUT')
  assert.deepEqual(updates.map((call) => call.body), [
    { assigned_freelancer_ids: ['freelancer-1', 'freelancer-2'] },
    { assigned_freelancer_ids: [] },
  ])
})

test('auth session restoration uses credentialed /me and treats 401 as unauthenticated', async () => {
  const current = { id: 'client-a', full_name: 'Client A', email: 'client-a@example.com', role: 'CLIENT', status: 'ACTIVE' }
  globalThis.fetch = async (url, init) => {
    assert.equal(url, `${BASE_URL}/api/v1/auth/me`)
    assert.equal(init.credentials, 'include')
    return new Response(JSON.stringify({ user: current }), { status: 200 })
  }
  assert.deepEqual(await authApi.currentUser(), current)

  globalThis.fetch = async (_url, init) => {
    assert.equal(init.credentials, 'include')
    return new Response(JSON.stringify({ detail: 'Authentication required' }), { status: 401 })
  }
  assert.equal(await authApi.currentUser(), null)
})

test('role login destinations respect server role and reject saved paths for another role', () => {
  assert.equal(authNavigation.dashboardLandingPath('CLIENT'), '/dashboard')
  assert.equal(authNavigation.dashboardLandingPath('FREELANCER'), '/dashboard')
  assert.equal(authNavigation.dashboardLandingPath('ADMIN'), '/dashboard')
  assert.equal(authNavigation.authenticatedDashboardPath('CLIENT', '/dashboard/new'), '/dashboard/new')
  assert.equal(authNavigation.authenticatedDashboardPath('CLIENT', '/dashboard/assigned'), '/dashboard')
  assert.equal(authNavigation.authenticatedDashboardPath('FREELANCER', '/dashboard/new'), '/dashboard')
  assert.equal(authNavigation.authenticatedDashboardPath('ADMIN', '/dashboard/projects'), '/dashboard')
  assert.equal(authNavigation.authenticatedDashboardPath('FREELANCER', '/dashboard/clarification-sessions/id'), '/dashboard/clarification-sessions/id')
  assert.equal(authNavigation.roleCanAccessDashboardPath('CLIENT', '/dashboard/projects'), true)
  assert.equal(authNavigation.roleCanAccessDashboardPath('CLIENT', '/dashboard'), true)
  assert.equal(authNavigation.roleCanAccessDashboardPath('FREELANCER', '/dashboard/assigned'), true)
  assert.equal(authNavigation.roleCanAccessDashboardPath('FREELANCER', '/dashboard'), true)
  assert.equal(authNavigation.roleCanAccessDashboardPath('ADMIN', '/dashboard/admin'), true)
  assert.equal(authNavigation.roleCanAccessDashboardPath('ADMIN', '/dashboard'), true)
  assert.equal(authNavigation.roleCanAccessDashboardPath('FREELANCER', '/dashboard/projects'), false)
})

test('direct dashboard navigation renders a loading state during auth restoration', () => {
  function AuthStateProbe() {
    const { status } = authProvider.useAuth()
    return React.createElement('div', { role: 'status' }, status === 'loading' ? 'Loading your session' : status)
  }
  const html = renderToStaticMarkup(React.createElement(
    authProvider.AuthProvider,
    null,
    React.createElement(AuthStateProbe),
  ))
  assert.match(html, /Loading your session/)
})

test('role dashboard empty states remain explicit and never invent projects', () => {
  assert.deepEqual(projectEmptyState.projectEmptyState('CLIENT'), {
    title: 'No projects yet',
    message: 'Create a project to start a clarification session.',
    action: 'Create Project',
  })
  assert.deepEqual(projectEmptyState.projectEmptyState('FREELANCER'), {
    title: 'No assigned projects yet',
    message: 'Projects will appear here when a client or administrator assigns them to you.',
    action: null,
  })
  assert.deepEqual(projectEmptyState.projectEmptyState('ADMIN'), {
    title: 'No projects found',
    message: 'No projects match the selected filters.',
    action: null,
  })
})

test('legacy local demo briefs are cleared instead of appearing as owned projects', () => {
  let persisted
  globalThis.window = {
    localStorage: {
      getItem: () => JSON.stringify({ briefs: [{ id: 'demo-brief', title: 'Sample project' }], period: 'all-time' }),
      setItem: (_key, value) => { persisted = JSON.parse(value) },
    },
  }
  workspaceStore.migratePersistedWorkspace()
  function WorkspaceCount() {
    return React.createElement('output', null, String(workspaceStore.useAppState().briefs.length))
  }
  assert.equal(renderToStaticMarkup(React.createElement(WorkspaceCount)), '<output>0</output>')
  assert.deepEqual(persisted.briefs, [])
})

test('submits an exact answer or optional skip to the answer route', async () => {
  const bodies = []
  globalThis.fetch = async (url, init) => {
    const csrf = csrfMockResponse(url, init)
    if (csrf) return csrf
    assert.equal(url, `${BASE_URL}/api/v1/clarification-sessions/session-1/answers/Q-001`)
    assert.equal(init.method, 'PUT')
    bodies.push(JSON.parse(init.body))
    return new Response(JSON.stringify({ session_id: 'session-1' }), { status: 200 })
  }

  await api.submitClarificationAnswer('session-1', 'Q-001', '  Clothing  ')
  await api.submitClarificationAnswer('session-1', 'Q-001', null, true)
  assert.deepEqual(bodies, [
    { answer: '  Clothing  ', skipped: false },
    { answer: null, skipped: true },
  ])
})

test('generates, reads, and saves the session brief through the clarification APIs', async () => {
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    const csrf = csrfMockResponse(url, init)
    if (csrf) return csrf
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined })
    return new Response(JSON.stringify({ brief_id: 'BR-CS-1' }), { status: 200 })
  }

  await api.getClarificationBrief('session-1')
  await api.generateClarificationBrief('session-1')
  const changes = {
    title: 'Clinic website',
    overview: 'Draft overview',
    scope: 'Confirmed scope',
    deliverables: ['Clinic website'],
    acceptance_criteria: [],
    out_of_scope: [],
  }
  await api.updateClarificationBrief('session-1', changes)
  assert.deepEqual(calls, [
    {
      url: `${BASE_URL}/api/v1/clarification-sessions/session-1/brief`,
      method: 'GET',
      body: undefined,
    },
    {
      url: `${BASE_URL}/api/v1/clarification-sessions/session-1/generate-brief`,
      method: 'POST',
      body: undefined,
    },
    {
      url: `${BASE_URL}/api/v1/clarification-sessions/session-1/brief`,
      method: 'PUT',
      body: changes,
    },
  ])
})

test('requests a plain-language explanation with the selected session context', async () => {
  const explanation = {
    meaning: 'A simple meaning.',
    example: 'A clinic-related example.',
    why_it_matters: 'Why the question is useful.',
  }
  globalThis.fetch = async (url, init) => {
    const csrf = csrfMockResponse(url, init)
    if (csrf) return csrf
    assert.equal(url, `${BASE_URL}/api/v1/clarification-sessions/session-1/explain`)
    assert.equal(init.method, 'POST')
    assert.deepEqual(JSON.parse(init.body), {
      term: 'appointment confirmation',
      question_id: 'Q-001',
    })
    return new Response(JSON.stringify(explanation), { status: 200 })
  }

  assert.deepEqual(
    await api.explainClarificationTerm('session-1', 'appointment confirmation', { questionId: 'Q-001' }),
    explanation,
  )
})

test('print data preserves long source quotes and keeps saved client answers separate', () => {
  const exactQuote = 'Patients can view doctors.\n  ' + 'Clinic scheduling details remain in the original request. '.repeat(30)
  const data = print.printableBriefData({
    brief_id: 'BR-1',
    brief_version: 2,
    created_at: '2026-01-02T00:00:00Z',
    original_request: 'A clinic website.',
    requirements: [
      { id: 'REQ-1', status: 'confirmed', requirement: 'Show clinic doctors', source_quote: exactQuote, client_answer: null },
      { id: 'DEC-1', status: 'confirmed', requirement: 'Appointment notifications', source_quote: null, client_answer: 'Email patients.' },
      { id: 'REQ-2', status: 'unclear', requirement: 'Consultation timings', source_quote: 'check consultation timings', client_answer: null },
      { id: 'DEC-2', status: 'missing', requirement: 'Admin access', source_quote: null, client_answer: null, reason: 'Access roles are undecided.' },
    ],
    clarification_questions: [
      { question: 'How should patients be notified?', related_requirement_id: 'DEC-1', answer: 'Email patients.' },
    ],
    deliverables: ['Clinic website'],
    out_of_scope: [],
    unresolved_decisions: [
      { requirement_id: 'DEC-2', description: 'Admin access', status: 'missing', reason: 'Access roles are undecided.', skipped: true, question_id: 'Q-2' },
    ],
    missing_information: [],
    technical_suggestions: [],
    brief: { title: 'Clinic site', overview: 'Draft', scope: 'Clinic website', acceptance_criteria: [] },
  })

  assert.equal(data.confirmedRequirements[0].source_quote, exactQuote)
  assert.equal(data.confirmedRequirements[0].client_answer, null)
  assert.equal(data.clientAnswers[0].answer, 'Email patients.')
  assert.equal(data.unclearRequirements[0].requirement, 'Consultation timings')
  assert.equal(data.missingInformation[0].description, 'Admin access')
  assert.equal(data.version, 2)
})

test('print data omits absent optional sections and retains available missing requirements', () => {
  const data = print.printableBriefData({
    brief_id: 'BR-2',
    brief_version: 1,
    created_at: '2026-01-02T00:00:00Z',
    original_request: 'A short brief.',
    requirements: [
      { id: 'DEC-1', status: 'missing', requirement: 'Admin access', source_quote: null, client_answer: null, reason: 'Not selected.' },
    ],
    clarification_questions: [],
    deliverables: [],
    out_of_scope: [],
    unresolved_decisions: [],
    missing_information: [],
    technical_suggestions: [],
    brief: { title: 'Draft', overview: 'Overview', scope: 'Scope', acceptance_criteria: [] },
  })

  assert.equal(data.confirmedRequirements.length, 0)
  assert.equal(data.unclearRequirements.length, 0)
  assert.deepEqual(data.missingInformation.map((item) => item.description), ['Admin access'])
  assert.deepEqual(data.deliverables, [])
  assert.deepEqual(data.acceptanceCriteria, [])
  assert.deepEqual(data.outOfScope, [])
  assert.deepEqual(data.clientAnswers, [])
})

test('builds a complete PRD section model without inventing unavailable facts', () => {
  const sourceQuote = 'Patients can request appointments.\n  Keep this source wording exact.'
  const brief = {
    brief_id: 'BR-PRD-1',
    brief_version: 3,
    draft_status: 'draft_awaiting_client_review',
    created_at: '2026-01-02T00:00:00Z',
    updated_at: '2026-01-03T00:00:00Z',
    original_request: 'A clinic appointment website.',
    requirements: [
      { id: 'REQ-001', status: 'confirmed', requirement: 'Patients can request appointments', source_quote: sourceQuote, client_answer: null },
      { id: 'DEC-001', status: 'unclear', requirement: 'Appointment confirmation method', source_quote: null, client_answer: 'Email confirmation.' },
      { id: 'DEC-002', status: 'missing', requirement: 'Admin access', source_quote: null, client_answer: null },
    ],
    clarification_questions: [
      { question: 'How should patients receive confirmation?', related_requirement_id: 'DEC-001', answer: 'Email confirmation.' },
    ],
    deliverables: ['Clinic appointment website'],
    out_of_scope: [],
    unresolved_decisions: [{ requirement_id: 'DEC-002', description: 'Admin access', status: 'missing', reason: 'Roles are not selected.', skipped: true, question_id: 'Q-002' }],
    missing_information: [],
    technical_suggestions: ['Consider a hosted appointment calendar.'],
    brief: { title: 'Clinic website', overview: 'A site for clinic information and appointment requests.', scope: 'Patients can view information and request appointments.', acceptance_criteria: ['A patient can submit an appointment request.'] },
  }
  const model = prd.buildPrdDocumentModel(brief)

  assert.deepEqual(prd.PRD_SECTION_NAV.map((item) => item.label), [
    'Project overview',
    'Problem statement',
    'Objectives',
    'Target users',
    'Scope',
    'Requirements',
    'User workflows',
    'Feature specifications',
    'Deliverables',
    'Acceptance criteria',
    'Technical considerations',
    'Feasibility',
    'Open decisions',
    'Approval and history',
  ])
  assert.equal(prd.PRD_CONTENT_SECTIONS.length, 16)
  assert.equal(model.confirmed[0].source_quote, sourceQuote)
  assert.equal(model.answeredQuestions[0].answer, 'Email confirmation.')
  assert.equal(model.unresolved[0].skipped, true)
  assert.match(model.status, /awaiting client review/i)
  assert.equal(model.briefId, 'BR-PRD-1')
  assert.equal(model.metrics.confirmedCount, 1)
  assert.equal(model.metrics.unclearCount, 1)
  assert.equal(model.metrics.missingCount, 1)
  assert.equal(model.metrics.unresolvedCount, 1)
  assert.equal(model.metrics.completenessPercent, 33)
})

test('renders the 16-section PRD editor UI with info panel, read-only quotes, and AI boundary labels', () => {
  const sourceQuote = 'Patients can book clinic visits online.'
  const brief = {
    brief_id: 'BR-PRD-UI',
    brief_version: 2,
    clarification_session_id: 'session-ui-1',
    draft_status: 'draft_awaiting_client_review',
    created_at: '2026-01-02T00:00:00Z',
    updated_at: '2026-01-03T10:15:00Z',
    original_request: 'Clinic booking site.',
    requirements: [
      { id: 'REQ-001', status: 'confirmed', requirement: 'Online booking', reason: 'Confirmed in request.', source_quote: sourceQuote, client_answer: null },
      { id: 'DEC-001', status: 'unclear', requirement: 'Reminder channel', reason: 'Channel choice open.', source_quote: null, client_answer: 'Email reminders.' },
      { id: 'DEC-002', status: 'missing', requirement: 'Staff logins', reason: 'Pending answer.', source_quote: null, client_answer: null },
    ],
    clarification_questions: [
      { question: 'How should reminders be sent?', related_requirement_id: 'DEC-001', answer: 'Email reminders.' },
    ],
    deliverables: ['Patient booking website'],
    out_of_scope: ['Insurance billing integration'],
    unresolved_decisions: [
      { requirement_id: 'DEC-002', description: 'Staff logins', status: 'missing', reason: 'Pending answer.', skipped: false, question_id: 'Q-2' },
    ],
    missing_information: [],
    technical_suggestions: ['Use an automated calendar sync API.'],
    brief: {
      title: 'Dental Clinic Portal',
      overview: 'Online booking portal for patients.',
      scope: 'Booking and clinic schedule display.',
      acceptance_criteria: ['Patient can request a slot online.'],
    },
  }
  const html = renderToStaticMarkup(React.createElement(prdEditor.PrdBriefEditor, {
    sessionId: 'session-ui-1',
    initialBrief: brief,
    versionHistory: ['BR-PRD-V1'],
    onSaved: () => {},
  }))

  for (const heading of [
    'Document information', 'Project overview', 'Problem statement and objectives',
    'Target users', 'Scope and exclusions', 'Functional requirements',
    'Non-functional requirements', 'User workflows', 'Feature specifications',
    'Deliverables', 'Acceptance criteria', 'Technical considerations',
    'Feasibility and constraints', 'Open decisions', 'Client answers',
    'Approval and version history',
  ]) assert.ok(html.includes(heading), `expected PRD screen section ${heading}`)

  assert.ok(html.includes('Dental Clinic Portal'))
  assert.ok(html.includes('>PRD<'))
  assert.ok(html.includes('v2'))
  assert.ok(html.includes('Document status summary'))
  assert.ok(html.includes('Completeness'))
  assert.ok(html.includes('33%'))
  assert.ok(!html.includes('Document completeness'))
  assert.ok(html.includes(sourceQuote))
  assert.ok(html.includes('Email reminders.'))
  assert.ok(html.includes('Not confirmed scope'))
  assert.ok(html.includes('Suggested — awaiting approval'))
  assert.ok(html.includes('Insurance billing integration'))
  assert.ok(html.includes('BR-PRD-V1'))
})

test('does not invent completeness percentage when there are zero tracked requirements', () => {
  const model = prd.buildPrdDocumentModel({
    brief_id: 'BR-EMPTY',
    brief_version: 1,
    draft_status: 'draft_awaiting_client_review',
    created_at: '2026-01-02T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
    original_request: 'Short note.',
    requirements: [],
    clarification_questions: [],
    deliverables: [],
    out_of_scope: [],
    unresolved_decisions: [],
    missing_information: [],
    technical_suggestions: [],
    brief: { title: 'Empty PRD', overview: 'Overview', scope: 'Scope', acceptance_criteria: [] },
  })
  assert.equal(model.metrics.completenessPercent, null)
  assert.equal(model.metrics.totalRequirements, 0)
})

test('edit payload and dirty detection normalize lines without touching read-only requirement fields', () => {
  const baseline = {
    title: 'Clinic PRD',
    overview: 'Summary text',
    scope: 'In scope',
    deliverables: ['Booking site'],
    acceptance_criteria: ['Works on mobile'],
    out_of_scope: ['Payments'],
  }
  const builtSame = prd.buildBriefEditsPayload(
    { brief: { title: 'Clinic PRD', overview: 'Summary text', scope: 'In scope' } },
    ' Booking site \n\n',
    'Works on mobile\n',
    'Payments',
  )
  assert.equal(prd.areBriefEditsEqual(baseline, builtSame), true)
  const builtChanged = prd.buildBriefEditsPayload(
    { brief: { title: 'Clinic PRD v2', overview: 'Summary text', scope: 'In scope' } },
    'Booking site',
    'Works on mobile',
    'Payments',
  )
  assert.equal(prd.areBriefEditsEqual(baseline, builtChanged), false)
  assert.deepEqual(Object.keys(builtChanged).sort(), [
    'acceptance_criteria', 'deliverables', 'out_of_scope', 'overview', 'scope', 'title',
  ])
})

test('renders the PRD and printable document with cover section, tables, evidence, answers, and pending states', () => {
  const sourceQuote = 'Patients can request appointments.'
  const brief = {
    brief_id: 'BR-PRD-2',
    brief_version: 1,
    draft_status: 'draft_awaiting_client_review',
    created_at: '2026-01-02T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
    original_request: 'A clinic appointment website.',
    requirements: [{ id: 'REQ-001', status: 'confirmed', requirement: 'Patients can request appointments', source_quote: sourceQuote, client_answer: null }],
    clarification_questions: [{ question: 'Which confirmation method?', related_requirement_id: 'DEC-001', answer: 'Email.' }],
    deliverables: ['Clinic website'],
    out_of_scope: [],
    unresolved_decisions: [],
    missing_information: [],
    technical_suggestions: ['Consider a hosted calendar.'],
    brief: { title: 'Clinic site', overview: 'Clinic information and appointment requests.', scope: 'A website for clinic information.', acceptance_criteria: [] },
  }
  const html = renderToStaticMarkup(React.createElement(prdEditor.PrdPrintMarkup, { brief }))

  for (const heading of [
    'Product Requirements Document', 'Document information', 'Project overview',
    'Problem statement and objectives', 'Target users', 'Scope and exclusions',
    'Functional requirements', 'Non-functional requirements', 'User workflows',
    'Feature specifications', 'Deliverables', 'Acceptance criteria',
    'Technical considerations', 'Feasibility and constraints', 'Open decisions',
    'Client answers', 'Approval and version history',
  ]) assert.ok(html.includes(heading), `expected printed PRD section ${heading}`)
  assert.ok(html.includes('brief-print-cover'))
  assert.ok(html.includes('brief-print-brand'))
  assert.ok(html.includes('brief-print-meta'))
  assert.ok(html.includes('brief-print-table'))
  assert.ok(html.includes('brief-print-requirement'))
  assert.ok(html.includes('brief-print-answer'))
  assert.ok(html.includes('brief-print-advisory'))
  assert.ok(!html.includes('Edit PRD'))
  assert.ok(!html.includes('Navigate PRD sections'))
  assert.ok(html.includes(sourceQuote))
  assert.ok(html.includes('Email.'))
  assert.ok(html.includes('Suggested — awaiting approval'))
  assert.ok(html.includes('Not specified'))
  assert.ok(!html.includes('undefined'))
})

test('older saved brief shape maps safely to PRD placeholders', () => {
  const model = prd.buildPrdDocumentModel({
    brief_id: 'BR-OLD',
    created_at: '2025-12-01T00:00:00Z',
    original_request: 'An earlier brief.',
    requirements: [{ id: 'REQ-1', status: 'missing', requirement: 'Admin access', reason: 'Not selected.', source_quote: null, client_answer: null }],
    deliverables: [],
    brief: { title: 'Old project', overview: 'Earlier overview.', scope: 'Earlier scope.' },
  })
  assert.equal(model.title, 'Old project')
  assert.equal(model.version, null)
  assert.equal(model.missing[0].id, 'REQ-1')
  assert.equal(model.unresolved[0].description, 'Admin access')
  assert.equal(model.acceptanceCriteria.length, 0)
  assert.notEqual(model.updatedAt, 'Not available')
})

test('refreshing a session with a linked draft retrieves its persisted brief', async () => {
  const calls = []
  const session = { session_id: 'session-saved', generated_brief_id: 'BR-SAVED' }
  const brief = { brief_id: 'BR-SAVED', brief: { title: 'Saved PRD' } }
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init.method })
    return new Response(JSON.stringify(url.endsWith('/generate-brief') ? brief : session), { status: 200 })
  }

  const reopened = await api.getClarificationSession('session-saved')
  assert.equal(reopened.generated_brief_id, 'BR-SAVED')
  const persistedBrief = await api.generateClarificationBrief(reopened.session_id)
  assert.equal(persistedBrief.brief_id, 'BR-SAVED')
  assert.deepEqual(calls.map((call) => call.method), [undefined, 'POST'])
})

test('print action invokes the browser print API synchronously', () => {
  let printCalls = 0
  globalThis.window = { print: () => { printCalls += 1 } }

  print.requestBriefPrint()
  assert.equal(printCalls, 1)
})

test('print action reports when the browser print API is unavailable', () => {
  globalThis.window = {}
  assert.throws(print.requestBriefPrint, /does not provide printing/)
})

test('surfaces safe backend API error messages', async () => {
  globalThis.fetch = async () => new Response(
    JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Clarification session was not found' } }),
    { status: 404 },
  )
  await assert.rejects(api.getClarificationSession('missing'), /Clarification session was not found/)
})

test('reports a connection error without falling back to demo questions', async () => {
  globalThis.fetch = async () => { throw new TypeError('network details') }
  await assert.rejects(api.createClarificationSession('An online store'), /Check that the backend is running/)
})

test('stores recent session IDs as reopenable references', () => {
  const storage = new Map()
  globalThis.window = {
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
  }
  const session = { session_id: 'session-1', original_request: 'An online store' }

  api.rememberClarificationSession(session)
  assert.deepEqual(api.getRecentClarificationSessions(), [
    { sessionId: 'session-1', projectDescription: 'An online store' },
  ])
})

function buildSampleFeasibilityReport(overrides = {}) {
  return {
    overall_verdict: 'feasible_with_risks',
    verdict_summary: 'Booking portal is technically feasible within scope with two open risks.',
    information_gaps: ['Clarify SMS provider credentials for Q-002.'],
    technical_feasibility: {
      status: 'risk_identified',
      complexity_level: 'medium',
      risk_severity: 'medium',
      summary: 'Web booking calendar and role separation are straightforward with standard reminders.',
      technical_constraints: ['Clinic schedule timezone consistency'],
      implementation_challenges: ['Prevent double booking across concurrent staff edits'],
      evidence_refs: [
        {
          requirement_id: 'REQ-001',
          question_id: null,
          information_source: 'original_request',
          source_quote: 'Patients can book doctor appointments online.',
          answer_excerpt: null,
          verified: true,
        },
      ],
    },
    budget_feasibility: {
      status: 'insufficient_information',
      budget_provided: false,
      stated_budget: null,
      vague_preference_noted: 'affordable',
      budget_evidence: null,
      summary: 'Client asked for an affordable build without specifying a numeric budget.',
      cost_drivers: ['Automated reminder notifications'],
      risks: ['No numeric ceiling to evaluate vendor costs'],
    },
    timeline_feasibility: {
      status: 'feasible',
      deadline_provided: true,
      stated_deadline: '8 weeks',
      vague_preference_noted: null,
      deadline_evidence: {
        requirement_id: null,
        question_id: 'Q-001',
        information_source: 'client_answer',
        source_quote: null,
        answer_excerpt: 'Launch in 8 weeks.',
        verified: true,
      },
      summary: 'An 8-week schedule accommodates core booking and email confirmation.',
      critical_path_risks: [],
    },
    dependency_analysis: {
      status: 'risk_identified',
      risk_severity: 'medium',
      summary: 'Notification delivery depends on an external messaging provider.',
      dependencies: [
        {
          name: 'Transactional notification gateway',
          category: 'external_api',
          necessity: 'required_by_scope',
          reason: 'Required to send automated appointment reminders.',
          evidence_refs: [],
        },
      ],
    },
    conflict_detection: {
      status: 'risk_identified',
      summary: 'One scope-vs-budget ambiguity identified.',
      conflicts: [
        {
          id: 'CONF-001',
          conflict_type: 'scope_vs_budget',
          severity: 'high',
          description: 'SMS notifications were requested while budget expectations remain unquantified.',
          plain_language_impact: 'Per-message gateway charges may exceed unstated cost expectations.',
          related_requirement_ids: ['REQ-001', 'DEC-002'],
          evidence_refs: [],
        },
      ],
    },
    recommendations: [
      {
        id: 'REC-001',
        category: 'phased_delivery',
        title: 'Start with email reminders before paid SMS',
        recommendation: 'Launch with email confirmation in phase 1 and enable SMS once budget limits are confirmed.',
        plain_language_risk_addressed: 'Controls recurring messaging costs until budget approval.',
        target_dimension: 'conflicts',
        related_requirement_ids: ['DEC-002'],
        source_references: [
          {
            doc_id: 'kb-clinic-appointments',
            title: 'Clinic Appointment Booking Reference',
            source: 'BriefReady Knowledge Base',
            source_type: 'approved_template',
          },
        ],
        origin: 'ai_recommendation',
        approved_by_client: false,
      },
    ],
    knowledge_retrieval_status: 'ok',
    knowledge_references_used: [
      {
        doc_id: 'kb-clinic-appointments',
        title: 'Clinic Appointment Booking Reference',
        source: 'BriefReady Knowledge Base',
        source_type: 'approved_template',
      },
    ],
    disclaimer: 'Advisory feasibility assessment only. Recommendations do not alter confirmed client requirements.',
    report_id: 'FEAS-SESSION1-V001',
    report_version: 1,
    session_id: 'session-1',
    session_revision: 2,
    generated_brief_id: 'BR-1',
    stated_budget_override: null,
    stated_deadline_override: null,
    context_hash: 'hash-1',
    is_stale: false,
    stale_reason: null,
    created_at: '2026-02-01T10:00:00Z',
    updated_at: '2026-02-01T10:00:00Z',
    ...overrides,
  }
}

test('feasibility API methods handle 200, 404 empty, assess, force_refresh reassess, and error status codes', async () => {
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    const csrf = csrfMockResponse(url, init)
    if (csrf) return csrf
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined })
    if (url.includes('/session-missing/')) {
      return new Response(JSON.stringify({ detail: 'No feasibility report exists' }), { status: 404 })
    }
    if (url.includes('/session-conflict/')) {
      return new Response(JSON.stringify({ detail: 'Clarification session changed' }), { status: 409 })
    }
    if (url.includes('/session-422/')) {
      return new Response(JSON.stringify({ detail: [{ msg: 'String should have at most 200 characters' }] }), { status: 422 })
    }
    if (url.includes('/session-503/')) {
      return new Response(JSON.stringify({ detail: 'AI feasibility service is unavailable' }), { status: 503 })
    }
    if (url.includes('/session-502/')) {
      return new Response(JSON.stringify({ error: {
        code: 'AI_PROCESSING_ERROR',
        message: 'Feasibility assessment returned invalid output',
        details: { stage: 'ai_generation', validation_fields: ['recommendations.0.category'] },
      } }), { status: 502 })
    }
    return new Response(JSON.stringify(buildSampleFeasibilityReport()), { status: 200 })
  }

  assert.equal(await api.getSessionFeasibility('session-missing'), null)
  const fetched = await api.getSessionFeasibility('session-1')
  assert.equal(fetched.overall_verdict, 'feasible_with_risks')

  await api.assessSessionFeasibility('session-1', { stated_budget: ' $12,000 ', stated_deadline: ' 8 weeks ' })
  await api.reassessSessionFeasibility('session-1', { stated_budget: '$15,000' })

  assert.deepEqual(calls.slice(2), [
    {
      url: `${BASE_URL}/api/v1/clarification-sessions/session-1/feasibility`,
      method: 'POST',
      body: { force_refresh: false, stated_budget: '$12,000', stated_deadline: '8 weeks' },
    },
    {
      url: `${BASE_URL}/api/v1/clarification-sessions/session-1/feasibility`,
      method: 'POST',
      body: { force_refresh: true, stated_budget: '$15,000' },
    },
  ])

  await assert.rejects(
    api.reassessSessionFeasibility('session-conflict'),
    (err) => {
      assert.match(feasibility.safeFeasibilityErrorMessage(err, 'fallback'), /Clarification answers changed/)
      return true
    },
  )
  await assert.rejects(
    api.assessSessionFeasibility('session-422'),
    /String should have at most 200 characters/,
  )
  await assert.rejects(
    api.assessSessionFeasibility('session-503'),
    (err) => {
      assert.match(feasibility.safeFeasibilityErrorMessage(err, 'fallback'), /temporarily unavailable/)
      return true
    },
  )
  await assert.rejects(
    api.assessSessionFeasibility('session-502'),
    (err) => {
      const message = feasibility.safeFeasibilityErrorMessage(err, 'fallback')
      assert.match(message, /recommendations\.0\.category/)
      assert.match(message, /AI generation/i)
      return true
    },
  )
  assert.equal(feasibility.formatBudgetOverride(' 20000 ', 'INR'), 'INR 20000')
  assert.equal(feasibility.formatBudgetOverride(' ', 'INR'), undefined)
})

test('renders empty feasibility state with Generate Feasibility Report action', () => {
  const html = renderToStaticMarkup(React.createElement(feasibilityDash.FeasibilityDashboard, {
    sessionId: 'session-1',
    report: null,
  }))
  assert.ok(html.includes('No feasibility report has been generated yet'))
  assert.ok(html.includes('Generate Feasibility Report'))
  assert.ok(html.includes('Provide budget / deadline'))
})

test('renders every possible feasibility verdict without inventing values', () => {
  const expectedVerdicts = [
    ['feasible', 'Feasible'],
    ['feasible_with_risks', 'Feasible with risks'],
    ['at_risk', 'At risk'],
    ['infeasible', 'Infeasible'],
    ['insufficient_information', 'Insufficient information'],
  ]
  for (const [verdict, label] of expectedVerdicts) {
    const html = renderToStaticMarkup(React.createElement(feasibilityDash.FeasibilityDashboard, {
      sessionId: 'session-1',
      report: buildSampleFeasibilityReport({ overall_verdict: verdict }),
    }))
    assert.ok(html.includes(label), `expected verdict label ${label}`)
  }
})

test('renders dimensions, qualitative preferences, risks, AI recommendation labels, stale notice, and question links', () => {
  const report = buildSampleFeasibilityReport({
    is_stale: true,
    stale_reason: 'Client answered Q-002 after report generation.',
  })
  const session = {
    session_id: 'session-1',
    requirements: [{ id: 'DEC-002', requirement: 'SMS provider', status: 'missing', active: true }],
    questions: [
      { id: 'Q-002', requirement_id: 'DEC-002', question: 'Which SMS provider should send reminders?', active: true },
    ],
  }
  const html = renderToStaticMarkup(React.createElement(feasibilityDash.FeasibilityDashboard, {
    sessionId: 'session-1',
    report,
    session,
    onJumpToQuestion: () => {},
  }))

  for (const text of [
    'This feasibility report is stale',
    'Client answered Q-002 after report generation.',
    'Reassess now',
    'Technical feasibility',
    'Budget feasibility',
    'Timeline feasibility',
    'Dependencies',
    'Conflicts and risks',
    'Risk identified',
    'Insufficient information',
    'Qualitative preference only (not a numeric budget)',
    'affordable',
    '8 weeks',
    'CONF-001',
    'Start with email reminders before paid SMS',
    'AI suggestion — awaiting client approval',
    'Clinic Appointment Booking Reference',
    'kb-clinic-appointments',
    'Clarify SMS provider credentials for Q-002.',
    'Answer question',
  ]) assert.ok(html.includes(text), `expected dashboard text: ${text}`)
})

test('PRD editor and PDF print show Not assessed when empty, and render saved/stale feasibility accurately', () => {
  const brief = {
    brief_id: 'BR-FEAS-1',
    brief_version: 2,
    clarification_session_id: 'session-1',
    draft_status: 'draft_awaiting_client_review',
    created_at: '2026-01-02T00:00:00Z',
    updated_at: '2026-01-03T00:00:00Z',
    original_request: 'Clinic booking site.',
    requirements: [{ id: 'REQ-001', status: 'confirmed', requirement: 'Online booking', source_quote: 'Book online.', client_answer: null }],
    clarification_questions: [],
    deliverables: ['Booking website'],
    out_of_scope: [],
    unresolved_decisions: [],
    missing_information: [],
    technical_suggestions: [],
    brief: { title: 'Clinic Portal', overview: 'Overview.', scope: 'Scope.', acceptance_criteria: [] },
  }

  const prdEmptyHtml = renderToStaticMarkup(React.createElement(prdEditor.PrdBriefEditor, {
    sessionId: 'session-1',
    initialBrief: brief,
    feasibilityReport: null,
    onSaved: () => {},
  }))
  assert.ok(prdEmptyHtml.includes('Not assessed yet'))

  const printEmptyHtml = renderToStaticMarkup(React.createElement(prdEditor.PrdPrintMarkup, {
    brief,
    feasibilityReport: null,
  }))
  assert.ok(printEmptyHtml.includes('Not assessed'))

  const staleReport = buildSampleFeasibilityReport({
    report_version: 4,
    is_stale: true,
    stale_reason: 'Scope changed after report v4.',
  })
  const prdWithFeasHtml = renderToStaticMarkup(React.createElement(prdEditor.PrdBriefEditor, {
    sessionId: 'session-1',
    initialBrief: brief,
    feasibilityReport: staleReport,
    onSaved: () => {},
  }))
  assert.ok(prdWithFeasHtml.includes('Feasible with risks'))
  assert.ok(prdWithFeasHtml.includes('v4'))
  assert.ok(prdWithFeasHtml.includes('Stale feasibility report'))
  assert.ok(prdWithFeasHtml.includes('AI suggestion — awaiting client approval'))
  assert.ok(prdWithFeasHtml.includes('Transactional notification gateway'))

  const printWithFeasHtml = renderToStaticMarkup(React.createElement(prdEditor.PrdPrintMarkup, {
    brief,
    feasibilityReport: staleReport,
  }))
  assert.ok(printWithFeasHtml.includes('Historical assessment — stale'))
  assert.ok(printWithFeasHtml.includes('Scope changed after report v4.'))
  assert.ok(printWithFeasHtml.includes('Version 4'))
  assert.ok(printWithFeasHtml.includes('AI suggestion — awaiting client approval'))
  assert.ok(printWithFeasHtml.includes('Clinic Appointment Booking Reference'))
})

test('normalizes incomplete legacy feasibility reports without missing-field crashes', () => {
  const normalized = feasibility.normalizeFeasibilityReport({
    overall_verdict: 'insufficient_information',
    technical_feasibility: { status: 'insufficient_information', complexity_level: 'insufficient_information', summary: 'Minimal' },
  })
  const html = renderToStaticMarkup(React.createElement(feasibilityDash.FeasibilityDashboard, {
    sessionId: 'session-legacy',
    report: normalized,
  }))
  assert.ok(html.includes('Insufficient information'))
  assert.ok(!html.includes('undefined'))
})

test('renders freelancer assignment panel and read-only PRD / Feasibility controls cleanly', () => {
  const assignHtml = renderToStaticMarkup(React.createElement(freelancerPanel.FreelancerAssignmentPanel, {
    sessionId: 'session-1',
  }))
  assert.ok(assignHtml.includes('Discover &amp; Assign Freelancers'))
  assert.ok(assignHtml.includes('Loading current project assignments'))

  const brief = {
    brief_id: 'BR-RO-1',
    brief_version: 1,
    clarification_session_id: 'session-1',
    draft_status: 'draft_awaiting_client_review',
    created_at: '2026-01-02T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
    original_request: 'Clinic site.',
    requirements: [{ id: 'REQ-001', status: 'confirmed', requirement: 'Booking', source_quote: 'Book visits.', client_answer: null }],
    clarification_questions: [],
    deliverables: ['Website'],
    out_of_scope: [],
    unresolved_decisions: [],
    missing_information: [],
    technical_suggestions: [],
    brief: { title: 'Clinic', overview: 'Overview.', scope: 'Scope.', acceptance_criteria: [] },
  }
  const readOnlyPrd = renderToStaticMarkup(React.createElement(prdEditor.PrdBriefEditor, {
    sessionId: 'session-1',
    initialBrief: brief,
    readOnly: true,
    onSaved: () => {},
  }))
  assert.ok(readOnlyPrd.includes('Read-only'))
  assert.ok(!readOnlyPrd.includes('Edit PRD'))
  assert.ok(readOnlyPrd.includes('Print'))

  const readOnlyFeasEmpty = renderToStaticMarkup(React.createElement(feasibilityDash.FeasibilityDashboard, {
    sessionId: 'session-1',
    report: null,
    readOnly: true,
  }))
  assert.ok(!readOnlyFeasEmpty.includes('Generate Feasibility Report'))
  assert.ok(readOnlyFeasEmpty.includes('Only the project owner or an admin can generate or refresh a feasibility assessment.'))

  const readOnlyFeasStale = renderToStaticMarkup(React.createElement(feasibilityDash.FeasibilityDashboard, {
    sessionId: 'session-1',
    report: buildSampleFeasibilityReport({ is_stale: true }),
    readOnly: true,
  }))
  assert.ok(!readOnlyFeasStale.includes('Reassess now'))
})

test('Phase 6 admin console UI and client API requests', async () => {
  const adminConsole = await vite.ssrLoadModule('/components/app/admin-console.tsx')
  const directoryHtml = renderToStaticMarkup(React.createElement(adminConsole.AdminUserDirectoryPanel, {
    currentAdminId: 'admin-1',
  }))
  assert.ok(directoryHtml.includes('User directory'))
  assert.ok(directoryHtml.includes('Recent Security &amp; Assignment Audit Events'))

  const adoptHtml = renderToStaticMarkup(React.createElement(adminConsole.LegacyOwnerAdoptionControl, {
    sessionId: 'legacy-session-1',
    activeClients: [
      {
        id: 'client-1',
        full_name: 'Alice Client',
        email: 'alice@example.com',
        role: 'CLIENT',
        status: 'ACTIVE',
        assigned_project_count: 0,
        owned_project_count: 1,
      },
    ],
    onAdopted: () => {},
  }))
  assert.ok(adoptHtml.includes('Adopt ownerless legacy project'))
  assert.ok(adoptHtml.includes('Alice Client (alice@example.com)'))

  // Phase 6 admin API client endpoints send CSRF headers on mutations and filter query params on reads
  const calls = []
  const previousFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init })
    if (String(url).includes('/api/v1/admin/users?')) {
      return new Response(
        JSON.stringify({ items: [], total: 0, offset: 0, limit: 20 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (String(url).includes('/api/v1/admin/users/user-9/status')) {
      return new Response(
        JSON.stringify({
          id: 'user-9',
          full_name: 'Bob Freelancer',
          email: 'bob@example.com',
          role: 'FREELANCER',
          status: 'INACTIVE',
          assigned_project_count: 1,
          owned_project_count: 0,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (String(url).includes('/api/v1/admin/projects/legacy-9/owner')) {
      return new Response(
        JSON.stringify({
          audit_id: 'audit-9',
          event: 'legacy_project_ownership_adopted',
          actor_id: 'admin-1',
          session_id: 'legacy-9',
          target_user_id: 'client-1',
          outcome: 'committed',
          timestamp: '2026-12-07T00:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    return new Response(
      JSON.stringify({ items: [], total: 0, offset: 0, limit: 30 }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  try {
    await api.listAdminUsers({ search: 'alice', role: 'CLIENT', status: 'ACTIVE', offset: 0, limit: 20 })
    await api.updateUserAccountStatus('user-9', { status: 'INACTIVE', reason: 'Offboarding' })
    await api.adoptLegacyProjectOwner('legacy-9', { owner_id: 'client-1', reason: 'Verified contract' })
    await api.listSecurityAuditLogs({ offset: 0, limit: 30 })

    assert.equal(calls[0].url, `${BASE_URL}/api/v1/admin/users?offset=0&limit=20&search=alice&role=CLIENT&status=ACTIVE`)
    assert.equal(calls[1].url, `${BASE_URL}/api/v1/admin/users/user-9/status`)
    assert.equal(calls[1].init.method, 'PUT')
    assert.equal(calls[1].init.headers['X-CSRF-Token'], 'test-csrf')
    assert.equal(calls[2].url, `${BASE_URL}/api/v1/admin/projects/legacy-9/owner`)
    assert.equal(calls[2].init.method, 'POST')
    assert.equal(calls[2].init.headers['X-CSRF-Token'], 'test-csrf')
    assert.equal(calls[3].url, `${BASE_URL}/api/v1/admin/audit-logs?offset=0&limit=30`)
  } finally {
    globalThis.fetch = previousFetch
  }
})

test('renders KpiCard with description, footnote, numeric counter, and tone styling', async () => {
  const kpi = await vite.ssrLoadModule('/components/app/kpi-card.tsx')
  const { CheckCircle2 } = await import('lucide-react')
  const html = renderToStaticMarkup(React.createElement(kpi.KpiCard, {
    label: 'Clarifications Answered',
    value: 8,
    numericValue: 8,
    valueSuffix: '/ 10',
    description: 'Client answers recorded on sessions',
    footnote: 'Across visible projects',
    tone: 'brand',
    icon: CheckCircle2,
  }))
  assert.ok(html.includes('Clarifications Answered'))
  assert.ok(html.includes('/ 10'))
  assert.ok(html.includes('border-t-brand'))
  assert.ok(html.includes('Client answers recorded on sessions'))
  assert.ok(html.includes('Across visible projects'))
})

test('automatically refreshes CSRF token and retries once on 403 CSRF validation failed', async () => {
  authApi.clearCachedCsrfToken()
  let csrfCount = 0
  let postCount = 0
  let nonCsrfPostCount = 0
  const previousFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url)
    if (target.endsWith('/api/v1/auth/csrf')) {
      csrfCount += 1
      return new Response(
        JSON.stringify({ csrf_token: `csrf-v${csrfCount}` }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (target.includes('/clarification-sessions/sess-csrf/feasibility')) {
      postCount += 1
      if (postCount === 1) {
        return new Response(
          JSON.stringify({ detail: 'CSRF validation failed' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        )
      }
      assert.equal(init.headers['X-CSRF-Token'], 'csrf-v2')
      return new Response(
        JSON.stringify({
          report_id: 'FEAS-1',
          report_version: 1,
          session_id: 'sess-csrf',
          overall_verdict: 'feasible',
          verdict_summary: 'Retried cleanly.',
          information_gaps: [],
          technical_feasibility: { status: 'feasible', complexity_level: 'low', risk_severity: null, summary: 'Simple.', technical_constraints: [], implementation_challenges: [], evidence_refs: [] },
          budget_feasibility: { status: 'insufficient_information', budget_provided: false, stated_budget: null, vague_preference_noted: null, budget_evidence: null, summary: 'No budget.', cost_drivers: [], risks: [] },
          timeline_feasibility: { status: 'insufficient_information', deadline_provided: false, stated_deadline: null, vague_preference_noted: null, deadline_evidence: null, summary: 'No deadline.', critical_path_risks: [] },
          dependency_analysis: { status: 'feasible', assessment_completeness: 'complete', risk_severity: null, summary: 'None.', dependencies: [] },
          conflict_detection: { status: 'feasible', summary: 'None.', conflicts: [] },
          recommendations: [],
          assessed_at: '2026-12-07T00:00:00Z',
          is_stale: false,
          stale_reason: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (target.includes('/clarification-sessions/sess-forbidden/feasibility')) {
      nonCsrfPostCount += 1
      return new Response(
        JSON.stringify({ detail: 'This operation is not permitted for your role' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      )
    }
    return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } })
  }

  try {
    const report = await api.assessSessionFeasibility('sess-csrf')
    assert.equal(report.report_id, 'FEAS-1')
    assert.equal(csrfCount, 2)
    assert.equal(postCount, 2)

    await assert.rejects(
      () => api.assessSessionFeasibility('sess-forbidden'),
      (err) => err instanceof api.ApiRequestError && err.status === 403 && err.message.includes('not permitted'),
    )
    assert.equal(nonCsrfPostCount, 1)
  } finally {
    authApi.clearCachedCsrfToken()
    globalThis.fetch = previousFetch
  }
})
