import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
})

after(async () => {
  await vite.close()
})

const require = createRequire(import.meta.url)
const { MemoryRouter } = require('react-router-dom')

const authProvider = await vite.ssrLoadModule('/components/auth/auth-provider.tsx')
const authNavigation = await vite.ssrLoadModule('/lib/auth-navigation.ts')
const navConfig = await vite.ssrLoadModule('/components/app/nav-config.ts')
const sidebarModule = await vite.ssrLoadModule('/components/app/sidebar.tsx')
const bookSessionModule = await vite.ssrLoadModule('/components/app/book-session-page.tsx')
const projectsWorkspaceModule = await vite.ssrLoadModule('/components/app/projects-workspace.tsx')

test('Sidebar navigation includes Book a Session across roles and allows route access', () => {
  for (const role of ['CLIENT', 'FREELANCER', 'ADMIN']) {
    const items = navConfig.ROLE_NAV[role]
    assert.ok(
      items.some((item) => item.href === '/dashboard/book-session' && item.label === 'Book a Session'),
      `Missing Book a Session nav item for ${role}`,
    )
    assert.equal(authNavigation.roleCanAccessDashboardPath(role, '/dashboard/book-session'), true)
  }
  assert.equal(navConfig.PAGE_TITLES['/dashboard/book-session'], 'Book a Session')
})

test('Redesigned Sidebar renders forest emerald menu items and bottom utility controls', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/dashboard'] },
      React.createElement(
        authProvider.AuthProvider,
        null,
        React.createElement(sidebarModule.Sidebar, {
          collapsed: false,
          onToggleCollapse: () => {},
          mobileOpen: false,
          onCloseMobile: () => {},
        }),
      ),
    ),
  )

  assert.ok(html.includes('BriefReady'))
  assert.ok(html.includes('Overview'))
  assert.ok(html.includes('Book a Session'))
  assert.ok(html.includes('Quick navigation search'))
  assert.ok(html.includes('Sidebar notifications'))
})

test('BookSessionPage renders scheduling workflow with mode tabs, roster, and time slots', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/dashboard/book-session'] },
      React.createElement(
        authProvider.AuthProvider,
        null,
        React.createElement(bookSessionModule.BookSessionPage),
      ),
    ),
  )

  assert.ok(html.includes('Book a session'))
  assert.ok(html.includes('Book a freelancer'))
  assert.ok(html.includes('Schedule a client'))
  assert.ok(html.includes('Pick a time'))
  assert.ok(html.includes('Confirm session'))
  assert.ok(html.includes('11:30 AM'))
})

test('ProjectsWorkspace renders split-pane master-detail project list and scoping activity', () => {
  const sampleItems = [
    {
      session_id: 'sess-101',
      original_request: 'Clinic Appointment Portal',
      status: 'in_progress',
      created_at: '2026-08-12T10:00:00Z',
      updated_at: '2026-08-12T12:00:00Z',
      revision: 2,
      has_brief: false,
      progress: {
        total_questions: 5,
        answered_questions: 2,
        skipped_questions: 0,
        remaining_questions: 3,
        completion_status: 'in_progress',
      },
    },
    {
      session_id: 'sess-102',
      original_request: 'Small Clinic Website',
      status: 'complete',
      created_at: '2026-08-10T10:00:00Z',
      updated_at: '2026-08-12T09:00:00Z',
      revision: 4,
      has_brief: true,
      progress: {
        total_questions: 11,
        answered_questions: 11,
        skipped_questions: 0,
        remaining_questions: 0,
        completion_status: 'complete',
      },
    },
  ]

  const html = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/dashboard/projects'] },
      React.createElement(projectsWorkspaceModule.ProjectsWorkspace, {
        items: sampleItems,
        total: 2,
        statusFilter: '',
        onStatusFilterChange: () => {},
        clientLabel: 'Sanika',
        offset: 0,
        pageSize: 20,
      }),
    ),
  )

  assert.ok(html.includes('All Projects'))
  assert.ok(html.includes('In Progress'))
  assert.ok(html.includes('Complete'))
  assert.ok(html.includes('Recent Projects'))
  assert.ok(html.includes('Clinic Appointment Portal'))
  assert.ok(html.includes('Small Clinic Website'))
  assert.ok(html.includes('Scope Area'))
  assert.ok(html.includes('Scoping Activity'))
  assert.ok(html.includes('2 / 5 answered'))
})
