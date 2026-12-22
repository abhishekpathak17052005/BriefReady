import { useReducer } from 'react'

export type SpeakerRole = 'client' | 'freelancer'
export type RequirementStatus = 'confirmed' | 'unclear' | 'missing'

export interface ScopeRow {
  id: string
  label: string
  status: RequirementStatus
  detail: string
  quote?: string
}

export interface ScopeStep {
  index: number
  speaker: SpeakerRole
  line: string
  highlightRowId: string
  rows: readonly ScopeRow[]
}

export const SCOPE_STEPS: readonly ScopeStep[] = [
  {
    index: 0,
    speaker: 'client',
    line: 'We need an online store for our handmade ceramics — nothing too complicated.',
    highlightRowId: 'catalog',
    rows: [
      {
        id: 'catalog',
        label: 'Storefront & catalog',
        status: 'unclear',
        detail: 'Product count & glaze variants unspecified',
        quote: 'online store for our handmade ceramics',
      },
      {
        id: 'checkout',
        label: 'Checkout & payments',
        status: 'missing',
        detail: 'No payment methods confirmed yet',
      },
      {
        id: 'shipping',
        label: 'Shipping & taxes',
        status: 'missing',
        detail: 'Delivery regions & rates not defined',
      },
    ],
  },
  {
    index: 1,
    speaker: 'freelancer',
    line: 'Got it. How many pieces are you launching with, and do items have glaze or size options?',
    highlightRowId: 'catalog',
    rows: [
      {
        id: 'catalog',
        label: 'Storefront & catalog',
        status: 'confirmed',
        detail: '45 ceramic SKUs · 2–3 glaze & size variants',
        quote: 'glaze or size options',
      },
      {
        id: 'checkout',
        label: 'Checkout & payments',
        status: 'missing',
        detail: 'No payment methods confirmed yet',
      },
      {
        id: 'shipping',
        label: 'Shipping & taxes',
        status: 'missing',
        detail: 'Delivery regions & rates not defined',
      },
    ],
  },
  {
    index: 2,
    speaker: 'client',
    line: 'Around 45 pieces with 2–3 glaze choices each. Buyers should pay by card or UPI.',
    highlightRowId: 'checkout',
    rows: [
      {
        id: 'catalog',
        label: 'Storefront & catalog',
        status: 'confirmed',
        detail: '45 ceramic SKUs · 2–3 glaze & size variants',
      },
      {
        id: 'checkout',
        label: 'Checkout & payments',
        status: 'unclear',
        detail: 'Card & UPI requested; receipt flow open',
        quote: 'pay by card or UPI',
      },
      {
        id: 'shipping',
        label: 'Shipping & taxes',
        status: 'missing',
        detail: 'Delivery regions & rates not defined',
      },
    ],
  },
  {
    index: 3,
    speaker: 'freelancer',
    line: 'Card and UPI checkout with instant order receipts works cleanly. Where will you ship?',
    highlightRowId: 'checkout',
    rows: [
      {
        id: 'catalog',
        label: 'Storefront & catalog',
        status: 'confirmed',
        detail: '45 ceramic SKUs · 2–3 glaze & size variants',
      },
      {
        id: 'checkout',
        label: 'Checkout & payments',
        status: 'confirmed',
        detail: 'Card & UPI checkout + automated receipts',
        quote: 'instant order receipts',
      },
      {
        id: 'shipping',
        label: 'Shipping & taxes',
        status: 'missing',
        detail: 'Delivery regions & rates not defined',
      },
    ],
  },
  {
    index: 4,
    speaker: 'client',
    line: 'Across India for now — flat ₹120 under ₹2,000, free above, with GST invoices.',
    highlightRowId: 'shipping',
    rows: [
      {
        id: 'catalog',
        label: 'Storefront & catalog',
        status: 'confirmed',
        detail: '45 ceramic SKUs · 2–3 glaze & size variants',
      },
      {
        id: 'checkout',
        label: 'Checkout & payments',
        status: 'confirmed',
        detail: 'Card & UPI checkout + automated receipts',
      },
      {
        id: 'shipping',
        label: 'Shipping & taxes',
        status: 'unclear',
        detail: 'India shipping rules noted; tax rate check',
        quote: 'flat ₹120 under ₹2,000, free above',
      },
    ],
  },
  {
    index: 5,
    speaker: 'freelancer',
    line: 'Locked in: India flat-rate shipping, free tier above ₹2,000, and GST-ready invoices.',
    highlightRowId: 'shipping',
    rows: [
      {
        id: 'catalog',
        label: 'Storefront & catalog',
        status: 'confirmed',
        detail: '45 ceramic SKUs · 2–3 glaze & size variants',
      },
      {
        id: 'checkout',
        label: 'Checkout & payments',
        status: 'confirmed',
        detail: 'Card & UPI checkout + automated receipts',
      },
      {
        id: 'shipping',
        label: 'Shipping & taxes',
        status: 'confirmed',
        detail: 'India flat ₹120 / free >₹2,000 + GST invoice',
        quote: 'GST-ready invoices',
      },
    ],
  },
] as const

export interface ScopeStoryState {
  stepIndex: number
  isPlaying: boolean
  userInteracted: boolean
  isPausedByHoverOrFocus: boolean
  isDocumentHidden: boolean
  isInView: boolean
}

export type ScopeStoryAction =
  | { type: 'TICK' }
  | { type: 'ADVANCE_BY_SPEAKER'; speaker?: SpeakerRole }
  | { type: 'TOGGLE_PLAY' }
  | { type: 'REPLAY' }
  | { type: 'SET_HOVER_FOCUS'; active: boolean }
  | { type: 'SET_DOCUMENT_HIDDEN'; hidden: boolean }
  | { type: 'SET_IN_VIEW'; inView: boolean }

export const initialScopeStoryState: ScopeStoryState = {
  stepIndex: 0,
  isPlaying: true,
  userInteracted: false,
  isPausedByHoverOrFocus: false,
  isDocumentHidden: false,
  isInView: false,
}

export function scopeStoryReducer(
  state: ScopeStoryState,
  action: ScopeStoryAction
): ScopeStoryState {
  switch (action.type) {
    case 'TICK': {
      if (
        !state.isPlaying ||
        !state.isInView ||
        state.isPausedByHoverOrFocus ||
        state.isDocumentHidden
      ) {
        return state
      }
      if (state.stepIndex >= SCOPE_STEPS.length - 1) {
        return { ...state, isPlaying: false }
      }
      return { ...state, stepIndex: state.stepIndex + 1 }
    }
    case 'ADVANCE_BY_SPEAKER': {
      const nextIndex = (state.stepIndex + 1) % SCOPE_STEPS.length
      if (action.speaker) {
        const matchingAfter = SCOPE_STEPS.find(
          (step, idx) => idx > state.stepIndex && step.speaker === action.speaker
        )
        const matchingAny = SCOPE_STEPS.find((step) => step.speaker === action.speaker)
        const targetIndex = matchingAfter?.index ?? matchingAny?.index ?? nextIndex
        return {
          ...state,
          stepIndex: targetIndex,
          isPlaying: false,
          userInteracted: true,
        }
      }
      return {
        ...state,
        stepIndex: nextIndex,
        isPlaying: false,
        userInteracted: true,
      }
    }
    case 'TOGGLE_PLAY': {
      if (!state.isPlaying && state.stepIndex >= SCOPE_STEPS.length - 1) {
        return {
          ...state,
          stepIndex: 0,
          isPlaying: true,
        }
      }
      return {
        ...state,
        isPlaying: !state.isPlaying,
      }
    }
    case 'REPLAY': {
      return {
        ...state,
        stepIndex: 0,
        isPlaying: true,
        userInteracted: true,
      }
    }
    case 'SET_HOVER_FOCUS':
      return state.isPausedByHoverOrFocus === action.active
        ? state
        : { ...state, isPausedByHoverOrFocus: action.active }
    case 'SET_DOCUMENT_HIDDEN':
      return state.isDocumentHidden === action.hidden
        ? state
        : { ...state, isDocumentHidden: action.hidden }
    case 'SET_IN_VIEW':
      return state.isInView === action.inView
        ? state
        : { ...state, isInView: action.inView }
    default:
      return state
  }
}

export function useScopeStory() {
  return useReducer(scopeStoryReducer, initialScopeStoryState)
}
