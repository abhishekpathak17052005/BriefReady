import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const frontendDir = path.resolve(__dirname, '..')

test('clarification-api exposes intelligent discovery types and endpoints', () => {
  const api = fs.readFileSync(path.join(frontendDir, 'lib/clarification-api.ts'), 'utf8')
  assert.match(api, /export type ClarificationInputType/)
  assert.match(api, /requestDecisionRecommendation/)
  assert.match(api, /getDiscoverySummary/)
  assert.match(api, /recommendation_accepted/)
})

test('clarification-session renders dynamic progress, rich inputs, AI recommendation, and discovery review', () => {
  const ui = fs.readFileSync(
    path.join(frontendDir, 'components/app/clarification-session.tsx'),
    'utf8',
  )
  assert.match(ui, /Step 2 of 6 · Project Discovery/)
  assert.match(ui, /decisions resolved/)
  assert.match(ui, /important decisions remaining/)
  assert.match(ui, /Not sure — help me decide/)
  assert.match(ui, /Add more context/)
  assert.match(ui, /structured_group/)
  assert.match(ui, /Requirement Coverage Checklist/)
  assert.match(ui, /AI Suggestions Accepted/)
  assert.match(ui, /Important Decisions Deferred/)
  assert.doesNotMatch(ui, /Type a different answer\.\.\./)
})
