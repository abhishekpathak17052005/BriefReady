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

const gaze = await vite.ssrLoadModule('/components/landing/mascot/gaze.ts')
const story = await vite.ssrLoadModule('/components/landing/mascot/scope-story.ts')

test('gaze helpers clamp aim, smooth approach, compute pose, and blink', () => {
  const centered = gaze.aim({ left: 0, top: 0, width: 200, height: 250 }, 100, 90)
  assert.equal(centered.x, 0)
  assert.equal(centered.y, 0)

  const clamped = gaze.aim({ left: 0, top: 0, width: 200, height: 250 }, 5000, -5000)
  assert.equal(clamped.x, 1)
  assert.equal(clamped.y, -1)

  const stepped = gaze.approach(0, 1, 0.016, 8)
  assert.ok(stepped > 0 && stepped < 1)

  const characterPose = gaze.pose({ x: 1, y: -1 })
  assert.ok(characterPose.eyeX > 0)
  assert.ok(characterPose.eyeY < 0)
  assert.ok(characterPose.hairX > characterPose.headX)

  const idleBlink = { isBlinking: false, scaleY: 1, nextBlinkAt: 1000, blinkEndAt: 0 }
  const started = gaze.blink(idleBlink, 1000)
  assert.equal(started.isBlinking, true)
  assert.equal(started.scaleY, 0.08)

  const finished = gaze.blink(started, started.blinkEndAt + 1)
  assert.equal(finished.isBlinking, false)
  assert.equal(finished.scaleY, 1)
})

test('scope story script ends with all 3 rows confirmed and reducer handles autoplay/pause/click', () => {
  assert.equal(story.SCOPE_STEPS.length, 6)
  const finalStep = story.SCOPE_STEPS[story.SCOPE_STEPS.length - 1]
  assert.ok(finalStep.rows.every((row) => row.status === 'confirmed'))

  let state = story.initialScopeStoryState
  // Not in view yet -> TICK does not advance
  state = story.scopeStoryReducer(state, { type: 'TICK' })
  assert.equal(state.stepIndex, 0)

  // In view -> TICK advances
  state = story.scopeStoryReducer(state, { type: 'SET_IN_VIEW', inView: true })
  state = story.scopeStoryReducer(state, { type: 'TICK' })
  assert.equal(state.stepIndex, 1)

  // Hover/focus pauses autoplay
  state = story.scopeStoryReducer(state, { type: 'SET_HOVER_FOCUS', active: true })
  state = story.scopeStoryReducer(state, { type: 'TICK' })
  assert.equal(state.stepIndex, 1)

  // Clicking a character stops autoplay and marks userInteracted
  state = story.scopeStoryReducer(state, { type: 'SET_HOVER_FOCUS', active: false })
  state = story.scopeStoryReducer(state, { type: 'ADVANCE_BY_SPEAKER', speaker: 'client' })
  assert.equal(state.isPlaying, false)
  assert.equal(state.userInteracted, true)
  assert.equal(story.SCOPE_STEPS[state.stepIndex].speaker, 'client')

  // Replay resets to step 0 and resumes playing
  state = story.scopeStoryReducer(state, { type: 'REPLAY' })
  assert.equal(state.stepIndex, 0)
  assert.equal(state.isPlaying, true)
})
