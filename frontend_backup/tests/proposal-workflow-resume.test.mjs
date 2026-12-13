import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const frontendDir = path.resolve(__dirname, '..')

test('router wires unified client proposal workspace route and auth navigation allows it', () => {
  const router = fs.readFileSync(path.join(frontendDir, 'app/router.tsx'), 'utf8')
  const authNav = fs.readFileSync(path.join(frontendDir, 'lib/auth-navigation.ts'), 'utf8')

  assert.match(router, /clarification-sessions\/:sessionId\/proposal\/:proposalId/)
  assert.match(router, /ClientProposalWorkspace/)
  assert.match(authNav, /assign-freelancers\|proposal/)
})

test('client dashboard and freelancer assignment integrate smart resume resolver', () => {
  const accessPages = fs.readFileSync(
    path.join(frontendDir, 'components/app/access-pages.tsx'),
    'utf8',
  )
  const assignPage = fs.readFileSync(
    path.join(frontendDir, 'components/app/freelancer-assignment-page.tsx'),
    'utf8',
  )
  const workspace = fs.readFileSync(
    path.join(frontendDir, 'components/app/client-proposal-workspace.tsx'),
    'utf8',
  )
  const resumeLib = fs.readFileSync(
    path.join(frontendDir, 'lib/proposal-resume.ts'),
    'utf8',
  )

  assert.match(accessPages, /Proposals &amp; Negotiations/)
  assert.match(accessPages, /listClientProposals/)
  assert.match(accessPages, /getClientProposalResumeTarget/)
  assert.match(assignPage, /createOrResumeProposalDraft/)
  assert.match(assignPage, /Open Proposal Workspace/)
  assert.match(workspace, /Welcome back\./)
  assert.match(workspace, /Review Counter-Offer/)
  assert.match(workspace, /RequestMeetingsPanel/)
  assert.match(resumeLib, /getClientProposalResumeTarget/)
  assert.match(resumeLib, /getAllowedStepsForStatus/)
})

test('cost estimate page no longer gates chat on cost proposal approval', () => {
  const costPage = fs.readFileSync(
    path.join(frontendDir, 'app/dashboard/clarification-sessions/[sessionId]/cost-estimate/page.tsx'),
    'utf8',
  )
  assert.doesNotMatch(costPage, /Project chat is available after the cost estimate is approved/)
})
