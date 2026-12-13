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

const { LandingNav } = await vite.ssrLoadModule('/components/landing/hero.tsx')
const { CtaFooter, Features, ResultsBand, Process, Pricing, Faq } = await vite.ssrLoadModule(
  '/components/landing/sections.tsx',
)

test('CtaFooter renders 4-area redesigned layout with verified links and dynamic copyright year', () => {
  const html = renderToStaticMarkup(
    React.createElement(MemoryRouter, null, React.createElement(CtaFooter)),
  )

  assert.ok(html.includes('Ready to scope your next project?'))
  assert.ok(html.includes('Paste a client request and get a structured brief in seconds.'))
  assert.ok(html.includes('Generate a brief'))
  assert.ok(html.includes('Evidence-backed project scoping for clients and the people who build for them.'))

  // Product links
  assert.ok(html.includes('href="/#features"'))
  assert.ok(html.includes('href="/#process"'))
  assert.ok(html.includes('href="/#results"'))
  assert.ok(html.includes('href="/#pricing"'))

  // Workspace links
  assert.ok(html.includes('href="/dashboard"'))
  assert.ok(html.includes('href="/dashboard/new"'))
  assert.ok(html.includes('href="/dashboard/briefs"'))

  // Support & Legal links
  assert.ok(html.includes('href="/terms-of-use"'))
  assert.ok(html.includes('href="/project-agreement"'))
  assert.ok(html.includes('href="/privacy-ai"'))
  assert.ok(html.includes('href="/help-center"'))
  assert.ok(html.includes('href="/#faq"'))

  // No Settings or /dashboard/help in public footer
  assert.ok(!html.includes('/dashboard/settings'))
  assert.ok(!html.includes('/dashboard/help'))
  assert.ok(!html.includes('>Settings<'))

  // Dynamic year
  const year = String(new Date().getFullYear())
  assert.ok(html.includes(`© ${year} BriefReady. All rights reserved.`))
})

test('Homepage sections expose matching anchor IDs for Product and FAQ links', () => {
  const sectionsHtml = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(
        React.Fragment,
        null,
        React.createElement(LandingNav),
        React.createElement(Features),
        React.createElement(ResultsBand),
        React.createElement(Process),
        React.createElement(Pricing),
        React.createElement(Faq),
      ),
    ),
  )

  for (const id of ['features', 'results', 'process', 'pricing', 'faq']) {
    assert.ok(sectionsHtml.includes(`id="${id}"`), `Missing homepage section id="${id}"`)
    assert.ok(sectionsHtml.includes(`href="/#${id}"`), `Missing nav href="/#${id}"`)
  }
})
