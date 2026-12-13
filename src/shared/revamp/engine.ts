// Fixed-code reward engine for Today (reward engine revamp).
// Shared by the API (authoritative scoring) and the UI (previews), so a preview always
// matches what the server awards. Keep this file free of Node and browser APIs.

import type {
  Attribute,
  CheckAnswer,
  CheckType,
  CoachProposal,
  CourageGoal,
  CourageStep,
  ExplanationLine,
  GoalSuggestion,
  GrowthGoal,
  LifeMode,
  LifeModeKind,
  ModeRules,
  QuitEventType,
  QuitGoal,
  RevampData,
  RevampEvent,
  Routine,
  ScoreVerdict,
  UnitKind,
} from '../types/revamp.types'
import type { UnclaimedReward } from '../types/user.types'

// ─── Constants ─────────────────────────────────────────────────────────────

/** XP a growth goal earns for a session at the user's usual amount */
export const SESSION_XP = 20
export const ROUTINE_XP = 5
export const SHARDS_PER_XP = 2
export const STREAK_DECAY = 0.65
// Keeps the Cosmos `revamp` sub-document well under its 2 MB item limit (~600 bytes per event)
export const MAX_EVENTS = 1000
export const MORNING_STARTS_AT = '04:00'
export const SCALE_MIN = 0.7
export const SCALE_MAX = 1.3
export const MAX_URGES_PER_DAY = 3
/** A growth log at this multiple of usual or more counts as an intense day */
export const INTENSE_RATIO = 1.2
export const ATTRIBUTES: Attribute[] = ['Strength', 'Intelligence', 'Charisma', 'Discipline']
/** Attributes for goals that reward more effort (growth, courage); Discipline is for routines and quit goals */
export const EFFORT_ATTRIBUTES: Attribute[] = ['Strength', 'Intelligence', 'Charisma']

const HUMAN_LIMITS: Record<UnitKind, number> = { time: 720, count: 5000, distance: 300 }

// ─── Small helpers ─────────────────────────────────────────────────────────

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export const isValidDate = (value: unknown): value is string =>
  typeof value === 'string' && DATE_RE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
export const isValidTime = (value: unknown): value is string => typeof value === 'string' && TIME_RE.test(value)

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** 0 = Sunday … 6 = Saturday */
export const dayOfWeek = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay()

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

export const round1 = (n: number): number => Math.round(n * 10) / 10
export const round2 = (n: number): number => Math.round(n * 100) / 100
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n))

export function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function fmtTime(time?: string): string {
  if (!time || !isValidTime(time)) return ''
  const [h, m] = time.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}`
}

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function daysLabel(days: number[]): string {
  const key = [...days].sort((a, b) => a - b).join(',')
  if (key === '0,1,2,3,4,5,6') return 'Every day'
  if (key === '1,2,3,4,5') return 'Weekdays'
  if (key === '0,6') return 'Weekends'
  return [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(d => DAY_SHORT[d]).join(' · ')
}

export const shardsFor = (xp: number): number => round2(xp * SHARDS_PER_XP)

export function formatAmount(amount: number, unit: string, unitKind: UnitKind): string {
  const value = unitKind === 'distance' ? round1(amount) : Math.round(amount)
  return `${value.toLocaleString('en-US')} ${unit}`
}

/** "17–20 pages" */
export function formatRange(low: number, high: number, unit: string, unitKind: UnitKind): string {
  const value = (n: number) => (unitKind === 'distance' ? round1(n) : Math.round(n)).toLocaleString('en-US')
  return low === high ? formatAmount(low, unit, unitKind) : `${value(low)}–${value(high)} ${unit}`
}

export function amountQuestion(goal: Pick<GrowthGoal, 'unit' | 'unitKind'>): string {
  if (goal.unitKind === 'time') return 'How long was it?'
  if (goal.unitKind === 'distance') return 'How far did you go?'
  return `How many ${goal.unit}?`
}

/** Rounds to a step that reads naturally for the unit and size */
export function niceAmount(value: number, unitKind: UnitKind): number {
  if (value <= 0) return 0
  if (unitKind === 'distance') return value >= 10 ? Math.round(value) : Math.max(0.5, Math.round(value * 2) / 2)
  if (value >= 40 || (unitKind === 'time' && value >= 15)) return Math.max(5, Math.round(value / 5) * 5)
  return Math.max(1, Math.round(value))
}

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

// ─── Life modes ────────────────────────────────────────────────────────────

export interface ModePreset {
  kind: Exclude<LifeModeKind, 'custom'>
  label: string
  emoji: string
  description: string
  days: number
  rules: ModeRules
}

const NORMAL_RULES: ModeRules = {
  pauseStreaks: false,
  routinesOptional: false,
  stretchTargets: true,
  gentleMultiplier: 1,
}

export const MODE_PRESETS: ModePreset[] = [
  { kind: 'normal', label: 'Normal', emoji: '🟢', description: 'Standard rules · stretch targets on', days: 0, rules: NORMAL_RULES },
  {
    kind: 'sick', label: 'Sick', emoji: '🤒', days: 3,
    description: 'Streaks paused · gentle effort ×1.5 · no stretch targets · rest days earn XP',
    rules: { pauseStreaks: true, routinesOptional: true, stretchTargets: false, gentleMultiplier: 1.5 },
  },
  {
    kind: 'travel', label: 'Travelling', emoji: '✈️', days: 5,
    description: 'Routines optional · streaks paused · any effort counts',
    rules: { pauseStreaks: true, routinesOptional: true, stretchTargets: false, gentleMultiplier: 1.2 },
  },
  {
    kind: 'exam', label: 'Exam week', emoji: '📚', days: 7,
    description: 'Intelligence ×1.2 · other goals relaxed · streaks protected',
    rules: {
      pauseStreaks: true, routinesOptional: true, stretchTargets: false, gentleMultiplier: 1,
      boostAttribute: 'Intelligence', boostMultiplier: 1.2,
    },
  },
  {
    kind: 'low', label: 'Low energy', emoji: '😴', days: 1,
    description: 'Smaller targets · gentle effort ×1.2 · streaks protected',
    rules: { pauseStreaks: true, routinesOptional: false, stretchTargets: false, gentleMultiplier: 1.2 },
  },
]

export const CUSTOM_MODE_RULES: ModeRules = {
  pauseStreaks: true,
  routinesOptional: true,
  stretchTargets: false,
  gentleMultiplier: 1.2,
}

export function normalMode(from: string): LifeMode {
  return { kind: 'normal', label: 'Normal', emoji: '🟢', from, rules: { ...NORMAL_RULES } }
}

export function describeRules(rules: ModeRules): string {
  const isNormal = !rules.pauseStreaks && !rules.routinesOptional && rules.stretchTargets
    && rules.gentleMultiplier === 1 && !rules.boostAttribute
  if (isNormal) return MODE_PRESETS[0].description
  const parts: string[] = []
  if (rules.routinesOptional) parts.push('routines optional')
  if (rules.pauseStreaks) parts.push('streaks paused')
  if (!rules.stretchTargets) parts.push('no stretch targets')
  if (rules.gentleMultiplier > 1) parts.push(`gentle effort ×${rules.gentleMultiplier}`)
  if (rules.boostAttribute && rules.boostMultiplier) parts.push(`${rules.boostAttribute} ×${rules.boostMultiplier}`)
  return capitalize(parts.join(' · '))
}

/** The mode in effect on a date (expired modes fall back to normal) */
export function modeOn(revamp: RevampData, date: string): LifeMode {
  const active = revamp.mode
  if (active.kind !== 'normal' && active.from <= date && (!active.until || active.until >= date)) return active
  const past = revamp.modeHistory.find(m => m.from <= date && (!m.until || m.until >= date))
  return past ?? normalMode(date)
}

export const createDefaultRevamp = (nowIso: string, today: string): RevampData => ({
  version: 1,
  routines: [],
  goals: [],
  events: [],
  mode: normalMode(today),
  modeHistory: [],
  createdAt: nowIso,
  updatedAt: nowIso,
})

/** Moves an expired mode into history. Returns true if anything changed. */
export function settleMode(revamp: RevampData, today: string): boolean {
  const mode = revamp.mode
  if (mode.kind !== 'normal' && mode.until && mode.until < today) {
    revamp.modeHistory = [mode, ...revamp.modeHistory].slice(0, 50)
    revamp.mode = normalMode(addDays(mode.until, 1))
    return true
  }
  return false
}

/** A comeback bonus applies for 3 days after a mode of 3+ days ends, until the first growth log */
export function comebackActive(revamp: RevampData, date: string): LifeMode | null {
  if (modeOn(revamp, date).kind !== 'normal') return null
  const last = revamp.modeHistory[0]
  if (!last?.until || daysBetween(last.from, last.until) < 2) return null
  const daysSince = daysBetween(last.until, date)
  if (daysSince < 1 || daysSince > 3) return null
  const until = last.until
  const loggedSince = revamp.events.some(e => e.type === 'growth' && e.date > until)
  return loggedSince ? null : last
}

// ─── Routines ──────────────────────────────────────────────────────────────

export const CHECK_TYPE_INFO: Record<CheckType, { icon: string; title: string; description: string }> = {
  anytime: { icon: '✅', title: 'Any time today', description: "Tick it as soon as it's done." },
  by_time: {
    icon: '⏰', title: 'By a set time',
    description: 'Tick it before your time. The tap time is recorded; a late tick earns half.',
  },
  next_morning: {
    icon: '🌅', title: 'Confirm next morning',
    description: "For things that happen at night or while you sleep. It stays locked tonight; tomorrow morning you'll be asked how it went.",
  },
}

export interface RoutineTemplate {
  title: string
  emoji: string
  attribute: Attribute
  checkType: CheckType
  time?: string
  question?: string
}

export const ROUTINE_TEMPLATES: Array<{ group: string; items: RoutineTemplate[] }> = [
  {
    group: '😴 Sleep & wake',
    items: [
      { title: 'In bed by {time}', emoji: '😴', attribute: 'Discipline', checkType: 'next_morning', time: '23:00', question: 'Were you in bed by {time}?' },
      { title: 'Wake up by {time}', emoji: '⏰', attribute: 'Discipline', checkType: 'by_time', time: '06:30' },
      { title: 'No phone in bed', emoji: '📵', attribute: 'Discipline', checkType: 'next_morning', question: 'Did you keep your phone out of bed?' },
      { title: '7+ hours of sleep', emoji: '🛌', attribute: 'Strength', checkType: 'next_morning', question: 'Did you get 7+ hours of sleep?' },
    ],
  },
  {
    group: '💪 Body',
    items: [
      { title: 'Drink 2 L water', emoji: '💧', attribute: 'Strength', checkType: 'anytime' },
      { title: 'Walk 8,000 steps', emoji: '🚶', attribute: 'Strength', checkType: 'anytime' },
      { title: 'Stretch 10 min', emoji: '🤸', attribute: 'Strength', checkType: 'anytime' },
      { title: 'Take vitamins by {time}', emoji: '💊', attribute: 'Strength', checkType: 'by_time', time: '10:00' },
    ],
  },
  {
    group: '🧠 Mind',
    items: [
      { title: 'Meditate 10 min', emoji: '🧘', attribute: 'Discipline', checkType: 'anytime' },
      { title: 'Read 10 pages', emoji: '📖', attribute: 'Intelligence', checkType: 'anytime' },
      { title: 'Journal before {time}', emoji: '📓', attribute: 'Intelligence', checkType: 'by_time', time: '22:30' },
      { title: 'Plan tomorrow by {time}', emoji: '🗓️', attribute: 'Discipline', checkType: 'by_time', time: '22:00' },
    ],
  },
  {
    group: '🤝 People',
    items: [
      { title: 'Call family', emoji: '📞', attribute: 'Charisma', checkType: 'anytime' },
      { title: 'Message a friend', emoji: '💬', attribute: 'Charisma', checkType: 'anytime' },
      { title: 'Dinner without phone', emoji: '🍽️', attribute: 'Charisma', checkType: 'anytime' },
    ],
  },
  {
    group: '📱 Screen time',
    items: [
      { title: 'Screen time under 2 h', emoji: '📱', attribute: 'Discipline', checkType: 'next_morning', question: 'Was your screen time under 2 hours yesterday?' },
      { title: 'No phone for the first hour', emoji: '🌄', attribute: 'Discipline', checkType: 'anytime' },
    ],
  },
]

export const fillTime = (text: string, time?: string): string => text.replace('{time}', fmtTime(time) || 'your time')

export function morningQuestion(routine: Routine): string {
  if (routine.question) return fillTime(routine.question, routine.time)
  return `How did "${fillTime(routine.title, routine.time)}" go last night?`
}

export const routineEventFor = (revamp: RevampData, routineId: string, date: string): RevampEvent | undefined =>
  revamp.events.find(e => e.type === 'routine' && e.refId === routineId && e.date === date)

export type RoutineState = 'off' | 'open' | 'done' | 'overdue' | 'locked'

export interface RoutineStatus {
  state: RoutineState
  event?: RevampEvent
  optional: boolean
  paused: boolean
  /** One-line status for the row */
  sub: string
}

export function routineStatus(revamp: RevampData, routine: Routine, date: string, time: string): RoutineStatus {
  const mode = modeOn(revamp, date)
  const optional = mode.rules.routinesOptional
  const paused = mode.rules.pauseStreaks
  const streakText = routine.streak > 0 ? ` · 🔥 ${routine.streak}-day streak${paused ? ' (protected)' : ''}` : ''
  if (!routine.days.includes(dayOfWeek(date))) {
    return { state: 'off', optional, paused, sub: `Off today · ${daysLabel(routine.days)}` }
  }
  const event = routineEventFor(revamp, routine.id, date)
  if (routine.checkType === 'next_morning') {
    if (event) return { state: 'done', event, optional, paused, sub: `✓ Confirmed${streakText}` }
    return {
      state: 'locked', optional, paused,
      sub: `Tonight${routine.time ? ` by ${fmtTime(routine.time)}` : ''} · confirm tomorrow morning${streakText}`,
    }
  }
  if (event) {
    const at = event.localTime ? ` ${fmtTime(event.localTime)}` : ''
    const timing = event.late ? ' · late, half XP' : routine.checkType === 'by_time' ? ' · on time' : ''
    return { state: 'done', event, optional, paused, sub: `✓${at}${timing}${streakText}` }
  }
  if (routine.checkType === 'by_time' && routine.time) {
    if (time <= routine.time) {
      return { state: 'open', optional, paused, sub: `Before ${fmtTime(routine.time)}${streakText || ' · start a streak'}` }
    }
    return { state: 'overdue', optional, paused, sub: `Time passed (${fmtTime(routine.time)}) · a late tick earns half` }
  }
  return { state: 'open', optional, paused, sub: `Any time today${streakText || ' · start a streak'}` }
}

/** next_morning routines from last night that still need an answer */
export function morningPrompts(revamp: RevampData, date: string, time: string): Routine[] {
  if (time < MORNING_STARTS_AT) return []
  const yesterday = addDays(date, -1)
  return revamp.routines.filter(r =>
    r.checkType === 'next_morning'
    && r.days.includes(dayOfWeek(yesterday))
    && r.createdAt.slice(0, 10) <= yesterday
    && !routineEventFor(revamp, r.id, yesterday)
  )
}

export interface StreakUpdate {
  streak: number
  bestStreak: number
  lastStreakDate: string
  decayedDays: number
}

/** Applies soft decay for missed scheduled days, then the answer for `date` */
export function nextRoutineStreak(
  revamp: RevampData,
  routine: Routine,
  date: string,
  answer: CheckAnswer,
  late: boolean
): StreakUpdate {
  let streak = routine.streak
  let decayedDays = 0
  const last = routine.lastStreakDate
  if (last && last < date) {
    const gap = Math.min(daysBetween(last, date) - 1, 60)
    for (let i = 1; i <= gap; i++) {
      const day = addDays(last, i)
      if (!routine.days.includes(dayOfWeek(day))) continue
      if (routineEventFor(revamp, routine.id, day)) continue
      const rules = modeOn(revamp, day).rules
      if (rules.pauseStreaks || rules.routinesOptional) continue
      streak = Math.floor(streak * STREAK_DECAY)
      decayedDays++
    }
  }
  const paused = modeOn(revamp, date).rules.pauseStreaks
  if (answer === 'yes' && !late) streak += 1
  else if (answer === 'no' && !paused) streak = Math.floor(streak * STREAK_DECAY)
  return {
    streak,
    bestStreak: Math.max(routine.bestStreak, streak),
    lastStreakDate: last && last > date ? last : date,
    decayedDays,
  }
}

export interface Score {
  xp: number
  shards: number
  headline: string
  explanation: ExplanationLine[]
}

function finish(xp: number, headline: string, explanation: ExplanationLine[]): Score {
  const safeXp = Math.max(0, Math.floor(xp + 1e-9))
  const shards = shardsFor(safeXp)
  return { xp: safeXp, shards, headline, explanation: [...explanation, { label: 'Reward', value: `${safeXp} XP · ${shards} 💎` }] }
}

export function routineBaseXp(routine: Routine): number {
  if (routine.streak >= 21) return ROUTINE_XP + 2
  if (routine.streak >= 7) return ROUTINE_XP + 1
  return ROUTINE_XP
}

export function scoreRoutine(routine: Routine, answer: CheckAnswer, late: boolean): Score {
  const base = routineBaseXp(routine)
  const lines: ExplanationLine[] = [{
    label: 'Routine',
    value: `${base} XP${base > ROUTINE_XP ? ` (includes +${base - ROUTINE_XP} for a ${routine.streak}-day streak)` : ''}`,
  }]
  switch (answer) {
    case 'yes':
      if (late) {
        lines.push({ label: 'Ticked after your time', value: '×0.5 · streak kept' })
        return finish(Math.max(1, base / 2), '⏰ Done late · half XP', lines)
      }
      lines.push({ label: 'Done', value: '×1 · streak +1' })
      return finish(base, routine.checkType === 'by_time' ? '✓ On time' : '✓ Done', lines)
    case 'close':
      lines.push({ label: 'Close', value: '×0.5 · streak kept' })
      return finish(Math.max(1, base / 2), '🤏 Close · half XP', lines)
    case 'no':
      lines.push({ label: 'Honest "no"', value: '+1 XP for honesty · streak ×0.65 (not reset)' })
      return finish(1, '🙏 Thanks for being honest', lines)
    case 'excused':
      lines.push({ label: 'Something came up', value: '+1 XP · streak paused, not broken' })
      return finish(1, '⏸ Streak paused', lines)
  }
}

// ─── Growth goals ──────────────────────────────────────────────────────────

export function growthLogs(revamp: RevampData, goalId: string): RevampEvent[] {
  return revamp.events
    .filter(e => e.type === 'growth' && e.refId === goalId && typeof e.amount === 'number')
    .sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)))
}

function intenseDays(revamp: RevampData, date: string): number {
  const weekAgo = addDays(date, -6)
  return new Set(
    revamp.events
      .filter(e => e.type === 'growth' && e.attribute === 'Strength' && e.date >= weekAgo && e.date <= date && (e.ratio ?? 0) >= INTENSE_RATIO)
      .map(e => e.date)
  ).size
}

export interface GrowthProfile {
  usual: number
  best: number
  logCount: number
  recent: number[]
  /** Percent change of recent median vs the previous one; null when there's too little history */
  trend: number | null
  stretchLow: number
  stretchHigh: number
  /** Days in the last week with a Strength log at 1.2× usual or more */
  intenseDays: number
  todayTotal: number
  nextStep?: string
}

export function growthProfile(revamp: RevampData, goal: GrowthGoal, date: string): GrowthProfile {
  const logs = growthLogs(revamp, goal.id)
  const amounts = logs.map(l => l.amount as number)
  const recent = amounts.slice(-10)
  const seed = amounts.length < 5 ? [goal.usual] : []
  const usual = niceAmount(median([...seed, ...recent]), goal.unitKind) || goal.usual
  const best = amounts.length ? Math.max(...amounts) : 0
  let trend: number | null = null
  if (amounts.length >= 6) {
    const last3 = median(amounts.slice(-3))
    const prev3 = median(amounts.slice(-6, -3))
    if (prev3 > 0) trend = Math.round((last3 / prev3 - 1) * 100)
  }
  const todayTotal = logs.filter(l => l.date === date).reduce((sum, l) => sum + (l.amount as number), 0)
  let nextStep: string | undefined
  if (amounts.length >= 6 && best >= goal.usual * 1.5) {
    nextStep = `You've grown well past where you started (${formatAmount(goal.usual, goal.unit, goal.unitKind)}). More volume will soon stop being a stretch. Try a harder variation of ${goal.activity.toLowerCase()}?`
  }
  return {
    usual,
    best,
    logCount: amounts.length,
    recent,
    trend,
    stretchLow: niceAmount(usual * 1.1, goal.unitKind),
    stretchHigh: niceAmount(usual * 1.3, goal.unitKind),
    intenseDays: intenseDays(revamp, date),
    todayTotal,
    nextStep,
  }
}

export function stretchFor(ratio: number): { multiplier: number; label: string } {
  const pct = (ratio - 1) * 100
  if (pct < -5) return { multiplier: 0.9, label: 'Below your usual · keeps the habit alive' }
  if (pct <= 5) return { multiplier: 1, label: 'At your usual' }
  if (pct < 10) return { multiplier: 1.1, label: `+${Math.round(pct)}% vs your usual` }
  if (pct <= 30) return { multiplier: round2(1.2 + ((pct - 10) / 20) * 0.2), label: `🔥 Stretch zone · +${Math.round(pct)}%` }
  return { multiplier: 1.4, label: `🔥 Big stretch · +${Math.round(pct)}% (bonus capped)` }
}

export function amountOptions(usual: number, unitKind: UnitKind): number[] {
  const values = [usual * 0.75, usual, usual * 1.25].map(v => niceAmount(v, unitKind))
  return [...new Set(values)].filter(v => v > 0)
}

export interface Plausibility {
  plausible: boolean
  message?: string
  suggestions: number[]
}

export function checkPlausibility(goal: GrowthGoal, profile: GrowthProfile, amount: number): Plausibility {
  const unitIsHours = goal.unitKind === 'time' && /^h/i.test(goal.unit)
  const limit = unitIsHours ? 16 : HUMAN_LIMITS[goal.unitKind]
  const ratio = profile.usual > 0 ? amount / profile.usual : 1
  const tooFarFromUsual = profile.logCount > 0 && ratio > 3
  if (amount <= limit && !tooFarFromUsual) return { plausible: true, suggestions: [] }
  const typo = goal.unitKind === 'distance' ? round1(amount / 10) : Math.round(amount / 10)
  const suggestions = [...new Set([typo, profile.usual].filter(v => v > 0 && v !== amount))]
  const message = amount > limit
    ? `${formatAmount(amount, goal.unit, goal.unitKind)} is more than most people manage in a day. Typos happen. Which is right?`
    : `That's ${round1(ratio)}× your usual ${formatAmount(profile.usual, goal.unit, goal.unitKind)}. Nice if true! Typos happen too. Which is right?`
  return { plausible: false, message, suggestions }
}

export interface GrowthScoreInput {
  amount: number
  amountConfirmed: boolean
  date: string
  plausibilityConfirmed?: boolean
}

export type GrowthScore = Score & { ratio: number; plausibility: Plausibility; firstTime: boolean }

export function scoreGrowth(revamp: RevampData, goal: GrowthGoal, input: GrowthScoreInput): GrowthScore {
  const profile = growthProfile(revamp, goal, input.date)
  const plausibility = checkPlausibility(goal, profile, input.amount)
  const firstTime = profile.logCount === 0
  const usual = profile.usual
  const ratio = usual > 0 ? input.amount / usual : 1
  const rules = modeOn(revamp, input.date).rules
  const lines: ExplanationLine[] = []

  const safeLimit = firstTime ? Infinity : usual * 2
  const heldLimit = !plausibility.plausible && input.plausibilityConfirmed ? usual * 1.4 : Infinity
  const counted = Math.min(input.amount, safeLimit, heldLimit)
  const units = counted * goal.effort
  const unitSingular = goal.unit.replace(/s$/, '')
  lines.push({
    label: 'Effort',
    value: `${formatAmount(counted, goal.unit, goal.unitKind)} × ${round2(goal.effort)} XP per ${unitSingular} = ${round1(units)}`,
  })
  if (counted < input.amount) {
    lines.push(heldLimit < safeLimit
      ? { label: 'Held for now', value: "Counted up to 1.4× your usual until it's verified" }
      : { label: 'Safe limit', value: 'Counted up to 2× your usual. Extra volume earns no bonus.' })
  }

  let multiplier = 1
  let headline: string
  if (firstTime) {
    multiplier *= 1.5
    headline = '✨ First log · ×1.5'
    lines.push({ label: 'First attempt', value: '×1.5 · this starts your history' })
  } else {
    let stretch = stretchFor(ratio)
    if (!rules.stretchTargets && stretch.multiplier !== 1) {
      stretch = { multiplier: 1, label: 'No stretch targets in this mode' }
    }
    if (profile.intenseDays >= 5 && goal.attribute === 'Strength' && stretch.multiplier > 1) {
      stretch = { multiplier: 1, label: `${profile.intenseDays} intense days this week · no stretch bonus today` }
      lines.push({ label: 'Safety', value: 'Rest is rewarded too. Your streaks stay safe.' })
    }
    multiplier *= stretch.multiplier
    headline = stretch.label
    lines.push({ label: `vs your usual ${formatAmount(usual, goal.unit, goal.unitKind)}`, value: `${stretch.label} · ×${stretch.multiplier}` })
  }

  if (!input.amountConfirmed) {
    multiplier *= 0.95
    lines.push({ label: 'Amount from your usual', value: '×0.95 until you confirm it' })
  }
  if (rules.gentleMultiplier > 1 && ratio <= 1.05) {
    multiplier *= rules.gentleMultiplier
    lines.push({ label: 'Gentle effort in this mode', value: `×${rules.gentleMultiplier}` })
  }
  if (rules.boostAttribute === goal.attribute && rules.boostMultiplier) {
    multiplier *= rules.boostMultiplier
    lines.push({ label: `${goal.attribute} focus in this mode`, value: `×${rules.boostMultiplier}` })
  }
  if (!firstTime && comebackActive(revamp, input.date)) {
    multiplier *= 1.2
    lines.push({ label: 'Welcome back', value: '×1.2 comeback bonus' })
  }
  if (goal.scale !== 1) {
    multiplier *= goal.scale
    lines.push({ label: 'Your feedback on past scores', value: `×${round2(goal.scale)}` })
  }

  const xp = Math.max(1, units * multiplier)
  return { ...finish(xp, headline, lines), ratio: round2(ratio), plausibility, firstTime }
}

export function effortForUsual(usual: number): number {
  return round2(SESSION_XP / Math.max(usual, 0.1))
}

export function applyVerdict(scale: number, verdict: ScoreVerdict): number {
  if (verdict === 'easier') return round2(clamp(scale * 0.95, SCALE_MIN, SCALE_MAX))
  if (verdict === 'harder') return round2(clamp(scale * 1.05, SCALE_MIN, SCALE_MAX))
  return scale
}

// ─── Quit goals ────────────────────────────────────────────────────────────

export const quitEventsOn = (revamp: RevampData, goalId: string, date: string): RevampEvent[] =>
  revamp.events.filter(e => e.type === 'quit' && e.refId === goalId && e.date === date)

export function quitAvailability(revamp: RevampData, goal: QuitGoal, date: string): Record<QuitEventType, boolean> {
  const today = quitEventsOn(revamp, goal.id, date)
  const slipped = today.some(e => e.quitType === 'slip')
  return {
    clean_day: !slipped && !today.some(e => e.quitType === 'clean_day'),
    urge_resisted: today.filter(e => e.quitType === 'urge_resisted').length < MAX_URGES_PER_DAY,
    slip: true,
  }
}

export function scoreQuit(goal: QuitGoal, type: QuitEventType, paused: boolean): Score & { streak: number } {
  switch (type) {
    case 'clean_day': {
      const streak = goal.streak + 1
      const bonus = Math.min(Math.floor(goal.streak / 3), 10)
      return {
        ...finish(5 + bonus, `🛡️ Clean day ${streak}`, [
          { label: 'Clean day', value: '5 XP' },
          ...(bonus ? [{ label: `${goal.streak}-day clean streak`, value: `+${bonus} XP` }] : []),
        ]),
        streak,
      }
    }
    case 'urge_resisted':
      return { ...finish(4, '💪 Urge resisted', [{ label: 'Resisting an urge', value: `4 XP (up to ${MAX_URGES_PER_DAY} a day)` }]), streak: goal.streak }
    case 'slip': {
      const streak = paused ? goal.streak : Math.floor(goal.streak * STREAK_DECAY)
      return {
        ...finish(2, '🙏 Logged honestly', [
          { label: 'Honest slip', value: '+2 XP. Honesty keeps your data useful.' },
          { label: 'Streak', value: paused ? `${goal.streak} (protected by your mode)` : `${goal.streak} → ${streak} (×0.65, not reset)` },
        ]),
        streak,
      }
    }
  }
}

// ─── Courage goals ─────────────────────────────────────────────────────────

export const courageAttempts = (revamp: RevampData, goalId: string, stepId: string): RevampEvent[] =>
  revamp.events.filter(e => e.type === 'courage' && e.refId === goalId && e.stepId === stepId)

export function scoreCourage(revamp: RevampData, goal: CourageGoal, step: CourageStep, anxiety: number): Score {
  const level = clamp(Math.round(anxiety), 1, 10)
  const first = courageAttempts(revamp, goal.id, step.id).length === 0
  const base = 4 + level * 2.5
  const lines: ExplanationLine[] = [{ label: `Discomfort ${level}/10`, value: `4 + ${level} × 2.5 = ${round1(base)} XP` }]
  if (first) lines.push({ label: 'First time on this step', value: '×1.5' })
  const headline = level >= 7 ? '🦁 Brave · that was hard' : level >= 4 ? '💛 Uncomfortable, done anyway' : '🙂 Getting easier'
  return finish(base * (first ? 1.5 : 1), headline, lines)
}

export interface CourageProgress {
  currentStep?: CourageStep
  nextStep?: CourageStep
  suggestion?: string
}

export function courageProgress(revamp: RevampData, goal: CourageGoal): CourageProgress {
  for (let i = 0; i < goal.ladder.length; i++) {
    const step = goal.ladder[i]
    const lastTwo = courageAttempts(revamp, goal.id, step.id).slice(-2)
    const mastered = lastTwo.length === 2 && lastTwo.every(a => (a.anxiety ?? 10) <= 3)
    if (!mastered) {
      const previous = i > 0 ? goal.ladder[i - 1] : undefined
      return {
        currentStep: step,
        nextStep: goal.ladder[i + 1],
        suggestion: previous ? `"${previous.title}" stopped being scary. Next up: "${step.title}".` : undefined,
      }
    }
  }
  return { suggestion: 'Every step on this ladder feels easy now. Add a harder one!' }
}

// ─── Rest ──────────────────────────────────────────────────────────────────

export function restAvailable(revamp: RevampData, date: string): boolean {
  if (revamp.events.some(e => e.type === 'rest' && e.date === date)) return false
  return modeOn(revamp, date).kind !== 'normal' || intenseDays(revamp, date) >= 4
}

export const scoreRest = (): Score =>
  finish(5, '🛌 Rest counts', [{ label: 'Planned rest', value: '5 XP · recovery is part of the plan' }])

// ─── Rewards bridge ────────────────────────────────────────────────────────

export function toUnclaimedReward(event: RevampEvent): UnclaimedReward {
  return {
    activityName: `${event.emoji} ${event.title}`,
    matchType: 'today',
    category: event.attribute,
    goalLink: event.headline,
    effortRatio: event.ratio ?? 1,
    xpEarned: event.xp,
    shardsEarned: event.shards,
    calculationNotes: event.explanation.map(l => `${l.label}: ${l.value}`).join(' · '),
    timestamp: event.createdAt,
    activityDate: event.date,
    systemVersion: 'v3',
    revampEventId: event.id,
  }
}

export interface DaySummary {
  xp: number
  shards: number
  count: number
}

export function daySummary(revamp: RevampData, date: string): DaySummary {
  const events = revamp.events.filter(e => e.date === date)
  return {
    xp: events.reduce((s, e) => s + e.xp, 0),
    shards: round2(events.reduce((s, e) => s + e.shards, 0)),
    count: events.length,
  }
}

// ─── Heuristic fallbacks (used when the AI is unavailable) ─────────────────

interface UnitGuess { activity: string; unit: string; unitKind: UnitKind; attribute: Attribute; emoji: string; options: number[] }

const UNIT_GUESSES: Array<{ re: RegExp; guess: UnitGuess }> = [
  { re: /push-?\s?ups?/, guess: { activity: 'Push-ups', unit: 'reps', unitKind: 'count', attribute: 'Strength', emoji: '💪', options: [10, 20, 40, 60] } },
  { re: /squats?/, guess: { activity: 'Squats', unit: 'reps', unitKind: 'count', attribute: 'Strength', emoji: '🦵', options: [15, 30, 50, 80] } },
  { re: /pull-?\s?ups?|chin-?\s?ups?/, guess: { activity: 'Pull-ups', unit: 'reps', unitKind: 'count', attribute: 'Strength', emoji: '🧗', options: [3, 5, 10, 20] } },
  { re: /\b(run|ran|running|jog|jogging)\b/, guess: { activity: 'Running', unit: 'km', unitKind: 'distance', attribute: 'Strength', emoji: '🏃', options: [2, 3, 5, 10] } },
  { re: /\b(cycl|bike|biking)/, guess: { activity: 'Cycling', unit: 'km', unitKind: 'distance', attribute: 'Strength', emoji: '🚴', options: [5, 10, 20, 40] } },
  { re: /\bswim/, guess: { activity: 'Swimming', unit: 'laps', unitKind: 'count', attribute: 'Strength', emoji: '🏊', options: [10, 20, 30, 40] } },
  { re: /\b(walk|walked|walking|steps)\b/, guess: { activity: 'Walking', unit: 'min', unitKind: 'time', attribute: 'Strength', emoji: '🚶', options: [15, 30, 45, 60] } },
  { re: /\b(gym|workout|lift|weights|yoga|climb)/, guess: { activity: 'Workout', unit: 'min', unitKind: 'time', attribute: 'Strength', emoji: '🏋️', options: [20, 30, 45, 60] } },
  { re: /\b(read|reading|book)/, guess: { activity: 'Reading', unit: 'pages', unitKind: 'count', attribute: 'Intelligence', emoji: '📖', options: [5, 10, 20, 40] } },
  { re: /leetcode|coding problems?|\bdsa\b/, guess: { activity: 'Coding problems', unit: 'problems', unitKind: 'count', attribute: 'Intelligence', emoji: '🧩', options: [1, 2, 3, 5] } },
  { re: /\b(study|studied|learn|course|practi[cs]e|piano|guitar|language|duolingo|code|coding|write|writing)/, guess: { activity: 'Practice', unit: 'min', unitKind: 'time', attribute: 'Intelligence', emoji: '🧠', options: [15, 30, 45, 60] } },
  { re: /meditat/, guess: { activity: 'Meditation', unit: 'min', unitKind: 'time', attribute: 'Intelligence', emoji: '🧘', options: [5, 10, 15, 20] } },
  { re: /\b(friends?|social|network|people|conversations?)\b/, guess: { activity: 'Conversations', unit: 'conversations', unitKind: 'count', attribute: 'Charisma', emoji: '🗣️', options: [1, 2, 3, 5] } },
]

function guessUnit(text: string): UnitGuess | undefined {
  const lower = text.toLowerCase()
  return UNIT_GUESSES.find(g => g.re.test(lower))?.guess
}

function attributeFor(text: string): Attribute {
  const lower = text.toLowerCase()
  if (/(speak|talk|friend|social|people|confiden|network|date|family|call)/.test(lower)) return 'Charisma'
  if (/(wake|in bed|bedtime|alarm|phone|screen|scroll|meditat|plan tomorrow|plan the day|on time)/.test(lower)) return 'Discipline'
  if (/(read|study|learn|code|book|plan|journal|focus|exam)/.test(lower)) return 'Intelligence'
  return 'Strength'
}

/** Growth and courage goals scale with effort, so they can't count toward Discipline */
const effortAttribute = (attribute: Attribute): Attribute => (attribute === 'Discipline' ? 'Intelligence' : attribute)

function parseClockTime(lower: string, night: boolean): string | undefined {
  const match = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/)
  if (!match) return undefined
  let hour = Number(match[1])
  if (hour > 23) return undefined
  if (match[3] === 'pm' && hour < 12) hour += 12
  if (match[3] === 'am' && hour === 12) hour = 0
  if (!match[3] && night && hour < 12 && hour >= 6) hour += 12
  const time = `${String(hour).padStart(2, '0')}:${match[2] ?? '00'}`
  return isValidTime(time) ? time : undefined
}

export function heuristicGoalSuggestion(text: string): GoalSuggestion {
  const clean = text.trim().replace(/\s+/g, ' ').slice(0, 120)
  const lower = clean.toLowerCase()
  const attribute = attributeFor(lower)
  if (/\b(stop|quit|less|cut down|no more|avoid|give up|stay off|biting|smok|vap|scroll|junk|sugar|alcohol)/.test(lower)) {
    const title = capitalize(clean.replace(/^(i want to |i'd like to |to )?(stop|quit|give up|avoid|cut down on|no more|stay off)\s*/i, '') || clean)
    return {
      kind: 'quit', title, emoji: '🚫', attribute: 'Discipline',
      reason: 'Sounds like something to stay off, so clean days and resisted urges earn XP.',
      quit: { triggerOptions: ['😫 Stress', '🥱 Boredom', '🎉 Social plans', '🌙 Late night'] },
    }
  }
  if (/(afraid|scared|fear|nervous|anxious|shy|confiden|public speaking|speak up|stranger|phone calls?)/.test(lower)) {
    return {
      kind: 'courage', title: capitalize(clean), emoji: '🦁', attribute: 'Charisma',
      reason: 'This is about facing discomfort, so rewards follow how scary each step felt.',
      courage: {
        steps: [
          { title: 'A small version of it', expectedAnxiety: 3 },
          { title: 'A medium version of it', expectedAnxiety: 5 },
          { title: "The thing you've been avoiding", expectedAnxiety: 8 },
        ],
      },
    }
  }
  const strongRoutine = /(wake|in bed|bedtime|sleep|floss|vitamin|water)/.test(lower)
  const weakRoutine = /(every ?day|daily|each (morning|night)|by \d|journal|plan tomorrow|meditat)/.test(lower)
  if (strongRoutine || (weakRoutine && !guessUnit(lower))) {
    const night = /(bed|sleep|night|phone)/.test(lower)
    const wake = /wake/.test(lower)
    const time = parseClockTime(lower, night)
    const checkType: CheckType = wake ? 'by_time' : night ? 'next_morning' : time ? 'by_time' : 'anytime'
    return {
      kind: 'routine', title: capitalize(clean), emoji: wake ? '⏰' : night ? '😴' : '🔁', attribute,
      reason: 'A steady daily habit: small fixed rewards plus a streak.',
      routine: {
        title: capitalize(clean),
        checkType,
        time: time ?? (wake ? '06:30' : night ? '23:00' : undefined),
        days: [0, 1, 2, 3, 4, 5, 6],
        question: checkType === 'next_morning' ? `Did you manage "${clean}" last night?` : undefined,
      },
    }
  }
  const guess = guessUnit(lower) ?? { activity: capitalize(clean), unit: 'min', unitKind: 'time' as UnitKind, attribute: effortAttribute(attribute), emoji: '🌱', options: [15, 30, 45, 60] }
  return {
    kind: 'grow', title: capitalize(clean), emoji: guess.emoji, attribute: guess.attribute,
    reason: 'Something to grow, so rewards follow your effort compared with your usual.',
    grow: {
      activity: guess.activity,
      unit: guess.unit,
      unitKind: guess.unitKind,
      usualQuestion: guess.unitKind === 'time'
        ? 'How long is a usual session for you?'
        : guess.unitKind === 'distance' ? 'How far do you usually go?' : `How many ${guess.unit} is usual for you?`,
      usualOptions: guess.options,
    },
  }
}

const NUMBER_RE = /(\d+(?:\.\d+)?)/

function toWords(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2).map(w => w.replace(/s$/, ''))
}

function wordsMatch(text: string, label: string): boolean {
  const labelWords = toWords(label)
  const textWords = toWords(text)
  return labelWords.some(w => textWords.some(t => t === w || (t.length > 3 && w.length > 3 && (t.startsWith(w) || w.startsWith(t)))))
}

/** Very small offline parser so the coach still works without the AI */
export function heuristicCoach(revamp: RevampData, text: string, makeId: () => string): CoachProposal[] {
  const parts = text.split(/[.;\n,]|\band then\b|\bthen\b|\band\b/i).map(p => p.trim()).filter(Boolean)
  const proposals: CoachProposal[] = []
  for (const part of parts) {
    const lower = part.toLowerCase()
    const growth = revamp.goals.find((g): g is GrowthGoal => g.kind === 'grow' && (wordsMatch(part, g.activity) || wordsMatch(part, g.title)))
    const routine = revamp.routines.find(r => wordsMatch(part, r.title.replace('{time}', '')))
    const quit = revamp.goals.find((g): g is QuitGoal => g.kind === 'quit' && wordsMatch(part, g.title))
    const courage = revamp.goals.find((g): g is CourageGoal => g.kind === 'courage' && (wordsMatch(part, g.title) || g.ladder.some(s => wordsMatch(part, s.title))))
    const numberMatch = part.match(NUMBER_RE)
    const amount = numberMatch ? Number(numberMatch[1]) : null
    if (growth) {
      proposals.push({
        id: makeId(), kind: 'growth', refId: growth.id, title: growth.activity, emoji: growth.emoji, attribute: growth.attribute,
        understood: part, amount, unit: growth.unit, unitKind: growth.unitKind,
        amountSource: amount === null ? 'missing' : 'stated',
      })
    } else if (quit) {
      const slipped = /(slip|gave in|caved|had some|ate|smoked|relapse|failed)/.test(lower)
      const resisted = /(resist|urge|craving|didn't|did not|skipped)/.test(lower)
      proposals.push({
        id: makeId(), kind: 'quit', refId: quit.id, title: quit.title, emoji: quit.emoji, attribute: quit.attribute,
        understood: part, quitType: slipped ? 'slip' : resisted ? 'urge_resisted' : 'clean_day',
      })
    } else if (courage) {
      const step = courage.ladder.find(s => wordsMatch(part, s.title)) ?? courageProgress(revamp, courage).currentStep
      proposals.push({
        id: makeId(), kind: 'courage', refId: courage.id, stepId: step?.id, title: step?.title ?? courage.title,
        emoji: courage.emoji, attribute: courage.attribute, understood: part, anxiety: null,
      })
    } else if (routine) {
      proposals.push({
        id: makeId(), kind: 'routine', refId: routine.id, title: fillTime(routine.title, routine.time), emoji: routine.emoji,
        attribute: routine.attribute, understood: part,
      })
    } else {
      const guess = guessUnit(part)
      if (guess) {
        proposals.push({
          id: makeId(), kind: 'new_growth', title: guess.activity, emoji: guess.emoji, attribute: guess.attribute,
          understood: part, amount, unit: guess.unit, unitKind: guess.unitKind,
          amountSource: amount === null ? 'missing' : 'stated',
          question: amountQuestion({ unit: guess.unit, unitKind: guess.unitKind }),
          options: guess.options,
        })
      } else {
        proposals.push({ id: makeId(), kind: 'unknown', title: capitalize(part), emoji: '❔', attribute: attributeFor(part), understood: part })
      }
    }
  }
  return proposals
}

/** Fills in usual-based options for growth proposals and normalises new activities */
export function completeProposal(revamp: RevampData, proposal: CoachProposal, date: string): CoachProposal {
  if (proposal.kind === 'growth' && proposal.refId) {
    const goal = revamp.goals.find((g): g is GrowthGoal => g.kind === 'grow' && g.id === proposal.refId)
    if (!goal) return { ...proposal, kind: 'unknown' }
    const profile = growthProfile(revamp, goal, date)
    const missing = !(typeof proposal.amount === 'number' && proposal.amount > 0)
    return {
      ...proposal,
      title: goal.activity,
      emoji: goal.emoji,
      attribute: goal.attribute,
      unit: goal.unit,
      unitKind: goal.unitKind,
      amount: missing ? profile.usual : proposal.amount,
      amountSource: missing ? 'usual' : 'stated',
      question: amountQuestion(goal),
      options: amountOptions(profile.usual, goal.unitKind),
    }
  }
  if (proposal.kind === 'new_growth') {
    const unitKind = proposal.unitKind ?? 'time'
    const unit = proposal.unit || (unitKind === 'time' ? 'min' : unitKind === 'distance' ? 'km' : 'times')
    const options = proposal.options?.filter(n => n > 0).slice(0, 4)
    const hasAmount = typeof proposal.amount === 'number' && proposal.amount > 0
    return {
      ...proposal,
      unit,
      unitKind,
      amount: hasAmount ? proposal.amount : null,
      amountSource: hasAmount ? 'stated' : 'missing',
      question: proposal.question || amountQuestion({ unit, unitKind }),
      options: options?.length ? options : unitKind === 'time' ? [10, 20, 30, 45] : unitKind === 'distance' ? [1, 3, 5, 10] : [1, 5, 10, 20],
    }
  }
  return proposal
}
