import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
  server: { middlewareMode: true },
  appType: 'custom',
})

after(async () => {
  await vite.close()
})

const { OptimisticMutationCoordinator } = await vite.ssrLoadModule('/lib/mutations/optimistic-mutation.ts')
const { MutationFeedback } = await vite.ssrLoadModule('/components/ui/mutation-feedback.tsx')
const { LiquidGlassSurface } = await vite.ssrLoadModule('/components/ui/liquid-glass-surface.tsx')

test('OptimisticMutationCoordinator applies optimistic update and reconciles with server response', async () => {
  const coordinator = new OptimisticMutationCoordinator()
  let state = { answer: '', serverVersion: 1 }
  const statuses = []

  const outcome = await coordinator.run({
    dedupeKey: 'q1',
    channel: 'session-1',
    getSnapshot: () => ({ ...state }),
    applyOptimistic: () => {
      state = { ...state, answer: 'Use Stripe' }
      assert.equal(state.answer, 'Use Stripe')
    },
    mutationFn: async () => ({ answer: 'Use Stripe', serverVersion: 2 }),
    reconcile: (serverData) => {
      state = serverData
    },
    rollback: (snap) => {
      state = snap
    },
    onStatusChange: (status) => statuses.push(status),
  })

  assert.equal(outcome.ok, true)
  assert.deepEqual(state, { answer: 'Use Stripe', serverVersion: 2 })
  assert.deepEqual(statuses, ['saving', 'saved'])
})

test('OptimisticMutationCoordinator rolls back to snapshot on failure and allows retry', async () => {
  const coordinator = new OptimisticMutationCoordinator()
  let state = { completed: false, count: 0 }
  let shouldFail = true

  const failOutcome = await coordinator.run({
    dedupeKey: 'phase-1',
    channel: 'phases-1',
    getSnapshot: () => ({ ...state }),
    applyOptimistic: () => {
      state = { completed: true, count: 1 }
    },
    mutationFn: async () => {
      if (shouldFail) throw new Error('Network disconnected')
      return { completed: true, count: 1 }
    },
    reconcile: (serverData) => {
      state = serverData
    },
    rollback: (snap) => {
      state = snap
    },
  })

  assert.equal(failOutcome.ok, false)
  assert.deepEqual(state, { completed: false, count: 0 })

  shouldFail = false
  const retryOutcome = await coordinator.run({
    dedupeKey: 'phase-1',
    channel: 'phases-1',
    getSnapshot: () => ({ ...state }),
    applyOptimistic: () => {
      state = { completed: true, count: 1 }
    },
    mutationFn: async () => ({ completed: true, count: 1 }),
    reconcile: (serverData) => {
      state = serverData
    },
    rollback: (snap) => {
      state = snap
    },
  })

  assert.equal(retryOutcome.ok, true)
  assert.deepEqual(state, { completed: true, count: 1 })
})

test('OptimisticMutationCoordinator prevents duplicate in-flight submissions and sequences concurrent updates', async () => {
  const coordinator = new OptimisticMutationCoordinator()
  let resolveFirst
  let state = { value: 'initial' }

  const firstPromise = coordinator.run({
    dedupeKey: 'same-action',
    channel: 'shared-channel',
    getSnapshot: () => ({ ...state }),
    applyOptimistic: () => {
      state = { value: 'first-optimistic' }
    },
    mutationFn: () => new Promise((_resolve, reject) => {
      resolveFirst = () => reject(new Error('Older request failed'))
    }),
    reconcile: (res) => {
      state = res
    },
    rollback: (snap) => {
      state = snap
    },
  })

  // Rapid duplicate click while first is in-flight
  const duplicateOutcome = await coordinator.run({
    dedupeKey: 'same-action',
    channel: 'shared-channel',
    getSnapshot: () => ({ ...state }),
    applyOptimistic: () => {
      state = { value: 'duplicate' }
    },
    mutationFn: async () => ({ value: 'duplicate' }),
    reconcile: (res) => {
      state = res
    },
    rollback: (snap) => {
      state = snap
    },
  })
  assert.equal(duplicateOutcome.skipped, true)

  // Newer update on the same channel succeeds before the older one fails
  const secondOutcome = await coordinator.run({
    dedupeKey: 'newer-action',
    channel: 'shared-channel',
    getSnapshot: () => ({ ...state }),
    applyOptimistic: () => {
      state = { value: 'second-optimistic' }
    },
    mutationFn: async () => ({ value: 'second-server' }),
    reconcile: (res) => {
      state = res
    },
    rollback: (snap) => {
      state = snap
    },
  })
  assert.equal(secondOutcome.ok, true)
  assert.deepEqual(state, { value: 'second-server' })

  // Older request fails now — must NOT roll back or overwrite newer server state
  resolveFirst()
  const firstOutcome = await firstPromise
  assert.equal(firstOutcome.ok, false)
  assert.deepEqual(state, { value: 'second-server' })
})

test('MutationFeedback and LiquidGlassSurface render accessible states', () => {
  const savingHtml = renderToStaticMarkup(
    React.createElement(MutationFeedback, { status: 'saving', message: 'Saving answer…' }),
  )
  assert.ok(savingHtml.includes('role="status"'))
  assert.ok(savingHtml.includes('Saving answer…'))

  const failedHtml = renderToStaticMarkup(
    React.createElement(MutationFeedback, {
      status: 'failed',
      message: 'Unable to save.',
      onRetry: () => {},
    }),
  )
  assert.ok(failedHtml.includes('role="alert"'))
  assert.ok(failedHtml.includes('Retry'))

  const glassHtml = renderToStaticMarkup(
    React.createElement(LiquidGlassSurface, { variant: 'popover' }, 'Popover content'),
  )
  assert.ok(glassHtml.includes('br-glass-tier-popover'))
  assert.ok(glassHtml.includes('Popover content'))
})
