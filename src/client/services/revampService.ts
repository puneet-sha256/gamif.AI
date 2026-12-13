/**
 * Today (reward engine revamp) API client.
 * Every mutating call sends the user's local date and time so day boundaries,
 * "by a set time" routines and next-morning check-ins follow the user's clock.
 */

import { apiClient } from './apiClient'
import type {
  CheckAnswer,
  CoachResponse,
  EventSource,
  GoalSuggestion,
  ModeRules,
  QuitEventType,
  RevampClientClock,
  RevampNeedsConfirmation,
  RevampStateResponse,
  ScoreVerdict,
  UnitKind,
} from '../../shared/types'

const pad = (n: number): string => String(n).padStart(2, '0')

let clockOverride: string | null = null

/** Test builds only: pretend it is another time of day today ('HH:MM'), or null for the real time */
export function setClockOverride(time: string | null): void {
  clockOverride = time
}

export function getClockOverride(): string | null {
  return clockOverride
}

export function localClock(): RevampClientClock {
  const now = new Date()
  return {
    localDate: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    localTime: clockOverride ?? `${pad(now.getHours())}:${pad(now.getMinutes())}`,
  }
}

export interface RoutineInput {
  id?: string
  title: string
  emoji: string
  attribute: string
  checkType: string
  time?: string
  days: number[]
  question?: string
}

export type GoalInput =
  | { kind: 'grow'; id?: string; title: string; activity: string; emoji: string; attribute: string; unit: string; unitKind: UnitKind; usual: number }
  | { kind: 'quit'; id?: string; title: string; emoji: string; attribute: string; triggers?: string[] }
  | { kind: 'courage'; id?: string; title: string; emoji: string; attribute: string; ladder: Array<{ id?: string; title: string; expectedAnxiety: number }> }

export type LogResult = RevampStateResponse | RevampNeedsConfirmation

export const isConfirmation = (result: LogResult): result is RevampNeedsConfirmation =>
  (result as RevampNeedsConfirmation).needsConfirmation === true

async function send<T>(method: 'post' | 'delete', path: string, sessionId: string, body: object = {}): Promise<T> {
  const response = await apiClient[method]<T>(path, { sessionId, ...localClock(), ...body })
  if (!response.success || !response.data) {
    throw new Error(response.message || 'Something went wrong')
  }
  return response.data
}

class RevampService {
  async getState(sessionId: string): Promise<RevampStateResponse> {
    const { localDate, localTime } = localClock()
    const response = await apiClient.get<RevampStateResponse>(
      `/revamp/${encodeURIComponent(sessionId)}?localDate=${localDate}&localTime=${encodeURIComponent(localTime)}`
    )
    if (!response.success || !response.data) throw new Error(response.message || 'Could not load Today')
    return response.data
  }

  saveRoutine(sessionId: string, routine: RoutineInput) {
    return send<RevampStateResponse>('post', '/revamp/routine', sessionId, { routine })
  }

  deleteRoutine(sessionId: string, routineId: string) {
    return send<RevampStateResponse>('delete', '/revamp/routine', sessionId, { routineId })
  }

  checkIn(sessionId: string, routineId: string, options: { date?: string; answer?: CheckAnswer; note?: string; source?: EventSource } = {}) {
    return send<RevampStateResponse>('post', '/revamp/checkin', sessionId, { routineId, ...options })
  }

  saveGoal(sessionId: string, goal: GoalInput) {
    return send<RevampStateResponse>('post', '/revamp/goal', sessionId, { goal })
  }

  deleteGoal(sessionId: string, goalId: string) {
    return send<RevampStateResponse>('delete', '/revamp/goal', sessionId, { goalId })
  }

  log(sessionId: string, payload: {
    goalId: string
    amount: number
    amountConfirmed?: boolean
    plausibilityConfirmed?: boolean
    note?: string
    detail?: string
    understood?: string
    source?: EventSource
  }) {
    return send<LogResult>('post', '/revamp/log', sessionId, payload)
  }

  newActivity(sessionId: string, payload: {
    activity: string
    emoji: string
    attribute: string
    unit: string
    unitKind: UnitKind
    amount: number
    amountConfirmed?: boolean
    note?: string
    detail?: string
    understood?: string
    source?: EventSource
  }) {
    return send<LogResult>('post', '/revamp/new-activity', sessionId, payload)
  }

  quit(sessionId: string, payload: { goalId: string; type: QuitEventType; trigger?: string; note?: string; source?: EventSource }) {
    return send<RevampStateResponse>('post', '/revamp/quit', sessionId, payload)
  }

  courage(sessionId: string, payload: { goalId: string; stepId: string; anxiety: number; note?: string; understood?: string; source?: EventSource }) {
    return send<RevampStateResponse>('post', '/revamp/courage', sessionId, payload)
  }

  rest(sessionId: string) {
    return send<RevampStateResponse>('post', '/revamp/rest', sessionId)
  }

  setMode(sessionId: string, payload: { kind: string; label?: string; emoji?: string; days?: number; rules?: Partial<ModeRules> }) {
    return send<RevampStateResponse>('post', '/revamp/mode', sessionId, payload)
  }

  verdict(sessionId: string, eventId: string, verdict: ScoreVerdict, note?: string) {
    return send<RevampStateResponse>('post', '/revamp/verdict', sessionId, { eventId, verdict, note })
  }

  undo(sessionId: string, eventId: string) {
    return send<RevampStateResponse>('post', '/revamp/undo', sessionId, { eventId })
  }

  coach(sessionId: string, text: string) {
    return send<CoachResponse>('post', '/revamp/coach', sessionId, { text })
  }

  suggestGoal(sessionId: string, options: { text?: string; fromProfile?: boolean }) {
    return send<{ suggestions: GoalSuggestion[]; usedAI: boolean }>('post', '/revamp/suggest-goal', sessionId, options)
  }
}

export const revampService = new RevampService()

export interface DesignFeedbackEntry {
  id: number
  createdAt: string
  type: string
  message: string
  context: Record<string, string>
  status: 'new' | 'discussing' | 'fixed' | 'later' | 'wontfix'
  reply?: string
}

export const designFeedbackService = {
  async submit(sessionId: string | null, type: string, message: string, context: Record<string, string>) {
    const response = await apiClient.post<{ entry: DesignFeedbackEntry }>('/design-feedback', { sessionId, type, message, context })
    if (!response.success || !response.data) throw new Error(response.message || 'Feedback was not saved')
    return response.data.entry
  },
  async list(sessionId: string | null): Promise<DesignFeedbackEntry[]> {
    const response = await apiClient.get<{ entries: DesignFeedbackEntry[] }>(
      `/design-feedback${sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''}`
    )
    return response.data?.entries ?? []
  },
}
