// Reward engine revamp ("Today"): personal routines, growth, quit and courage goals.
// Rewards are calculated by fixed code in src/shared/revamp/engine.ts; the AI only reads
// free text into structured parts.

// Discipline: kept commitments (routines and quit goals), fixed XP per item per day
export type Attribute = 'Strength' | 'Intelligence' | 'Charisma' | 'Discipline'
export type CheckType = 'anytime' | 'by_time' | 'next_morning'
export type CheckAnswer = 'yes' | 'close' | 'no' | 'excused'
export type UnitKind = 'time' | 'count' | 'distance'
export type LifeModeKind = 'normal' | 'sick' | 'travel' | 'exam' | 'low' | 'custom'
export type ScoreVerdict = 'easier' | 'right' | 'harder'
export type QuitEventType = 'clean_day' | 'urge_resisted' | 'slip'
export type RevampEventType = 'routine' | 'growth' | 'quit' | 'courage' | 'rest'
export type EventSource = 'manual' | 'coach'

export interface Routine {
  id: string
  title: string
  emoji: string
  attribute: Attribute
  checkType: CheckType
  /** 'HH:MM', required for by_time, optional for next_morning */
  time?: string
  /** Days the routine applies to, 0 = Sunday … 6 = Saturday */
  days: number[]
  /** Morning question for next_morning routines */
  question?: string
  createdAt: string
  streak: number
  bestStreak: number
  /** Last scheduled date the streak was evaluated for (YYYY-MM-DD) */
  lastStreakDate?: string
}

export interface GrowthGoal {
  id: string
  kind: 'grow'
  /** The goal in the user's words, e.g. "Build upper-body strength" */
  title: string
  /** What gets logged, e.g. "Push-ups" */
  activity: string
  emoji: string
  attribute: Attribute
  /** Display unit, e.g. "reps", "min", "km", "pages" */
  unit: string
  unitKind: UnitKind
  /** Starting usual amount from setup; replaced by history once there are enough logs */
  usual: number
  /** XP per unit, fixed at creation so a usual session earns about SESSION_XP */
  effort: number
  /** Personal correction from "easier / harder" feedback, clamped to 0.7–1.3 */
  scale: number
  /** Things the user told the coach about this activity */
  facts: string[]
  createdAt: string
}

export interface QuitGoal {
  id: string
  kind: 'quit'
  /** What the user is staying off, e.g. "Junk food" */
  title: string
  emoji: string
  attribute: Attribute
  streak: number
  bestStreak: number
  lastCleanDate?: string
  /** Triggers named in past slips, most recent first */
  triggers: string[]
  createdAt: string
}

export interface CourageStep {
  id: string
  title: string
  /** How scary the user expects this to be, 1–10 */
  expectedAnxiety: number
}

export interface CourageGoal {
  id: string
  kind: 'courage'
  title: string
  emoji: string
  attribute: Attribute
  /** Ordered from least to most scary */
  ladder: CourageStep[]
  createdAt: string
}

export type RevampGoal = GrowthGoal | QuitGoal | CourageGoal

export interface ModeRules {
  /** Streaks neither grow nor shrink */
  pauseStreaks: boolean
  /** Missing a routine has no effect */
  routinesOptional: boolean
  /** No stretch bonus is expected; logs at or below usual are not penalised */
  stretchTargets: boolean
  /** Multiplier for gentle effort (at or below usual) */
  gentleMultiplier: number
  /** Extra multiplier for one attribute */
  boostAttribute?: Attribute
  boostMultiplier?: number
}

export interface LifeMode {
  kind: LifeModeKind
  label: string
  emoji: string
  /** First day of the mode (YYYY-MM-DD) */
  from: string
  /** Last day of the mode (YYYY-MM-DD); absent for normal */
  until?: string
  rules: ModeRules
}

export interface ExplanationLine {
  label: string
  value: string
}

export interface RevampEvent {
  id: string
  type: RevampEventType
  /** Routine or goal id */
  refId: string
  stepId?: string
  /** Day the event counts for (YYYY-MM-DD) */
  date: string
  /** The user's local time when it was logged (HH:MM) */
  localTime?: string
  createdAt: string
  title: string
  emoji: string
  attribute: Attribute
  amount?: number
  unit?: string
  /** Growth only: amount divided by the usual at the time */
  ratio?: number
  /** Whether the amount came from the user (true) or from their usual (false) */
  amountConfirmed?: boolean
  answer?: CheckAnswer
  late?: boolean
  quitType?: QuitEventType
  trigger?: string
  anxiety?: number
  note?: string
  source: EventSource
  /** The coach's reading of the user's message */
  understood?: string
  headline: string
  xp: number
  shards: number
  explanation: ExplanationLine[]
  verdict?: ScoreVerdict
  verdictNote?: string
  /** Streak value before this event, used to undo it */
  streakBefore?: number
  lastStreakDateBefore?: string
  lastCleanDateBefore?: string
  scaleBefore?: number
}

export interface RevampData {
  version: 1
  routines: Routine[]
  goals: RevampGoal[]
  events: RevampEvent[]
  mode: LifeMode
  /** Ended non-normal modes, used for streak pauses and comeback bonuses */
  modeHistory: LifeMode[]
  createdAt: string
  updatedAt: string
}

// ─── API payloads ──────────────────────────────────────────────────────────

export interface RevampClientClock {
  /** The user's local date (YYYY-MM-DD) */
  localDate: string
  /** The user's local time (HH:MM) */
  localTime: string
}

export interface RevampStateResponse {
  revamp: RevampData
  /** Present when an action added a reward */
  event?: RevampEvent
  message?: string
}

export interface RevampNeedsConfirmation {
  needsConfirmation: true
  message: string
  usual: number
  unit: string
  suggestions: number[]
}

export type GoalSuggestionKind = 'grow' | 'routine' | 'quit' | 'courage'

export interface GoalSuggestion {
  kind: GoalSuggestionKind
  title: string
  emoji: string
  attribute: Attribute
  reason?: string
  grow?: {
    activity: string
    unit: string
    unitKind: UnitKind
    usualQuestion: string
    usualOptions: number[]
  }
  routine?: {
    title: string
    checkType: CheckType
    time?: string
    days: number[]
    question?: string
  }
  quit?: {
    triggerOptions: string[]
  }
  courage?: {
    steps: Array<{ title: string; expectedAnxiety: number }>
  }
}

export type CoachProposalKind = 'growth' | 'new_growth' | 'routine' | 'quit' | 'courage' | 'harmful' | 'unknown'

export interface CoachProposal {
  id: string
  kind: CoachProposalKind
  refId?: string
  stepId?: string
  title: string
  emoji: string
  attribute: Attribute
  /** The coach's reading of this part of the message */
  understood: string
  detail?: string
  amount?: number | null
  unit?: string
  unitKind?: UnitKind
  amountSource?: 'stated' | 'usual' | 'missing'
  question?: string
  options?: number[]
  quitType?: QuitEventType
  trigger?: string
  anxiety?: number | null
  note?: string
}

export interface CoachResponse {
  proposals: CoachProposal[]
  usedAI: boolean
}

// ─── Reminders (start and end of day notifications) ───────────────────────

export interface ReminderSlot {
  enabled: boolean
  /** Local time, 'HH:MM' */
  time: string
}

export interface ReminderSettings {
  morning: ReminderSlot
  evening: ReminderSlot
  /** IANA time zone, e.g. 'Asia/Kolkata' */
  timezone: string
}

export interface ReminderDevice {
  /** Short hash of the push endpoint */
  id: string
  createdAt: string
  label: string
  lastSentAt?: string
}

export interface RemindersState {
  publicKey: string
  settings: ReminderSettings
  devices: ReminderDevice[]
}
