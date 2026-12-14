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

const { default: ProjectAgreementPage } = await vite.ssrLoadModule('/app/project-agreement/page.tsx')
const { CtaFooter } = await vite.ssrLoadModule('/components/landing/sections.tsx')
const { AGREEMENT_SECTIONS } = await vite.ssrLoadModule('/lib/legal/project-agreement-content.ts')
const api = await vite.ssrLoadModule('/lib/clarification-api.ts')

test('ProjectAgreementPage renders all 22 sections, Schedules A-D, tables, and placeholders', () => {
  assert.equal(AGREEMENT_SECTIONS.length, 22)

  const html = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/project-agreement'] },
      React.createElement(ProjectAgreementPage),
    ),
  )

  assert.ok(html.includes('Client–Freelancer Project Services Agreement'))
  assert.ok(html.includes('[PROJECT AGREEMENT ID]'))
  assert.ok(html.includes('[CLIENT NAME]'))
  assert.ok(html.includes('[FREELANCER NAME]'))
  assert.ok(html.includes('40%'))
  assert.ok(html.includes('30%'))
  assert.ok(html.includes('Schedule A — Statement of Work'))
  assert.ok(html.includes('Schedule B — Quotation and Payment Milestones'))
  assert.ok(html.includes('Schedule C — Intellectual Property Assignment'))
  assert.ok(html.includes('Schedule D — Acceptance and Signatures'))

  for (const section of AGREEMENT_SECTIONS) {
    assert.ok(html.includes(`id="${section.id}"`), `Missing section ${section.id}`)
    assert.ok(html.includes(`href="#${section.id}"`), `Missing TOC anchor #${section.id}`)
  }
})

test('CtaFooter links to /project-agreement', () => {
  const footerHtml = renderToStaticMarkup(
    React.createElement(MemoryRouter, null, React.createElement(CtaFooter)),
  )
  assert.ok(footerHtml.includes('href="/project-agreement"'))
  assert.ok(footerHtml.includes('Project Agreement'))
})

test('Project agreement API client helpers send expected endpoints and CSRF headers', async () => {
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
    return new Response(JSON.stringify({ agreement_id: 'AGR-1', status: 'PENDING' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  try {
    await api.getProjectAgreement('session-abc')
    await api.acceptProjectAgreement('session-abc', 'Rai Patil')
    await api.initiateAgreementSigning('AGR-1', 'Rai Patil', 2)

    assert.equal(calls.length, 3)
    assert.ok(calls[0].url.endsWith('/clarification-sessions/session-abc/agreement'))
    assert.equal(calls[0].method, 'GET')

    assert.ok(calls[1].url.endsWith('/clarification-sessions/session-abc/agreement/accept'))
    assert.equal(calls[1].method, 'POST')
    assert.equal(calls[1].headers['X-CSRF-Token'], 'test-csrf-token')
    assert.equal(calls[1].body, JSON.stringify({ signature_name: 'Rai Patil', declared_accepted: true }))

    assert.ok(calls[2].url.endsWith('/agreements/AGR-1/signing-session'))
    assert.equal(calls[2].method, 'POST')
    assert.deepEqual(JSON.parse(calls[2].body), {
      signature_name: 'Rai Patil', declared_accepted: true, expected_version: 2,
    })
  } finally {
    globalThis.fetch = originalFetch
    globalThis.document = originalDocument
  }
})
