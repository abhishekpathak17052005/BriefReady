import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
  server: { middlewareMode: true },
  appType: 'custom',
})

after(async () => {
  await vite.close()
})

const api = await vite.ssrLoadModule('/lib/clarification-api.ts')
const { ROLE_NAV } = await vite.ssrLoadModule('/components/app/nav-config.ts')
const { roleCanAccessDashboardPath } = await vite.ssrLoadModule('/lib/auth-navigation.ts')
const { ProjectRequestsPage } = await vite.ssrLoadModule('/components/app/project-requests-page.tsx')
const { FreelancerDiscoveryPage } = await vite.ssrLoadModule('/components/app/freelancer-discovery.tsx')

test('Freelancer navigation and RBAC include Project Requests before Assigned Projects', () => {
  const freelancerLinks = ROLE_NAV.FREELANCER.map((item) => item.href)
  assert.deepEqual(freelancerLinks, [
    '/dashboard',
    '/dashboard/project-requests',
    '/dashboard/assigned',
    '/dashboard/project-progress',
    '/dashboard/profile',
    '/dashboard/availability',
  ])
  const reqItem = ROLE_NAV.FREELANCER.find((item) => item.href === '/dashboard/project-requests')
  assert.equal(reqItem?.count, 'pendingRequests')

  assert.equal(roleCanAccessDashboardPath('FREELANCER', '/dashboard/project-requests'), true)
  assert.equal(roleCanAccessDashboardPath('FREELANCER', '/dashboard/project-requests/req-1'), true)
  assert.equal(roleCanAccessDashboardPath('CLIENT', '/dashboard/project-requests'), false)
})

test('ProjectRequestsPage renders header and filters cleanly', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/dashboard/project-requests'] },
      React.createElement(ProjectRequestsPage),
    ),
  )
  assert.ok(html.includes('Project Requests'))
  assert.ok(html.includes('All'))
  assert.ok(html.includes('Pending'))
  assert.ok(html.includes('Negotiating'))
  assert.ok(html.includes('Ready for Agreement'))
  assert.ok(html.includes('Rejected'))
  assert.ok(html.includes('Withdrawn'))
})

test('Clients can navigate to the marketplace and see the provider, rating, and experience filters', () => {
  const path = '/dashboard/find-freelancers'
  assert.ok(ROLE_NAV.CLIENT.some((item) => item.href === path))
  assert.equal(roleCanAccessDashboardPath('CLIENT', path), true)
  assert.equal(roleCanAccessDashboardPath('FREELANCER', path), false)
  const html = renderToStaticMarkup(
    React.createElement(MemoryRouter, { initialEntries: [path] }, React.createElement(FreelancerDiscoveryPage)),
  )
  assert.match(html, /Freelancer Marketplace/)
  assert.match(html, /Development teams/)
  assert.match(html, /Minimum project rating/)
  assert.match(html, /Most experienced/)
})

test('Marketplace sends directory filters and uses the selected provider account for the proposal draft', async () => {
  const calls = []
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  globalThis.document = { cookie: 'briefready_csrf=test-csrf-token' }
  globalThis.fetch = async (url, init) => {
    calls.push([String(url), init])
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  }

  try {
    await api.listFreelancers({ provider_type: 'team', min_rating: 4.5, sort_by: 'rating', min_experience: 4 })
    await api.createOrResumeProposalDraft('project-1', { freelancer_id: 'team-lead-1' })
    assert.ok(calls[0][0].endsWith('/api/v1/users/freelancers?min_experience=4&min_rating=4.5&provider_type=team&sort_by=rating'))
    assert.ok(calls[1][0].endsWith('/api/v1/clarification-sessions/project-1/proposals/draft'))
    assert.deepEqual(JSON.parse(calls[1][1].body), { freelancer_id: 'team-lead-1' })
    assert.equal(calls[1][1].headers['X-CSRF-Token'], 'test-csrf-token')
  } finally {
    globalThis.fetch = originalFetch
    globalThis.document = originalDocument
  }
})

test('Project request API client helpers call expected endpoints and include CSRF headers', async () => {
  const calls = []
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  globalThis.document = { cookie: 'briefready_csrf=test-csrf-token' }
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers || {} })
    return new Response(JSON.stringify({ ok: true, items: [], total: 0, pending_count: 0 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  try {
    await api.sendProjectRequest('sess-1', { freelancer_id: 'fl-1' })
    await api.listSessionProjectRequests('sess-1')
    await api.listFreelancerProjectRequests({ status: 'PENDING', search: 'react' })
    await api.getFreelancerProjectRequest('req-1')
    await api.acceptProjectRequest('req-1')
    await api.rejectProjectRequest('req-1', 'Busy')
    await api.withdrawProjectRequest('req-1', 'Changed')
    await api.submitProjectRequestOffer('req-1', {
      proposed_budget: 50000,
      currency: 'INR',
      proposed_duration: 20,
      proposed_duration_unit: 'days',
      message: 'Counter offer',
    })
    await api.decideProjectRequestOffer('req-1', 'off-1', 'ACCEPTED')
    await api.listProjectRequestMessages('req-1')
    await api.sendProjectRequestMessage('req-1', 'Hello', 'idem-1')
    await api.markProjectRequestMessagesRead('req-1')

    assert.equal(calls.length, 12)
    assert.equal(calls[0].method, 'POST')
    assert.ok(calls[0].url.endsWith('/api/v1/clarification-sessions/sess-1/project-requests'))
    assert.equal(calls[0].headers['X-CSRF-Token'], 'test-csrf-token')
    assert.ok(calls[2].url.endsWith('/api/v1/freelancer/project-requests?status=PENDING&search=react'))
    assert.ok(calls[4].url.endsWith('/api/v1/project-requests/req-1/accept'))
    assert.equal(calls[8].method, 'POST')
    assert.ok(calls[8].url.endsWith('/api/v1/project-requests/req-1/offers/off-1/accept'))
    assert.ok(calls[10].url.endsWith('/api/v1/project-requests/req-1/messages'))
  } finally {
    globalThis.fetch = originalFetch
    globalThis.document = originalDocument
  }
})
