import { randomUUID } from 'crypto'
import type {
  Attribute,
  CheckType,
  CoachProposal,
  CoachResponse,
  CourageGoal,
  GoalSuggestion,
  GrowthGoal,
  QuitEventType,
  QuitGoal,
  RevampData,
  UnitKind,
} from '../../shared/types'
import * as E from '../../shared/revamp/engine'
import { AIPromptType } from '../config/aiConfigs'
import { azureAIService } from './azureAIService'
import { logger } from '../../utils/logger'

// The AI only reads text into structure. Every field it returns is validated here, and anything
// unusable falls back to the offline heuristics in the shared engine.

const UNIT_KINDS: UnitKind[] = ['time', 'count', 'distance']
const CHECK_TYPES: CheckType[] = ['anytime', 'by_time', 'next_morning']
const QUIT_TYPES: QuitEventType[] = ['clean_day', 'urge_resisted', 'slip']

type Raw = Record<string, unknown>

const str = (value: unknown, max: number): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim().replace(/\s+/g, ' ').slice(0, max) : undefined

const num = (value: unknown, min: number, max: number): number | null => {
  const n = typeof value === 'string' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max ? n : null
}

const attr = (value: unknown, fallback: Attribute, allowDiscipline = true): Attribute =>
  E.ATTRIBUTES.includes(value as Attribute) && (allowDiscipline || value !== 'Discipline') ? (value as Attribute) : fallback

const oneEmoji = (value: unknown, fallback: string): string =>
  typeof value === 'string' && value.trim() && [...value.trim()].length <= 4 ? value.trim() : fallback

function parseJson(content: string): Raw | null {
  try {
    const parsed = JSON.parse(content)
    return parsed && typeof parsed === 'object' ? (parsed as Raw) : null
  } catch {
    const match = content.match(/\{[\s\S]*\}/)
    if (!match) return null
    try {
      return JSON.parse(match[0]) as Raw
    } catch {
      return null
    }
  }
}

// ─── Goal setup ────────────────────────────────────────────────────────────

function sanitizeSuggestion(raw: Raw): GoalSuggestion | null {
  const kind = raw.kind
  const title = str(raw.title, 60)
  if (!title || (kind !== 'grow' && kind !== 'routine' && kind !== 'quit' && kind !== 'courage')) return null
  const base = {
    kind,
    title,
    emoji: oneEmoji(raw.emoji, kind === 'grow' ? '🌱' : kind === 'routine' ? '🔁' : kind === 'quit' ? '🚫' : '🦁'),
    attribute: attr(
      raw.attribute,
      kind === 'courage' ? 'Charisma' : kind === 'quit' ? 'Discipline' : 'Strength',
      kind === 'routine' || kind === 'quit'
    ),
    reason: str(raw.reason, 200),
  } as GoalSuggestion

  if (kind === 'grow') {
    const grow = (raw.grow ?? {}) as Raw
    const unitKind = UNIT_KINDS.includes(grow.unitKind as UnitKind) ? (grow.unitKind as UnitKind) : 'time'
    const unit = str(grow.unit, 20) ?? (unitKind === 'time' ? 'min' : unitKind === 'distance' ? 'km' : 'times')
    const options = Array.isArray(grow.usualOptions)
      ? [...new Set(grow.usualOptions.map(o => num(o, 0.1, 100_000)).filter((o): o is number => o !== null))].slice(0, 5)
      : []
    base.grow = {
      activity: str(grow.activity, 60) ?? title,
      unit,
      unitKind,
      usualQuestion: str(grow.usualQuestion, 120) ?? E.amountQuestion({ unit, unitKind }),
      usualOptions: options.length ? options : unitKind === 'time' ? [10, 20, 30, 45] : [5, 10, 20, 40],
    }
  }
  if (kind === 'routine') {
    const routine = (raw.routine ?? {}) as Raw
    const checkType = CHECK_TYPES.includes(routine.checkType as CheckType) ? (routine.checkType as CheckType) : 'anytime'
    const time = E.isValidTime(routine.time) ? routine.time : undefined
    const days = Array.isArray(routine.days)
      ? [...new Set(routine.days.filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))]
      : []
    base.routine = {
      title: str(routine.title, 80) ?? title,
      checkType: checkType === 'by_time' && !time ? 'anytime' : checkType,
      time,
      days: days.length ? days.sort() : [0, 1, 2, 3, 4, 5, 6],
      question: checkType === 'next_morning' ? str(routine.question, 140) : undefined,
    }
  }
  if (kind === 'quit') {
    const quit = (raw.quit ?? {}) as Raw
    const triggers = Array.isArray(quit.triggerOptions)
      ? quit.triggerOptions.map(t => str(t, 40)).filter((t): t is string => !!t).slice(0, 6)
      : []
    base.quit = { triggerOptions: triggers.length ? triggers : ['😫 Stress', '🥱 Boredom', '🎉 Social plans', '🌙 Late night'] }
  }
  if (kind === 'courage') {
    const courage = (raw.courage ?? {}) as Raw
    const steps = Array.isArray(courage.steps)
      ? courage.steps
          .map(s => {
            const step = (s ?? {}) as Raw
            const stepTitle = str(step.title, 100)
            const anxiety = num(step.expectedAnxiety, 1, 10)
            return stepTitle ? { title: stepTitle, expectedAnxiety: Math.round(anxiety ?? 5) } : null
          })
          .filter((s): s is { title: string; expectedAnxiety: number } => !!s)
          .slice(0, 8)
      : []
    if (steps.length === 0) return null
    base.courage = { steps }
  }
  return base
}

export async function suggestGoals(
  text: string,
  existing: string[],
  multiple: boolean,
  allowAI = true
): Promise<{ suggestions: GoalSuggestion[]; usedAI: boolean }> {
  const result = allowAI
    ? await azureAIService.generateCompletion(AIPromptType.REVAMP_GOAL_SETUP, JSON.stringify({ text, multiple, existing }))
    : { success: false, error: 'hourly AI limit reached', data: undefined }
  if (result.success && result.data) {
    const parsed = parseJson(result.data.content)
    const raw = Array.isArray(parsed?.suggestions) ? (parsed.suggestions as Raw[]) : []
    const suggestions = raw
      .map(s => (s && typeof s === 'object' ? sanitizeSuggestion(s) : null))
      .filter((s): s is GoalSuggestion => !!s)
      .slice(0, multiple ? 5 : 1)
    if (suggestions.length) return { suggestions, usedAI: true }
    logger.warn('Goal setup AI returned no usable suggestions; using heuristics')
  } else {
    logger.warn(`Goal setup AI unavailable (${result.error ?? 'unknown error'}); using heuristics`)
  }
  const pieces = multiple
    ? text.split(/[.\n;]|\band\b/i).map(t => t.trim()).filter(t => t.length > 3).slice(0, 4)
    : [text]
  return { suggestions: pieces.map(p => E.heuristicGoalSuggestion(p)), usedAI: false }
}

// ─── Coach ─────────────────────────────────────────────────────────────────

function sanitizeCoachPart(revamp: RevampData, raw: Raw): CoachProposal | null {
  const type = raw.match_type
  const id = typeof raw.match_id === 'string' ? raw.match_id : undefined
  const understood = str(raw.understood, 200) ?? 'Something you did'
  const detail = str(raw.detail, 200)
  const amount = num(raw.amount, 0.01, 1_000_000)
  const base = { id: randomUUID(), understood, detail }

  if (type === 'growth') {
    const goal = revamp.goals.find((g): g is GrowthGoal => g.kind === 'grow' && g.id === id)
    if (!goal) return null
    return {
      ...base, kind: 'growth', refId: goal.id, title: goal.activity, emoji: goal.emoji, attribute: goal.attribute,
      amount, unit: goal.unit, unitKind: goal.unitKind, amountSource: amount === null ? 'missing' : 'stated',
    }
  }
  if (type === 'routine') {
    const routine = revamp.routines.find(r => r.id === id)
    if (!routine) return null
    return { ...base, kind: 'routine', refId: routine.id, title: E.fillTime(routine.title, routine.time), emoji: routine.emoji, attribute: routine.attribute }
  }
  if (type === 'quit') {
    const goal = revamp.goals.find((g): g is QuitGoal => g.kind === 'quit' && g.id === id)
    if (!goal) return null
    const quitType = QUIT_TYPES.includes(raw.quit_type as QuitEventType) ? (raw.quit_type as QuitEventType) : 'clean_day'
    return {
      ...base, kind: 'quit', refId: goal.id, title: goal.title, emoji: goal.emoji, attribute: goal.attribute,
      quitType, trigger: quitType === 'slip' ? str(raw.trigger, 40) : undefined,
    }
  }
  if (type === 'courage') {
    const goal = revamp.goals.find((g): g is CourageGoal => g.kind === 'courage' && g.id === id)
    if (!goal) return null
    const step = goal.ladder.find(s => s.id === raw.step_id) ?? E.courageProgress(revamp, goal).currentStep ?? goal.ladder[0]
    if (!step) return null
    const anxiety = num(raw.anxiety, 1, 10)
    return {
      ...base, kind: 'courage', refId: goal.id, stepId: step.id, title: step.title, emoji: goal.emoji,
      attribute: goal.attribute, anxiety: anxiety === null ? null : Math.round(anxiety),
    }
  }
  if (type === 'new_activity') {
    const activity = (raw.new_activity ?? {}) as Raw
    const name = str(activity.name, 60)
    if (!name) return null
    const unitKind = UNIT_KINDS.includes(activity.unit_kind as UnitKind) ? (activity.unit_kind as UnitKind) : 'time'
    const options = Array.isArray(activity.options)
      ? activity.options.map(o => num(o, 0.1, 100_000)).filter((o): o is number => o !== null)
      : []
    return {
      ...base, kind: 'new_growth', title: name, emoji: oneEmoji(activity.emoji, '🌱'), attribute: attr(activity.attribute, 'Strength', false),
      amount, unit: str(activity.unit, 20), unitKind, question: str(activity.question, 120), options,
    }
  }
  if (type === 'harmful') {
    return {
      ...base, kind: 'harmful', title: understood, emoji: '💛', attribute: 'Strength',
      note: str(raw.note, 240) ?? "This one isn't rewarded. Your health comes first.",
    }
  }
  return { ...base, kind: 'unknown', title: understood, emoji: '❔', attribute: 'Strength' }
}

export async function parseCoachMessage(revamp: RevampData, text: string, date: string, allowAI = true): Promise<CoachResponse> {
  const input = {
    message: text,
    growth_goals: revamp.goals
      .filter((g): g is GrowthGoal => g.kind === 'grow')
      .map(g => ({ id: g.id, activity: g.activity, goal: g.title, unit: g.unit, unit_kind: g.unitKind, usual: E.growthProfile(revamp, g, date).usual })),
    routines: revamp.routines.map(r => ({ id: r.id, title: E.fillTime(r.title, r.time) })),
    quit_goals: revamp.goals
      .filter((g): g is QuitGoal => g.kind === 'quit')
      .map(g => ({ id: g.id, title: g.title, triggers: g.triggers })),
    courage_goals: revamp.goals
      .filter((g): g is CourageGoal => g.kind === 'courage')
      .map(g => ({ id: g.id, title: g.title, ladder: g.ladder.map(s => ({ id: s.id, title: s.title })) })),
  }
  const result = allowAI
    ? await azureAIService.generateCompletion(AIPromptType.REVAMP_COACH, JSON.stringify(input))
    : { success: false, error: 'hourly AI limit reached', data: undefined }
  let proposals: CoachProposal[] = []
  let usedAI = false
  if (result.success && result.data) {
    const parsed = parseJson(result.data.content)
    const parts = Array.isArray(parsed?.parts) ? (parsed.parts as Raw[]) : []
    proposals = parts
      .slice(0, 8)
      .map(p => (p && typeof p === 'object' ? sanitizeCoachPart(revamp, p) : null))
      .filter((p): p is CoachProposal => !!p)
    usedAI = proposals.length > 0
  }
  if (!usedAI) {
    logger.warn(`Coach AI unavailable or empty (${result.error ?? 'no parts'}); using heuristics`)
    proposals = E.heuristicCoach(revamp, text, () => randomUUID())
  }
  return { proposals: proposals.map(p => E.completeProposal(revamp, p, date)), usedAI }
}
