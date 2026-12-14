import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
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
const { safeFeasibilityErrorMessage } = await vite.ssrLoadModule('/lib/feasibility.ts')

test('deletion and execution recovery API helpers hit expected endpoints, send CSRF headers, and preserve requestId', async () => {
  const calls = []
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  globalThis.document = { cookie: 'briefready_csrf=test-csrf-token' }

  globalThis.fetch = async (url, init = {}) => {
    const urlStr = String(url)
    calls.push({ url: urlStr, method: init.method || 'GET', headers: init.headers || {} })

    if (urlStr.endsWith('/clarification-sessions/sess-locked')) {
      return new Response(
        JSON.stringify({
          error: {
            code: 'CONFLICT',
            message: 'Permanent deletion is unavailable because records are legally retained.',
            request_id: 'req-lock-409',
          },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req-lock-409' } },
      )
    }

    return new Response(
      JSON.stringify({
        session_id: 'sess-1',
        job_id: 'DEL-123',
        status: 'COMPLETED',
        deleted_counts: { clarification_sessions: 1 },
        deleted_files_count: 1,
        message: 'Deleted',
        project_activated: true,
        execution_status: 'IN_PROGRESS',
        timeline_operation_status: 'COMPLETED',
        attempt_count: 1,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const originalWindow = globalThis.window
  const storageMap = new Map()
  const storageStub = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => { storageMap.set(k, String(v)) },
    removeItem: (k) => { storageMap.delete(k) },
  }
  globalThis.window = { localStorage: storageStub, sessionStorage: storageStub }
  api.rememberClarificationSession({ session_id: 'sess-1', original_request: 'To delete' })
  api.rememberClarificationSession({ session_id: 'sess-keep', original_request: 'Keep me' })

  try {
    const del = await api.deleteClarificationSession('sess-1')
    assert.equal(del.status, 'COMPLETED')
    assert.equal(calls[0].method, 'DELETE')
    assert.ok(calls[0].url.endsWith('/api/v1/clarification-sessions/sess-1'))
    assert.equal(calls[0].headers['X-CSRF-Token'], 'test-csrf-token')
    assert.deepEqual(
      api.getRecentClarificationSessions().map((x) => x.sessionId),
      ['sess-keep'],
    )

    const status = await api.getProjectActivationStatus('sess-1')
    assert.equal(status.timeline_operation_status, 'COMPLETED')
    assert.equal(calls[1].method, 'GET')
    assert.ok(calls[1].url.endsWith('/api/v1/project-progress/sess-1/activation-status'))

    const retry = await api.retryProjectTimeline('sess-1')
    assert.equal(retry.timeline_operation_status, 'COMPLETED')
    assert.equal(calls[2].method, 'POST')
    assert.ok(calls[2].url.endsWith('/api/v1/project-progress/sess-1/retry-timeline'))
    assert.equal(calls[2].headers['X-CSRF-Token'], 'test-csrf-token')

    await assert.rejects(
      () => api.deleteClarificationSession('sess-locked'),
      (err) => err instanceof api.ApiRequestError && err.status === 409 && err.requestId === 'req-lock-409',
    )
  } finally {
    globalThis.fetch = originalFetch
    globalThis.document = originalDocument
    globalThis.window = originalWindow
  }
})

test('activation distinguishes a missing API route from a missing project', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  globalThis.document = { cookie: 'briefready_csrf=test-csrf-token' }

  globalThis.fetch = async (url) => {
    const missingProject = String(url).includes('/missing-project/')
    return new Response(
      JSON.stringify({
        error: {
          code: 'NOT_FOUND',
          message: missingProject ? 'Project was not found' : 'Not Found',
          request_id: 'req-404',
        },
      }),
      { status: 404 },
    )
  }

  try {
    for (const activate of [api.startWorkingOnProject, api.retryProjectTimeline]) {
      await assert.rejects(
        () => activate('available-project'),
        (err) => err instanceof api.ApiRequestError && err.status === 404
          && err.requestId === 'req-404' && err.message.includes('same release'),
      )
      await assert.rejects(
        () => activate('missing-project'),
        (err) => err instanceof api.ApiRequestError && err.message === 'Project was not found',
      )
    }
  } finally {
    globalThis.fetch = originalFetch
    globalThis.document = originalDocument
  }
})

test('saved feasibility storage errors retain the backend diagnostic', () => {
  const message = 'Saved feasibility report is invalid'
  const error = new api.ApiRequestError(message, 503, 'DATABASE_ERROR', undefined, 'req-feasibility')
  assert.equal(
    safeFeasibilityErrorMessage(error, 'Saved report could not be loaded.'),
    `${message} (Request ID: req-feasibility)`,
  )
})
