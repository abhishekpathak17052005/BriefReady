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

const { RoleHelpSupport } = await vite.ssrLoadModule('/components/help-center/RoleHelpSupport.tsx')
const { FREELANCER_HELP_CONFIG } = await vite.ssrLoadModule('/lib/help-center/freelancer-content.ts')
const { CLIENT_HELP_CONFIG } = await vite.ssrLoadModule('/lib/help-center/client-content.ts')

const VERIFIED_ROUTES = new Set([
  '/dashboard',
  '/dashboard/new',
  '/dashboard/projects',
  '/dashboard/briefs',
  '/dashboard/find-freelancers',
  '/dashboard/assigned',
  '/dashboard/profile',
  '/dashboard/availability',
  '/dashboard/settings',
  '/project-agreement',
  '/privacy-ai',
])

test('Freelancer Help & Support renders freelancer-specific hero, quick actions, 8 categories, 10 FAQs, and excludes client-only routes', () => {
  assert.equal(FREELANCER_HELP_CONFIG.categories.length, 8)
  assert.equal(FREELANCER_HELP_CONFIG.quickActions.length, 5)
  assert.equal(FREELANCER_HELP_CONFIG.faqs.length, 10)

  const html = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/dashboard/help'] },
      React.createElement(RoleHelpSupport, { config: FREELANCER_HELP_CONFIG }),
    ),
  )

  assert.ok(html.includes('FREELANCER SUPPORT'))
  assert.ok(html.includes('How can we help you deliver better projects?'))
  assert.ok(html.includes('Need help with a project or payment?'))
  assert.ok(html.includes('View My Projects'))
  assert.ok(html.includes('/dashboard/assigned'))
  assert.ok(html.includes('/dashboard/profile'))
  assert.ok(html.includes('/project-agreement'))
  assert.ok(html.includes('[SUPPORT EMAIL]'))
  assert.ok(html.includes('[PRIVACY EMAIL]'))
  assert.ok(html.includes('[SECURITY EMAIL]'))

  assert.ok(!html.includes('CLIENT SUPPORT'))
  assert.ok(!html.includes('/dashboard/find-freelancers'))

  for (const cat of FREELANCER_HELP_CONFIG.categories) {
    assert.ok(html.includes(cat.title.replace(/&/g, '&amp;')))
  }
  for (const faq of FREELANCER_HELP_CONFIG.faqs) {
    assert.ok(html.includes(faq.question.replace(/&/g, '&amp;').replace(/'/g, '&#x27;')))
  }
})

test('Client Help & Support renders client-specific hero, quick actions, 8 categories, 12 FAQs, and excludes freelancer-only routes', () => {
  assert.equal(CLIENT_HELP_CONFIG.categories.length, 8)
  assert.equal(CLIENT_HELP_CONFIG.quickActions.length, 5)
  assert.equal(CLIENT_HELP_CONFIG.faqs.length, 12)

  const html = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/dashboard/help'] },
      React.createElement(RoleHelpSupport, { config: CLIENT_HELP_CONFIG }),
    ),
  )

  assert.ok(html.includes('CLIENT SUPPORT'))
  assert.ok(html.includes('make your next project a success.'))
  assert.ok(html.includes('Need help with your project or freelancer?'))
  assert.ok(html.includes('Create a New Project'))
  assert.ok(html.includes('Find Freelancers'))
  assert.ok(html.includes('/dashboard/new'))
  assert.ok(html.includes('/dashboard/projects'))
  assert.ok(html.includes('/dashboard/briefs'))
  assert.ok(html.includes('/dashboard/find-freelancers'))

  assert.ok(!html.includes('FREELANCER SUPPORT'))
  assert.ok(!html.includes('/dashboard/assigned'))

  for (const cat of CLIENT_HELP_CONFIG.categories) {
    assert.ok(html.includes(cat.title.replace(/&/g, '&amp;')))
  }
})

test('All quick actions, article routes, and related article references are valid and role-isolated', () => {
  for (const config of [FREELANCER_HELP_CONFIG, CLIENT_HELP_CONFIG]) {
    const ids = new Set()
    for (const qa of config.quickActions) {
      assert.ok(VERIFIED_ROUTES.has(qa.href), `Unverified quick action route: ${qa.href}`)
    }
    for (const cat of config.categories) {
      for (const art of cat.articles) {
        ids.add(art.id)
        assert.ok(art.steps.length > 0, `Article ${art.id} missing steps`)
        if (art.actionRoute) {
          assert.ok(VERIFIED_ROUTES.has(art.actionRoute), `Unverified article route: ${art.actionRoute}`)
        }
      }
    }
    for (const cat of config.categories) {
      for (const art of cat.articles) {
        for (const rel of art.relatedArticles) {
          assert.ok(ids.has(rel), `Broken related article reference ${rel} in ${art.id}`)
        }
      }
    }
  }
})

