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
