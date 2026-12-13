import { createContext, useContext } from 'react'
import type { BubbleId } from './teachingBubbles'

const STORAGE_PREFIX = 'gamifai_bubbles_v1_'
export const BUBBLES_RESET_EVENT = 'gamifai:bubbles-reset'

/** Forgets which teaching bubbles a user has seen, so the intro plays again */
export function resetTeachingBubbles(userId: string): void {
  try {
    window.localStorage.removeItem(`${STORAGE_PREFIX}${userId}`)
  } catch {
    /* storage blocked */
  }
  window.dispatchEvent(new CustomEvent(BUBBLES_RESET_EVENT))
}

export function readSeenBubbles(userId: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`)
    return new Set(raw ? (JSON.parse(raw) as string[]) : [])
  } catch {
    return new Set()
  }
}

export function writeSeenBubbles(userId: string, seen: Set<string>): void {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify([...seen]))
  } catch {
    /* storage blocked */
  }
}

export interface BubbleContextValue {
  /** Shows a contextual bubble once, if nothing else is showing */
  request: (id: BubbleId) => void
  activeId: BubbleId | null
}

export const BubbleContext = createContext<BubbleContextValue>({ request: () => undefined, activeId: null })

export const useTeachingBubbles = (): BubbleContextValue => useContext(BubbleContext)
