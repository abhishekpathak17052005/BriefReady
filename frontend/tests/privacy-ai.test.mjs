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

const { default: PrivacyAiPage } = await vite.ssrLoadModule('/app/privacy-ai/page.tsx')
const { CtaFooter } = await vite.ssrLoadModule('/components/landing/sections.tsx')
const {
  PRIVACY_AI_SECTIONS,
  PRIVACY_AI_PROVIDERS,
  PRIVACY_AI_WORKFLOW_STEPS,
} = await vite.ssrLoadModule('/lib/legal/privacy-ai-content.ts')

test('PrivacyAiPage renders all sections, workflow, providers, and explicit placeholders', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/privacy-ai'] },
      React.createElement(PrivacyAiPage),
    ),
  )

  assert.ok(html.includes('TRUST &amp; TRANSPARENCY'))
  assert.ok(html.includes('Privacy &amp; AI'))
  assert.ok(html.includes('[EFFECTIVE DATE]'))
  assert.ok(html.includes('[LAST UPDATED DATE]'))
  assert.ok(html.includes('[PRIVACY EMAIL]'))
  assert.ok(html.includes('[SECURITY EMAIL]'))
  assert.ok(html.includes('[CONFIRM MONGODB ATLAS CLUSTER REGION]'))
  assert.ok(html.includes('Disabled by default'))

  for (const step of PRIVACY_AI_WORKFLOW_STEPS) {
    assert.ok(html.includes(step.label.replace(/&/g, '&amp;')))
  }
  for (const provider of PRIVACY_AI_PROVIDERS) {
    assert.ok(html.includes(provider.provider))
  }
  for (const section of PRIVACY_AI_SECTIONS) {
    assert.ok(html.includes(`id="${section.id}"`))
  }
})

test('CtaFooter includes public Privacy & AI link', () => {
  const footerHtml = renderToStaticMarkup(
    React.createElement(MemoryRouter, null, React.createElement(CtaFooter)),
  )
  assert.ok(footerHtml.includes('href="/privacy-ai"'))
  assert.ok(footerHtml.includes('Privacy &amp; AI'))
})
