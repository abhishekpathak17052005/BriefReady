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
const { ProjectChatPopover } = await vite.ssrLoadModule('/components/app/project-chat.tsx')

test('project chat API helpers send expected endpoints and CSRF headers', async () => {
  const calls = []
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  globalThis.document = { cookie: 'br_csrf=test-csrf-token' }
  globalThis.fetch = async (url, init = {}) => {
    const urlStr = String(url)
    if (urlStr.endsWith('/auth/csrf')) {
      return new Response(JSON.stringify({ csrf_token: 'test-csrf-token' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    calls.push({ url: urlStr, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body })
    return new Response(JSON.stringify({ items: [], total_unread: 0, message: 'ok' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  try {
    await api.listProjectChatThreads()
    await api.listProjectChatMessages('session-123')
    await api.sendProjectChatMessage('session-123', 'Hello freelancer')
    await api.markProjectChatMessagesRead('session-123')

    assert.equal(calls.length, 4)
    assert.ok(calls[0].url.endsWith('/chats'))
    assert.equal(calls[0].method, 'GET')

    assert.ok(calls[1].url.endsWith('/clarification-sessions/session-123/messages?limit=100'))
    assert.equal(calls[1].method, 'GET')

    assert.ok(calls[2].url.endsWith('/clarification-sessions/session-123/messages'))
    assert.equal(calls[2].method, 'POST')
    assert.equal(calls[2].headers['X-CSRF-Token'], 'test-csrf-token')
    assert.equal(calls[2].body, JSON.stringify({ content: 'Hello freelancer' }))

    assert.ok(calls[3].url.endsWith('/clarification-sessions/session-123/messages/read'))
    assert.equal(calls[3].method, 'POST')
    assert.equal(calls[3].headers['X-CSRF-Token'], 'test-csrf-token')
  } finally {
    globalThis.fetch = originalFetch
    globalThis.document = originalDocument
  }
})

test('ProjectChatPopover renders assigned thread and empty state cleanly', async () => {
  const emptyHtml = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(ProjectChatPopover, {
        currentUserId: 'client-1',
        currentUserRole: 'CLIENT',
        activeRouteSessionId: null,
        threads: [],
        loadingThreads: false,
        onRefreshThreads: () => {},
        onClose: () => {},
      }),
    ),
  )
  assert.ok(emptyHtml.includes('No assigned project chats'))

  const threadHtml = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(ProjectChatPopover, {
        currentUserId: 'client-1',
        currentUserRole: 'CLIENT',
        activeRouteSessionId: 'session-1',
        threads: [
          {
            session_id: 'session-1',
            project_title: 'Invoice Portal',
            client: { id: 'client-1', full_name: 'Alice Client', role: 'CLIENT' },
            assigned_freelancers: [{ id: 'free-1', full_name: 'Bob Builder', role: 'FREELANCER' }],
            last_message: {
              id: 'msg-1',
              session_id: 'session-1',
              sender_id: 'free-1',
              sender_name: 'Bob Builder',
              sender_role: 'FREELANCER',
              content: 'Ready to start!',
              created_at: '2026-12-08T10:00:00Z',
              is_read: false,
            },
            unread_count: 1,
            updated_at: '2026-12-08T10:00:00Z',
          },
        ],
        loadingThreads: false,
        onRefreshThreads: () => {},
        onClose: () => {},
      }),
    ),
  )
  assert.ok(threadHtml.includes('Invoice Portal'))
  assert.ok(threadHtml.includes('Freelancer: Bob Builder'))
  assert.ok(threadHtml.includes('Ready to start!'))
})
