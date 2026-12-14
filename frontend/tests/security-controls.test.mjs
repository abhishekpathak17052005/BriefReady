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
const authApi = await vite.ssrLoadModule('/lib/auth-api.ts')
const authProvider = await vite.ssrLoadModule('/components/auth/auth-provider.tsx')
const projectApi = await vite.ssrLoadModule('/lib/clarification-api.ts')
const settingsMod = await vite.ssrLoadModule('/components/app/settings-panel.tsx')

const originalFetch = globalThis.fetch
const originalWindow = globalThis.window
const originalDocument = globalThis.document

afterEach(() => {
  globalThis.fetch = originalFetch
  globalThis.window = originalWindow
  globalThis.document = originalDocument
  authApi.clearCachedCsrfToken()
  authApi.clearUserCache()
})

after(async () => {
  await vite.close()
})

test('Email OTP MFA, session revocation APIs, and SettingsPanel security sections render and call expected routes', async () => {
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/api/v1/auth/csrf')) {
      assert.equal(init.credentials, 'include')
      return new Response(JSON.stringify({ csrf_token: 'test-csrf' }), { status: 200 })
    }
    calls.push({ url: String(url), method: init.method ?? 'GET', csrf: init.headers?.['X-CSRF-Token'] })
    if (String(url).endsWith('/api/v1/auth/login')) {
      return new Response(JSON.stringify({
        user: null,
        mfa_required: true,
        challenge_token: 'chal-tok-12345678901234567890',
        masked_email: 'ma***@example.com',
        expires_in_seconds: 600,
      }), { status: 200 })
    }
    if (String(url).endsWith('/api/v1/auth/mfa/verify-login')) {
      return new Response(JSON.stringify({
        user: { id: 'u-1', full_name: 'Maya', email: 'maya@example.com', role: 'CLIENT', status: 'ACTIVE', mfa_enabled: true },
      }), { status: 200 })
    }
    if (String(url).endsWith('/api/v1/auth/sessions')) {
      return new Response(JSON.stringify({ items: [] }), { status: 200 })
    }
    return new Response(JSON.stringify({ message: 'Session revoked' }), { status: 200 })
  }

  const loginRes = await authApi.login({ email: 'maya@example.com', password: 'Password123' })
  assert.equal(loginRes.mfa_required, true)
  const verified = await authApi.verifyMfaLogin({ challenge_token: loginRes.challenge_token, code: '654321' })
  assert.equal(verified.user.mfa_enabled, true)

  const sessionsRes = await authApi.listActiveSessions()
  assert.deepEqual(sessionsRes.items, [])
  await authApi.revokeSession('sess-pub-1')
  await authApi.revokeOtherSessions()
  await authApi.revokeAllSessions()
  assert.equal(calls.find((c) => c.method === 'DELETE')?.url.endsWith('/api/v1/auth/sessions/sess-pub-1'), true)
  assert.equal(calls.some((c) => c.url.endsWith('/api/v1/auth/sessions/revoke-others') && c.csrf === 'test-csrf'), true)
  assert.equal(calls.some((c) => c.url.endsWith('/api/v1/auth/sessions/revoke-all') && c.csrf === 'test-csrf'), true)

  const settingsHtml = renderToStaticMarkup(
    React.createElement(
      authProvider.AuthProvider,
      null,
      React.createElement(settingsMod.SettingsPanel),
    ),
  )
  assert.ok(settingsHtml.includes('Two-Factor Authentication (Email OTP)'))
  assert.ok(settingsHtml.includes('Active Server Sessions'))
  assert.ok(settingsHtml.includes('AES-256-GCM'))
})

test('Public demo keeps project requests on the selected role and asks the workspace to recheck expired sessions', async () => {
  const storage = new Map()
  const browser = new EventTarget()
  browser.sessionStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  }
  globalThis.window = browser
  let rechecks = 0
  browser.addEventListener(authApi.SESSION_RECHECK_EVENT, () => { rechecks += 1 })
  const user = { id: 'demo-client', full_name: 'Demo Client', email: 'client@demo.example', role: 'CLIENT', status: 'ACTIVE' }
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url)
    if (path.endsWith('/auth/logout')) return json({ message: 'Logged out' })
    assert.equal(init.headers?.['X-BriefReady-Demo-Role'], 'client')
    if (path.endsWith('/auth/csrf')) return json({ csrf_token: 'client-token' })
    if (path.endsWith('/auth/public-demo/client')) return json({ user })
    if (path.endsWith('/auth/me')) return json({ user })
    if (path.endsWith('/clarification-sessions')) {
      assert.equal(init.headers?.['X-CSRF-Token'], 'client-token')
      return json({ session_id: 'demo-project' }, 201)
    }
    return json({ detail: 'Authentication required' }, 401)
  }
  try {
    assert.deepEqual(await authApi.demoLogin('client', true), { user })
    assert.equal(storage.get('briefready:demo-role'), 'client')
    assert.equal((await projectApi.createClarificationSession('Create a project gallery for our architecture studio.')).session_id, 'demo-project')
    await assert.rejects(projectApi.listFreelancers(), { status: 401 })
    assert.equal(rechecks, 1)
  } finally {
    // Signing in with a regular account clears the tab's demo role.
    globalThis.fetch = async () => json({ user })
    await authApi.login({ email: user.email, password: 'test-only' })
  }
})
