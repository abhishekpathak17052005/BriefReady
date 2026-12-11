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

const { default: HelpCenterPage } = await vite.ssrLoadModule('/app/help-center/page.tsx')
const { CtaFooter } = await vite.ssrLoadModule('/components/landing/sections.tsx')
const {
  HELP_ARTICLES,
  HELP_CATEGORIES,
  HELP_FAQS,
} = await vite.ssrLoadModule('/lib/help-center-content.ts')

test('HelpCenterPage renders compact search, quick start, 6 categories, 9 guides, 5 FAQs, and easy contact actions', () => {
  assert.equal(HELP_CATEGORIES.length, 6)
  assert.equal(HELP_FAQS.length, 5)
  assert.equal(HELP_ARTICLES.length, 9)

  const html = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/help-center'] },
      React.createElement(HelpCenterPage),
    ),
  )

  assert.ok(html.includes('BRIEFREADY SUPPORT'))
  assert.ok(html.includes('How can we help you?'))
  assert.ok(html.includes('Create your first brief'))
  assert.ok(html.includes('Open Project Chat'))
  assert.ok(html.includes('Copy issue template'))
  assert.ok(html.includes('[SUPPORT EMAIL]'))
  assert.ok(html.includes('[PRIVACY EMAIL]'))
  assert.ok(html.includes('[SECURITY EMAIL]'))

  for (const cat of HELP_CATEGORIES) {
    assert.ok(html.includes(cat.title.replace(/&/g, '&amp;')))
  }
  for (const faq of HELP_FAQS) {
    assert.ok(html.includes(faq.question.replace(/&/g, '&amp;')))
  }
})

test('CtaFooter links Help Center to /help-center and removes Settings link', () => {
  const footerHtml = renderToStaticMarkup(
    React.createElement(MemoryRouter, null, React.createElement(CtaFooter)),
  )
  assert.ok(footerHtml.includes('href="/help-center"'))
  assert.ok(!footerHtml.includes('href="/dashboard/settings"'))
  assert.ok(!footerHtml.includes('>Settings<'))
})
