import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
  server: { middlewareMode: true },
  appType: 'custom',
})

after(async () => {
  await vite.close()
})

const priority = await vite.ssrLoadModule('/components/app/dashboard/priority.ts')

const NOW = new Date('2026-12-23T10:00:00+05:30')

test('formatMoney formats INR using en-IN locale', () => {
  assert.equal(priority.formatMoney(125000, 'INR'), '₹1,25,000')
  assert.equal(priority.formatMoney(null, 'INR'), 'Budget not set')
})

test('formatRelativeDate formats near due and overdue dates clearly', () => {
  assert.equal(priority.formatRelativeDate('2026-12-21T00:00:00+05:30', NOW, 'Due'), 'Overdue by 2 days')
  assert.equal(priority.formatRelativeDate('2026-12-23T00:00:00+05:30', NOW, 'Due'), 'Due today')
  assert.equal(priority.formatRelativeDate('2026-12-25T00:00:00+05:30', NOW, 'Due'), 'Due in 2 days')
})

test('buildClientNeedsYou sorts overdue, signature, counter-offer, questions, messages', () => {
  const proposals = [
    {
      request_id: 'r-msg',
      session_id: 's1',
      project_title: 'Chat Project',
      freelancer_id: 'f1',
      freelancer_name: 'Asha',
      status: 'ACCEPTED',
      workflow_status: 'ACTIVE',
      current_step: 'AGREEMENT',
      next_action: 'Reply',
      resume_target: { path: '/a', label: 'Open' },
      unread_messages_count: 2,
      needs_client_action: false,
      last_activity_at: '2026-12-22T09:00:00Z',
      updated_at: '2026-12-22T09:00:00Z',
    },
    {
      request_id: 'r-counter',
      session_id: 's2',
      project_title: 'Counter Project',
      freelancer_id: 'f2',
      freelancer_name: 'Rohan',
      latest_budget: 80000,
      latest_currency: 'INR',
      status: 'NEGOTIATING',
      workflow_status: 'NEGOTIATING',
      current_step: 'NEGOTIATION',
      next_action: 'Review counter',
      resume_target: { path: '/b', label: 'Review' },
      unread_messages_count: 0,
      needs_client_action: true,
      last_activity_at: '2026-12-22T10:00:00Z',
      updated_at: '2026-12-22T10:00:00Z',
    },
    {
      request_id: 'r-sign',
      session_id: 's3',
      project_title: 'Sign Project',
      freelancer_id: 'f3',
      freelancer_name: 'Meera',
      status: 'ACCEPTED',
      workflow_status: 'READY_FOR_AGREEMENT',
      current_step: 'AGREEMENT',
      next_action: 'Sign',
      resume_target: { path: '/c', label: 'Sign' },
      unread_messages_count: 0,
      needs_client_action: true,
      last_activity_at: '2026-12-22T11:00:00Z',
      updated_at: '2026-12-22T11:00:00Z',
    },
    {
      request_id: 'r-over',
      session_id: 's4',
      project_title: 'Overdue Project',
      freelancer_id: 'f4',
      freelancer_name: 'Dev',
      latest_completion_date: '2026-12-20T00:00:00Z',
      status: 'NEGOTIATING',
      workflow_status: 'NEGOTIATING',
      current_step: 'NEGOTIATION',
      next_action: 'Review',
      resume_target: { path: '/d', label: 'Review' },
      unread_messages_count: 0,
      needs_client_action: true,
      last_activity_at: '2026-12-19T10:00:00Z',
      updated_at: '2026-12-19T10:00:00Z',
    },
  ]

  const projects = [
    {
      session_id: 'p1',
      original_request: 'Clinic booking web app',
      status: 'in_progress',
      created_at: '2026-12-20T00:00:00Z',
      updated_at: '2026-12-22T08:00:00Z',
      revision: 1,
      has_brief: false,
      progress: { total_questions: 5, answered_questions: 3, remaining_questions: 2 },
    },
  ]

  const list = priority.buildClientNeedsYou(proposals, projects, NOW)
  assert.deepEqual(
    list.map((item) => item.kind),
    ['overdue', 'signature', 'counter_offer', 'questions', 'messages'],
  )
})

test('buildFreelancerNeedsYou orders overdue, decision, counter-offer, unread messages', () => {
  const requests = [
    {
      request_id: 'fr-msg',
      session_id: 'fs1',
      client_id: 'c1',
      freelancer_id: 'f1',
      status: 'ACCEPTED',
      project_title: 'Msg Req',
      short_description: '',
      technologies: [],
      client: { full_name: 'Kavya' },
      unread_messages_count: 1,
      requested_at: '2026-12-20T00:00:00Z',
      updated_at: '2026-12-22T08:00:00Z',
      version: 1,
    },
    {
      request_id: 'fr-neg',
      session_id: 'fs2',
      client_id: 'c2',
      freelancer_id: 'f1',
      status: 'NEGOTIATING',
      project_title: 'Negotiating Req',
      short_description: '',
      technologies: [],
      client: { full_name: 'Nikhil' },
      unread_messages_count: 0,
      requested_at: '2026-12-20T00:00:00Z',
      updated_at: '2026-12-22T09:00:00Z',
      version: 1,
    },
    {
      request_id: 'fr-new',
      session_id: 'fs3',
      client_id: 'c3',
      freelancer_id: 'f1',
      status: 'PENDING',
      project_title: 'New Req',
      short_description: '',
      technologies: [],
      client: { full_name: 'Riya' },
      unread_messages_count: 0,
      requested_at: '2026-12-22T09:00:00Z',
      updated_at: '2026-12-22T09:00:00Z',
      version: 1,
    },
  ]

  const progress = [
    {
      execution_id: 'e1',
      session_id: 'es1',
      agreement_id: 'a1',
      agreement_version: 1,
      project_title: 'Late Delivery',
      status: 'IN_PROGRESS',
      client_id: 'c4',
      client_name: 'Arjun',
      freelancer_id: 'f1',
      total_progress: 40,
      total_phases: 4,
      completed_phases: 1,
      current_active_phase: 'API integration',
      next_deadline: '2026-12-20T00:00:00Z',
      payment_status: 'PENDING',
      unread_chat_count: 0,
      last_activity_at: '2026-12-21T00:00:00Z',
      activated_at: '2026-12-01T00:00:00Z',
    },
  ]

  const list = priority.buildFreelancerNeedsYou(requests, progress, NOW)
  assert.deepEqual(
    list.map((item) => item.kind),
    ['overdue', 'decision', 'counter_offer', 'messages'],
  )
})
