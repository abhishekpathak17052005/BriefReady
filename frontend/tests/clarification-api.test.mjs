import assert from 'node:assert/strict'
import { after, afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
  server: { middlewareMode: true },
  appType: 'custom',
})
const api = await vite.ssrLoadModule('/lib/clarification-api.ts')
const originalFetch = globalThis.fetch
const originalWindow = globalThis.window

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
    assert.equal(url, 'http://localhost:8000/api/v1/clarification-sessions')
    assert.equal(init.method, 'POST')
    assert.deepEqual(JSON.parse(init.body), { project_description: 'An online store' })
    return new Response(JSON.stringify(response), { status: 201 })
  }

  assert.deepEqual(await api.createClarificationSession('An online store'), response)
})

test('retrieves a session using its session ID', async () => {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'http://localhost:8000/api/v1/clarification-sessions/session%2F1')
    assert.equal(init.method, undefined)
    return new Response(JSON.stringify({ session_id: 'session/1' }), { status: 200 })
  }

  assert.deepEqual(await api.getClarificationSession('session/1'), { session_id: 'session/1' })
})

test('submits an exact answer or optional skip to the answer route', async () => {
  const bodies = []
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'http://localhost:8000/api/v1/clarification-sessions/session-1/answers/Q-001')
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

test('generates and saves the session brief through the clarification APIs', async () => {
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined })
    return new Response(JSON.stringify({ brief_id: 'BR-CS-1' }), { status: 200 })
  }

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
      url: 'http://localhost:8000/api/v1/clarification-sessions/session-1/generate-brief',
      method: 'POST',
      body: undefined,
    },
    {
      url: 'http://localhost:8000/api/v1/clarification-sessions/session-1/brief',
      method: 'PUT',
      body: changes,
    },
  ])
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
