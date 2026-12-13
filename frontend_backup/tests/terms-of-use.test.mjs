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

const { default: TermsOfUsePage } = await vite.ssrLoadModule('/app/terms-of-use/page.tsx')
const { CtaFooter } = await vite.ssrLoadModule('/components/landing/sections.tsx')
const { TERMS_SECTIONS } = await vite.ssrLoadModule('/lib/legal/terms-of-use-content.ts')

test('TermsOfUsePage renders all 21 sections, TOC anchors, Privacy & AI link, and placeholders', () => {
  assert.equal(TERMS_SECTIONS.length, 21)

  const html = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/terms-of-use'] },
      React.createElement(TermsOfUsePage),
    ),
  )

  assert.ok(html.includes('LEGAL'))
  assert.ok(html.includes('Terms of Use'))
  assert.ok(html.includes('[DATE OF PUBLICATION]'))
  assert.ok(html.includes('[LEGAL ENTITY NAME]'))
  assert.ok(html.includes('[REGISTERED ADDRESS]'))
  assert.ok(html.includes('[SUPPORT EMAIL]'))
  assert.ok(html.includes('[PRIVACY EMAIL]'))
  assert.ok(html.includes('[SECURITY EMAIL]'))
  assert.ok(html.includes('[LEGAL EMAIL]'))
  assert.ok(html.includes('[GRIEVANCE OFFICER NAME]'))
  assert.ok(html.includes('[GRIEVANCE EMAIL]'))
  assert.ok(html.includes('[LIABILITY CAP / FORMULA TO BE APPROVED BY LEGAL COUNSEL]'))
  assert.ok(html.includes('[CITY, STATE]'))
  assert.ok(html.includes('[WEBSITE URL]'))
  assert.ok(html.includes('href="/privacy-ai"'))

  for (const section of TERMS_SECTIONS) {
    assert.ok(html.includes(`id="${section.id}"`), `Missing section id ${section.id}`)
    assert.ok(html.includes(`href="#${section.id}"`), `Missing TOC anchor #${section.id}`)
  }
})

test('CtaFooter includes public Terms of Use and Privacy & AI links', () => {
  const footerHtml = renderToStaticMarkup(
    React.createElement(MemoryRouter, null, React.createElement(CtaFooter)),
  )
  assert.ok(footerHtml.includes('href="/terms-of-use"'))
  assert.ok(footerHtml.includes('Terms of Use'))
  assert.ok(footerHtml.includes('href="/privacy-ai"'))
  assert.ok(footerHtml.includes('Privacy &amp; AI'))
})
