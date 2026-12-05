'use client'

import { useSyncExternalStore } from 'react'
import { createBrief } from './brief-engine'
import { DEFAULT_PROFILE, SEED_BRIEFS } from './sample-data'
import type { Brief, Period, Profile, Role } from './types'

interface State {
  briefs: Brief[]
  profile: Profile
  period: Period
}

const STORAGE_KEY = 'briefready:demo:v1'
const initialState: State = { briefs: SEED_BRIEFS, profile: DEFAULT_PROFILE, period: 'this-month' }

let state: State = initialState
let loaded = false
const listeners = new Set<() => void>()

function load() {
  if (loaded || typeof window === 'undefined') return
  loaded = true
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw) state = { ...initialState, ...JSON.parse(raw) }
  } catch {
    state = initialState
  }
}

function setState(updater: (prev: State) => State) {
  state = updater(state)
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Storage can be unavailable (private mode); the session keeps working in memory.
  }
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot() {
  load()
  return state
}

export function useAppState() {
  return useSyncExternalStore(subscribe, getSnapshot, () => initialState)
}

const updateBrief = (id: string, fn: (b: Brief) => Brief) =>
  setState((s) => ({ ...s, briefs: s.briefs.map((b) => (b.id === id ? fn(b) : b)) }))

export const actions = {
  setRole(role: Role) {
    setState((s) => ({ ...s, profile: { ...s.profile, role } }))
  },
  saveProfile(profile: Profile) {
    setState((s) => ({ ...s, profile }))
  },
  setPeriod(period: Period) {
    setState((s) => ({ ...s, period }))
  },
  addBrief(description: string): Brief {
    const highest = state.briefs.reduce((max, b) => Math.max(max, Number(b.id.replace('BR-', '')) || 0), 0)
    const brief = createBrief(description, state.profile.role, highest)
    setState((s) => ({ ...s, briefs: [brief, ...s.briefs] }))
    return brief
  },
  deleteBrief(id: string) {
    setState((s) => ({ ...s, briefs: s.briefs.filter((b) => b.id !== id) }))
  },
  answerClarification(briefId: string, clarificationId: string, answer: string) {
    updateBrief(briefId, (b) => ({
      ...b,
      clarifications: b.clarifications.map((c) => (c.id === clarificationId ? { ...c, answer } : c)),
    }))
  },
  toggleDeliverable(briefId: string, deliverableId: string) {
    updateBrief(briefId, (b) => ({
      ...b,
      deliverables: b.deliverables.map((d) => (d.id === deliverableId ? { ...d, done: !d.done } : d)),
    }))
  },
  updateBriefText(briefId: string, patch: Partial<Pick<Brief, 'title' | 'summary'>>) {
    updateBrief(briefId, (b) => ({ ...b, ...patch }))
  },
  setStatus(briefId: string, status: Brief['status']) {
    updateBrief(briefId, (b) => ({ ...b, status }))
  },
  resetDemo() {
    setState(() => initialState)
  },
}

export const DEMO_TODAY = new Date('2026-12-05T12:00:00.000Z')

export function filterByPeriod(briefs: Brief[], period: Period, now = new Date()) {
  if (period === 'all-time') return briefs
  return briefs.filter((b) => {
    const d = new Date(b.createdAt)
    if (period === 'this-month') return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
    return now.getTime() - d.getTime() <= 30 * 24 * 60 * 60 * 1000
  })
}

export const openClarifications = (b: Brief) => b.clarifications.filter((c) => !c.answer?.trim()).length
