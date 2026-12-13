import type { Request, Response } from 'express'
import { randomUUID } from 'crypto'
import type {
  Attribute,
  CheckAnswer,
  CheckType,
  CompletedTask,
  CourageGoal,
  CourageStep,
  EventSource,
  GrowthGoal,
  LifeMode,
  ModeRules,
  QuitEventType,
  QuitGoal,
  RevampData,
  RevampEvent,
  RevampGoal,
  Routine,
  ScoreVerdict,
  UnclaimedReward,
  UnclaimedRewards,
  UnitKind,
  User,
} from '../../shared/types'
import * as E from '../../shared/revamp/engine'
import { findSessionById, findUserById, updateSessionLastAccess, updateUser } from '../utils/dataOperations'
import { createErrorResponse, createSuccessResponse, ErrorMessages } from '../utils/responseHelpers'
import { parseCoachMessage, suggestGoals } from '../services/revampAI'
import { logger } from '../../utils/logger'

// ─── Validation helpers ────────────────────────────────────────────────────

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const fail = (status: number, message: string): never => {
  throw new HttpError(status, message)
}

function text(value: unknown, field: string, max: number, required = true): string {
  if (typeof value !== 'string' || !value.trim()) {
    if (required) fail(400, `${field} is required`)
    return ''
  }
  const trimmed = value.trim().replace(/\s+/g, ' ')
  if (trimmed.length > max) fail(400, `${field} must be at most ${max} characters`)
  return trimmed
}

const optionalText = (value: unknown, field: string, max: number): string | undefined =>
  text(value, field, max, false) || undefined

function emoji(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() && [...value.trim()].length <= 4 ? value.trim() : fallback
}

function attribute(value: unknown, allowDiscipline = true): Attribute {
  if (!E.ATTRIBUTES.includes(value as Attribute)) fail(400, `attribute must be one of: ${E.ATTRIBUTES.join(', ')}`)
  if (value === 'Discipline' && !allowDiscipline) {
    fail(400, 'Discipline is earned by keeping routines and quit goals; pick Strength, Intelligence or Charisma for this goal')
  }
  return value as Attribute
}

function positiveNumber(value: unknown, field: string, max = 1_000_000): number {
  const n = typeof value === 'string' ? Number(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > max) fail(400, `${field} must be a positive number`)
  return n as number
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (!allowed.includes(value as T)) fail(400, `${field} must be one of: ${allowed.join(', ')}`)
  return value as T
}

const CHECK_TYPES = ['anytime', 'by_time', 'next_morning'] as const
const UNIT_KINDS = ['time', 'count', 'distance'] as const
const ANSWERS = ['yes', 'close', 'no', 'excused'] as const
const QUIT_TYPES = ['clean_day', 'urge_resisted', 'slip'] as const
const VERDICTS = ['easier', 'right', 'harder'] as const
const MODE_KINDS = ['normal', 'sick', 'travel', 'exam', 'low', 'custom'] as const

interface Clock { date: string; time: string }

/** The user's local date and time, accepted when within a day of the server's UTC date */
function readClock(source: Record<string, unknown>): Clock {
  const { localDate, localTime } = source
  if (!E.isValidDate(localDate) || !E.isValidTime(localTime)) fail(400, 'localDate (YYYY-MM-DD) and localTime (HH:MM) are required')
  const serverDate = new Date().toISOString().slice(0, 10)
  if (Math.abs(E.daysBetween(serverDate, localDate as string)) > 1) fail(400, 'localDate is too far from the current date')
  return { date: localDate as string, time: localTime as string }
}

// ─── Persistence ───────────────────────────────────────────────────────────

const userLocks = new Map<string, Promise<unknown>>()

function withUserLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const previous = userLocks.get(userId) ?? Promise.resolve()
  const run = previous.catch(() => undefined).then(task)
  userLocks.set(userId, run)
  const cleanup = () => {
    if (userLocks.get(userId) === run) userLocks.delete(userId)
  }
  run.then(cleanup, cleanup)
  return run
}

async function authenticate(sessionId: unknown): Promise<User> {
  if (typeof sessionId !== 'string' || !sessionId.trim()) fail(400, 'A valid sessionId is required')
  const session = await findSessionById((sessionId as string).trim())
  if (!session) fail(401, ErrorMessages.INVALID_SESSION)
  await updateSessionLastAccess((sessionId as string).trim())
  const user = await findUserById(session!.userId)
  if (!user) fail(404, ErrorMessages.USER_NOT_FOUND)
  return user as User
}

function loadRevamp(user: User, today: string): RevampData {
  const revamp = user.revamp ? structuredClone(user.revamp) : E.createDefaultRevamp(new Date().toISOString(), today)
  E.settleMode(revamp, today)
  return revamp
}

function buildUnclaimed(activities: UnclaimedReward[], nowIso: string): UnclaimedRewards | null {
  if (activities.length === 0) return null
  const categoryBreakdown: Record<UnclaimedReward['category'], { xp: number; shards: number }> = {
    Strength: { xp: 0, shards: 0 },
    Intelligence: { xp: 0, shards: 0 },
    Charisma: { xp: 0, shards: 0 },
    Discipline: { xp: 0, shards: 0 },
  }
  for (const activity of activities) {
    const bucket = categoryBreakdown[activity.category]
    bucket.xp += activity.xpEarned
    bucket.shards = E.round2(bucket.shards + activity.shardsEarned)
  }
  return {
    activities,
    totalXP: activities.reduce((sum, a) => sum + a.xpEarned, 0),
    totalShards: E.round2(activities.reduce((sum, a) => sum + a.shardsEarned, 0)),
    categoryBreakdown,
    lastUpdated: nowIso,
  }
}

function toCompletedTask(event: RevampEvent): CompletedTask {
  const reward: Partial<UnclaimedReward> = E.toUnclaimedReward(event)
  delete reward.activityDate
  return reward as CompletedTask
}

interface ActionResult {
  event?: RevampEvent
  removeEventId?: string
  message?: string
}

async function save(user: User, revamp: RevampData, result: ActionResult): Promise<User> {
  const nowIso = new Date().toISOString()
  revamp.updatedAt = nowIso
  if (revamp.events.length > E.MAX_EVENTS) {
    revamp.events = [...revamp.events].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, E.MAX_EVENTS)
  }
  const updates: Partial<User> = { revamp }
  let activities = user.unclaimedRewards?.activities ?? []
  let dailyTasks = user.taskHistory?.dailyTasks ?? []
  let rewardsChanged = false

  if (result.removeEventId) {
    const id = result.removeEventId
    activities = activities.filter(a => a.revampEventId !== id)
    dailyTasks = dailyTasks
      .map(day => ({ ...day, tasks: day.tasks.filter(t => t.revampEventId !== id) }))
      .filter(day => day.tasks.length > 0)
    rewardsChanged = true
  }
  if (result.event && result.event.xp > 0) {
    const event = result.event
    activities = [...activities, E.toUnclaimedReward(event)]
    const index = dailyTasks.findIndex(day => day.date === event.date)
    dailyTasks = index >= 0
      ? dailyTasks.map((day, i) => (i === index ? { ...day, tasks: [...day.tasks, toCompletedTask(event)] } : day))
      : [...dailyTasks, { date: event.date, tasks: [toCompletedTask(event)] }]
    rewardsChanged = true
  }
  if (rewardsChanged) {
    updates.unclaimedRewards = buildUnclaimed(activities, nowIso) as UnclaimedRewards
    updates.taskHistory = { dailyTasks, lastUpdated: nowIso }
  }
  const saved = await updateUser(user.id, updates)
  if (!saved) fail(404, ErrorMessages.USER_NOT_FOUND)
  return saved as User
}

type Action = (ctx: { user: User; revamp: RevampData; clock: Clock; body: Record<string, unknown> }) => ActionResult | Promise<ActionResult>

function revampAction(action: Action) {
  return async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>
      const clock = readClock(body)
      const authUser = await authenticate(body.sessionId)
      const payload = await withUserLock(authUser.id, async () => {
        const user = (await findUserById(authUser.id)) ?? fail(404, ErrorMessages.USER_NOT_FOUND)
        const revamp = loadRevamp(user as User, clock.date)
        const result = await action({ user: user as User, revamp, clock, body })
        await save(user as User, revamp, result)
        return { revamp, event: result.event, message: result.message }
      })
      res.json(createSuccessResponse(payload.message ?? 'Saved', payload))
    } catch (error) {
      respondError(res, error)
    }
  }
}

function respondError(res: Response, error: unknown) {
  if (error instanceof HttpError) {
    res.status(error.status).json(createErrorResponse(error.message))
    return
  }
  logger.error('Revamp route error:', error)
  res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
}

function newEvent(
  clock: Clock,
  fields: Omit<RevampEvent, 'id' | 'createdAt' | 'localTime' | 'source'> & { source?: EventSource }
): RevampEvent {
  return {
    ...fields,
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    localTime: clock.time,
    source: fields.source ?? 'manual',
  }
}

const source = (value: unknown): EventSource => (value === 'coach' ? 'coach' : 'manual')

function findGoal<K extends RevampGoal['kind']>(revamp: RevampData, id: unknown, kind: K): Extract<RevampGoal, { kind: K }> {
  const goal = revamp.goals.find(g => g.id === id && g.kind === kind)
  if (!goal) fail(404, 'Goal not found')
  return goal as Extract<RevampGoal, { kind: K }>
}

// ─── State ─────────────────────────────────────────────────────────────────

export async function getRevampState(req: Request, res: Response) {
  try {
    const clock = readClock(req.query as Record<string, unknown>)
    const authUser = await authenticate(req.params.sessionId)
    const revamp = await withUserLock(authUser.id, async () => {
      const user = ((await findUserById(authUser.id)) ?? fail(404, ErrorMessages.USER_NOT_FOUND)) as User
      const current = loadRevamp(user, clock.date)
      const before = user.revamp
      // Persist first use and expired modes so later reads agree
      if (!before || before.mode.kind !== current.mode.kind || before.mode.from !== current.mode.from) {
        await save(user, current, {})
      }
      return current
    })
    res.json(createSuccessResponse('Today loaded', { revamp }))
  } catch (error) {
    respondError(res, error)
  }
}

// ─── Routines ──────────────────────────────────────────────────────────────

export const saveRoutine = revampAction(({ revamp, body }) => {
  const input = (body.routine ?? {}) as Record<string, unknown>
  const checkType = oneOf<CheckType>(input.checkType, CHECK_TYPES, 'checkType')
  const time = input.time === undefined || input.time === '' || input.time === null ? undefined : input.time
  if (time !== undefined && !E.isValidTime(time)) fail(400, 'time must be HH:MM')
  if (checkType === 'by_time' && !time) fail(400, 'A time is required for "by a set time" routines')
  const days = Array.isArray(input.days) ? [...new Set(input.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6))] as number[] : []
  if (days.length === 0) fail(400, 'Pick at least one day')
  const fields = {
    title: text(input.title, 'title', 80),
    emoji: emoji(input.emoji, '⭐'),
    attribute: attribute(input.attribute),
    checkType,
    time: time as string | undefined,
    days: days.sort(),
    question: checkType === 'next_morning' ? optionalText(input.question, 'question', 140) : undefined,
  }
  const existing = typeof input.id === 'string' ? revamp.routines.find(r => r.id === input.id) : undefined
  if (input.id && !existing) fail(404, 'Routine not found')
  if (existing) {
    Object.assign(existing, fields)
    return { message: 'Routine updated' }
  }
  if (revamp.routines.length >= 30) fail(400, 'You can have up to 30 routines')
  const routine: Routine = { ...fields, id: randomUUID(), createdAt: new Date().toISOString(), streak: 0, bestStreak: 0 }
  revamp.routines.push(routine)
  return { message: 'Routine added' }
})

export const deleteRoutine = revampAction(({ revamp, body }) => {
  const before = revamp.routines.length
  revamp.routines = revamp.routines.filter(r => r.id !== body.routineId)
  if (revamp.routines.length === before) fail(404, 'Routine not found')
  return { message: 'Routine removed' }
})

export const checkInRoutine = revampAction(({ revamp, clock, body }) => {
  const routine = revamp.routines.find(r => r.id === body.routineId) ?? fail(404, 'Routine not found')
  const date = E.isValidDate(body.date) ? body.date : clock.date
  const answer = oneOf<CheckAnswer>(body.answer ?? 'yes', ANSWERS, 'answer')
  if (!routine.days.includes(E.dayOfWeek(date))) fail(400, 'This routine is off that day')
  if (E.routineEventFor(revamp, routine.id, date)) fail(409, 'Already checked in')
  if (routine.checkType === 'next_morning') {
    if (date !== E.addDays(clock.date, -1)) fail(400, "Night routines are confirmed the next morning, so tonight's can't be ticked yet")
    if (clock.time < E.MORNING_STARTS_AT) fail(400, `Morning check-ins open at ${E.fmtTime(E.MORNING_STARTS_AT)}`)
  } else {
    if (date !== clock.date) fail(400, 'Routines can only be ticked for today')
    if (answer !== 'yes') fail(400, 'Only "done" can be logged for this routine')
  }
  const late = routine.checkType === 'by_time' && !!routine.time && clock.time > routine.time
  const score = E.scoreRoutine(routine, answer, late)
  const streak = E.nextRoutineStreak(revamp, routine, date, answer, late)
  const event = newEvent(clock, {
    type: 'routine',
    refId: routine.id,
    date,
    title: E.fillTime(routine.title, routine.time),
    emoji: routine.emoji,
    attribute: routine.attribute,
    answer,
    late,
    note: optionalText(body.note, 'note', 500),
    source: source(body.source),
    headline: score.headline,
    xp: score.xp,
    shards: score.shards,
    explanation: streak.decayedDays
      ? [{ label: 'Missed days since last check-in', value: `${streak.decayedDays} · streak softly reduced` }, ...score.explanation]
      : score.explanation,
    streakBefore: routine.streak,
    lastStreakDateBefore: routine.lastStreakDate,
  })
  routine.streak = streak.streak
  routine.bestStreak = streak.bestStreak
  routine.lastStreakDate = streak.lastStreakDate
  revamp.events.push(event)
  return { event, message: score.headline }
})

// ─── Goals ─────────────────────────────────────────────────────────────────

function readLadder(value: unknown, existing?: CourageStep[]): CourageStep[] {
  if (!Array.isArray(value) || value.length === 0) fail(400, 'Add at least one step to the ladder')
  const steps = (value as unknown[]).slice(0, 12).map((raw, i) => {
    const step = (raw ?? {}) as Record<string, unknown>
    const id = typeof step.id === 'string' && existing?.some(s => s.id === step.id) ? step.id : randomUUID()
    const anxiety = Number(step.expectedAnxiety)
    return {
      id,
      title: text(step.title, `step ${i + 1}`, 100),
      expectedAnxiety: Number.isFinite(anxiety) ? Math.min(10, Math.max(1, Math.round(anxiety))) : 5,
    }
  })
  return steps
}

export const saveGoal = revampAction(({ revamp, body }) => {
  const input = (body.goal ?? {}) as Record<string, unknown>
  const kind = oneOf(input.kind, ['grow', 'quit', 'courage'] as const, 'kind')
  const existing = typeof input.id === 'string' ? revamp.goals.find(g => g.id === input.id) : undefined
  if (input.id && (!existing || existing.kind !== kind)) fail(404, 'Goal not found')
  if (!existing && revamp.goals.length >= 20) fail(400, 'You can have up to 20 goals')
  const base = {
    title: text(input.title, 'title', 100),
    emoji: emoji(input.emoji, kind === 'grow' ? '🌱' : kind === 'quit' ? '🚫' : '🦁'),
    // Discipline is fixed-per-day, so only quit goals can use it; growth and courage scale with effort
    attribute: attribute(input.attribute, kind === 'quit'),
  }
  const nowIso = new Date().toISOString()

  if (kind === 'grow') {
    const usual = positiveNumber(input.usual, 'usual', 100_000)
    const fields = {
      ...base,
      activity: text(input.activity, 'activity', 60),
      unit: text(input.unit, 'unit', 20),
      unitKind: oneOf<UnitKind>(input.unitKind, UNIT_KINDS, 'unitKind'),
      usual,
    }
    if (existing) {
      Object.assign(existing as GrowthGoal, fields)
      return { message: 'Goal updated' }
    }
    const goal: GrowthGoal = { ...fields, id: randomUUID(), kind: 'grow', effort: E.effortForUsual(usual), scale: 1, facts: [], createdAt: nowIso }
    revamp.goals.push(goal)
    return { message: 'Goal added' }
  }

  if (kind === 'quit') {
    const triggers = Array.isArray(input.triggers)
      ? input.triggers.filter((t): t is string => typeof t === 'string' && !!t.trim()).map(t => t.trim().slice(0, 40)).slice(0, 8)
      : []
    if (existing) {
      Object.assign(existing as QuitGoal, base, triggers.length ? { triggers } : {})
      return { message: 'Goal updated' }
    }
    const goal: QuitGoal = { ...base, id: randomUUID(), kind: 'quit', streak: 0, bestStreak: 0, triggers, createdAt: nowIso }
    revamp.goals.push(goal)
    return { message: 'Goal added' }
  }

  const ladder = readLadder(input.ladder, existing?.kind === 'courage' ? existing.ladder : undefined)
  if (existing) {
    Object.assign(existing as CourageGoal, base, { ladder })
    return { message: 'Goal updated' }
  }
  const goal: CourageGoal = { ...base, id: randomUUID(), kind: 'courage', ladder, createdAt: nowIso }
  revamp.goals.push(goal)
  return { message: 'Goal added' }
})

export const deleteGoal = revampAction(({ revamp, body }) => {
  const before = revamp.goals.length
  revamp.goals = revamp.goals.filter(g => g.id !== body.goalId)
  if (revamp.goals.length === before) fail(404, 'Goal not found')
  return { message: 'Goal removed' }
})

// ─── Growth logs ───────────────────────────────────────────────────────────

class NeedsConfirmation extends Error {
  details: E.Plausibility & { usual: number; unit: string }
  constructor(details: E.Plausibility & { usual: number; unit: string }) {
    super('needs confirmation')
    this.details = details
  }
}

function logGrowth(revamp: RevampData, clock: Clock, goal: GrowthGoal, body: Record<string, unknown>): ActionResult {
  const amount = positiveNumber(body.amount, 'amount')
  const amountConfirmed = body.amountConfirmed !== false
  const score = E.scoreGrowth(revamp, goal, {
    amount,
    amountConfirmed,
    date: clock.date,
    plausibilityConfirmed: body.plausibilityConfirmed === true,
  })
  if (!score.plausibility.plausible && body.plausibilityConfirmed !== true) {
    const profile = E.growthProfile(revamp, goal, clock.date)
    throw new NeedsConfirmation({ ...score.plausibility, usual: profile.usual, unit: goal.unit })
  }
  const detail = optionalText(body.detail, 'detail', 300)
  const event = newEvent(clock, {
    type: 'growth',
    refId: goal.id,
    date: clock.date,
    title: `${goal.activity} · ${E.formatAmount(amount, goal.unit, goal.unitKind)}`,
    emoji: goal.emoji,
    attribute: goal.attribute,
    amount,
    unit: goal.unit,
    amountConfirmed,
    ratio: score.ratio,
    note: optionalText(body.note, 'note', 500),
    understood: optionalText(body.understood, 'understood', 300),
    source: source(body.source),
    headline: score.headline,
    xp: score.xp,
    shards: score.shards,
    explanation: score.explanation,
  })
  if (detail && !goal.facts.includes(detail)) goal.facts = [detail, ...goal.facts].slice(0, 12)
  revamp.events.push(event)
  return { event, message: `${score.xp} XP · ${score.headline}` }
}

function confirmationAware(action: Action) {
  return async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>
      const clock = readClock(body)
      const authUser = await authenticate(body.sessionId)
      const payload = await withUserLock(authUser.id, async () => {
        const user = (await findUserById(authUser.id)) ?? fail(404, ErrorMessages.USER_NOT_FOUND)
        const revamp = loadRevamp(user as User, clock.date)
        try {
          const result = await action({ user: user as User, revamp, clock, body })
          await save(user as User, revamp, result)
          return { revamp, event: result.event, message: result.message }
        } catch (error) {
          // An unlikely amount is a normal answer, not an error: nothing is saved.
          if (error instanceof NeedsConfirmation) {
            return {
              needsConfirmation: true,
              message: error.details.message,
              usual: error.details.usual,
              unit: error.details.unit,
              suggestions: error.details.suggestions,
            }
          }
          throw error
        }
      })
      res.json(createSuccessResponse(payload.message ?? 'Saved', payload))
    } catch (error) {
      respondError(res, error)
    }
  }
}

export const logGrowthActivity = confirmationAware(({ revamp, clock, body }) =>
  logGrowth(revamp, clock, findGoal(revamp, body.goalId, 'grow'), body)
)

/** Creates a growth goal from a new activity and logs its first attempt */
export const logNewActivity = confirmationAware(({ revamp, clock, body }) => {
  if (revamp.goals.length >= 20) fail(400, 'You can have up to 20 goals')
  const amount = positiveNumber(body.amount, 'amount')
  const activity = text(body.activity, 'activity', 60)
  const goal: GrowthGoal = {
    id: randomUUID(),
    kind: 'grow',
    title: optionalText(body.title, 'title', 100) ?? activity,
    activity,
    emoji: emoji(body.emoji, '🌱'),
    attribute: attribute(body.attribute, false),
    unit: text(body.unit, 'unit', 20),
    unitKind: oneOf<UnitKind>(body.unitKind, UNIT_KINDS, 'unitKind'),
    usual: amount,
    effort: E.effortForUsual(amount),
    scale: 1,
    facts: [],
    createdAt: new Date().toISOString(),
  }
  revamp.goals.push(goal)
  return logGrowth(revamp, clock, goal, { ...body, plausibilityConfirmed: true })
})

// ─── Quit, courage, rest ───────────────────────────────────────────────────

export const logQuit = revampAction(({ revamp, clock, body }) => {
  const goal = findGoal(revamp, body.goalId, 'quit')
  const type = oneOf<QuitEventType>(body.type, QUIT_TYPES, 'type')
  if (!E.quitAvailability(revamp, goal, clock.date)[type]) {
    fail(409, type === 'clean_day' ? 'Today is already logged' : 'That is the limit for today')
  }
  const paused = E.modeOn(revamp, clock.date).rules.pauseStreaks
  const score = E.scoreQuit(goal, type, paused)
  const trigger = type === 'slip' ? optionalText(body.trigger, 'trigger', 40) : undefined
  const event = newEvent(clock, {
    type: 'quit',
    refId: goal.id,
    date: clock.date,
    title: type === 'slip' ? `${goal.title} · slip` : type === 'urge_resisted' ? `${goal.title} · urge resisted` : `${goal.title} · clean day`,
    emoji: goal.emoji,
    attribute: goal.attribute,
    quitType: type,
    trigger,
    note: optionalText(body.note, 'note', 500),
    source: source(body.source),
    headline: score.headline,
    xp: score.xp,
    shards: score.shards,
    explanation: score.explanation,
    streakBefore: goal.streak,
    lastCleanDateBefore: goal.lastCleanDate,
  })
  goal.streak = score.streak
  goal.bestStreak = Math.max(goal.bestStreak, score.streak)
  if (type === 'clean_day') goal.lastCleanDate = clock.date
  if (trigger) goal.triggers = [trigger, ...goal.triggers.filter(t => t !== trigger)].slice(0, 8)
  revamp.events.push(event)
  return { event, message: score.headline }
})

export const logCourage = revampAction(({ revamp, clock, body }) => {
  const goal = findGoal(revamp, body.goalId, 'courage')
  const step = goal.ladder.find(s => s.id === body.stepId) ?? fail(404, 'Step not found')
  const anxiety = Number(body.anxiety)
  if (!Number.isFinite(anxiety) || anxiety < 1 || anxiety > 10) fail(400, 'anxiety must be between 1 and 10')
  const score = E.scoreCourage(revamp, goal, step, anxiety)
  const event = newEvent(clock, {
    type: 'courage',
    refId: goal.id,
    stepId: step.id,
    date: clock.date,
    title: step.title,
    emoji: goal.emoji,
    attribute: goal.attribute,
    anxiety: Math.round(anxiety),
    note: optionalText(body.note, 'note', 500),
    understood: optionalText(body.understood, 'understood', 300),
    source: source(body.source),
    headline: score.headline,
    xp: score.xp,
    shards: score.shards,
    explanation: score.explanation,
  })
  revamp.events.push(event)
  return { event, message: score.headline }
})

export const logRest = revampAction(({ revamp, clock }) => {
  if (!E.restAvailable(revamp, clock.date)) fail(409, 'Rest days count when you are in a mode or after several intense days')
  const score = E.scoreRest()
  const event = newEvent(clock, {
    type: 'rest',
    refId: 'rest',
    date: clock.date,
    title: 'Rest day',
    emoji: '🛌',
    attribute: 'Strength',
    headline: score.headline,
    xp: score.xp,
    shards: score.shards,
    explanation: score.explanation,
  })
  revamp.events.push(event)
  return { event, message: score.headline }
})

// ─── Modes ─────────────────────────────────────────────────────────────────

function readCustomRules(value: unknown): ModeRules {
  const raw = (value ?? {}) as Record<string, unknown>
  const gentle = Number(raw.gentleMultiplier)
  return {
    pauseStreaks: raw.pauseStreaks !== false,
    routinesOptional: raw.routinesOptional !== false,
    stretchTargets: raw.stretchTargets === true,
    gentleMultiplier: Number.isFinite(gentle) ? Math.min(1.5, Math.max(1, gentle)) : E.CUSTOM_MODE_RULES.gentleMultiplier,
  }
}

export const setMode = revampAction(({ revamp, clock, body }) => {
  const kind = oneOf(body.kind, MODE_KINDS, 'kind')
  const current = revamp.mode
  if (current.kind !== 'normal') {
    if (current.from < clock.date) {
      revamp.modeHistory = [{ ...current, until: E.addDays(clock.date, -1) }, ...revamp.modeHistory].slice(0, 50)
    }
  }
  if (kind === 'normal') {
    revamp.mode = E.normalMode(clock.date)
    return { message: 'Back to normal' }
  }
  const preset = E.MODE_PRESETS.find(p => p.kind === kind)
  const requestedDays = Number(body.days)
  const days = Number.isInteger(requestedDays) && requestedDays >= 1 && requestedDays <= 30 ? requestedDays : preset?.days ?? 5
  const mode: LifeMode = preset
    ? { kind: preset.kind, label: preset.label, emoji: preset.emoji, from: clock.date, until: E.addDays(clock.date, days - 1), rules: { ...preset.rules } }
    : {
        kind: 'custom',
        label: text(body.label, 'label', 40),
        emoji: emoji(body.emoji, '✏️'),
        from: clock.date,
        until: E.addDays(clock.date, days - 1),
        rules: readCustomRules(body.rules),
      }
  revamp.mode = mode
  return { message: `${mode.emoji} ${mode.label} mode on for ${days} day${days === 1 ? '' : 's'}` }
})

// ─── Feedback on scores, undo ──────────────────────────────────────────────

export const scoreVerdict = revampAction(({ revamp, body }) => {
  const event = revamp.events.find(e => e.id === body.eventId) ?? fail(404, 'Reward not found')
  const verdict = oneOf<ScoreVerdict>(body.verdict, VERDICTS, 'verdict')
  const note = optionalText(body.note, 'note', 500)
  if (event.type === 'growth' && !event.verdict) {
    const goal = revamp.goals.find((g): g is GrowthGoal => g.kind === 'grow' && g.id === event.refId)
    if (goal) {
      event.scaleBefore = goal.scale
      goal.scale = E.applyVerdict(goal.scale, verdict)
    }
  }
  event.verdict = verdict
  if (note) event.verdictNote = note
  return {
    message: verdict === 'right'
      ? 'Thanks! Noted.'
      : `Thanks! Future ${event.type === 'growth' ? 'scores for this activity' : 'scores'} will adjust a little.`,
  }
})

export const undoEvent = revampAction(({ user, revamp, body }) => {
  const event = revamp.events.find(e => e.id === body.eventId) ?? fail(404, 'Reward not found')
  const unclaimed = user.unclaimedRewards?.activities.some(a => a.revampEventId === event.id)
  if (event.xp > 0 && !unclaimed) fail(409, 'This reward was already claimed, so it can no longer be undone')
  if (event.type === 'routine') {
    const routine = revamp.routines.find(r => r.id === event.refId)
    if (routine && event.streakBefore !== undefined) {
      routine.streak = event.streakBefore
      routine.lastStreakDate = event.lastStreakDateBefore
    }
  }
  if (event.type === 'quit') {
    const goal = revamp.goals.find((g): g is QuitGoal => g.kind === 'quit' && g.id === event.refId)
    if (goal && event.streakBefore !== undefined) {
      goal.streak = event.streakBefore
      goal.lastCleanDate = event.lastCleanDateBefore
    }
  }
  if (event.type === 'growth' && event.scaleBefore !== undefined) {
    const goal = revamp.goals.find((g): g is GrowthGoal => g.kind === 'grow' && g.id === event.refId)
    if (goal) goal.scale = event.scaleBefore
  }
  revamp.events = revamp.events.filter(e => e.id !== event.id)
  return { removeEventId: event.id, message: 'Undone' }
})

// ─── AI: coach and goal setup ──────────────────────────────────────────────

// Per-user hourly AI budget; past it, the offline heuristics answer instead (in-memory, single instance)
const AI_LIMITS = { coach: 60, suggest: 30 } as const
const AI_WINDOW_MS = 60 * 60 * 1000
const aiCalls = new Map<string, number[]>()

function takeAiBudget(userId: string, kind: keyof typeof AI_LIMITS): boolean {
  const key = `${kind}:${userId}`
  const now = Date.now()
  const recent = (aiCalls.get(key) ?? []).filter(t => now - t < AI_WINDOW_MS)
  const allowed = recent.length < AI_LIMITS[kind]
  if (allowed) recent.push(now)
  else logger.warn(`AI ${kind} limit reached for user ${userId}; using heuristics`)
  aiCalls.set(key, recent)
  return allowed
}

export async function coachMessage(req: Request, res: Response) {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>
    const clock = readClock(body)
    const user = await authenticate(body.sessionId)
    const message = text(body.text, 'text', 1500)
    const revamp = loadRevamp(user, clock.date)
    const result = await parseCoachMessage(revamp, message, clock.date, takeAiBudget(user.id, 'coach'))
    res.json(createSuccessResponse('Understood', result))
  } catch (error) {
    respondError(res, error)
  }
}

export async function suggestGoal(req: Request, res: Response) {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>
    const user = await authenticate(body.sessionId)
    const fromProfile = body.fromProfile === true
    const goalText = fromProfile ? user.goalsData?.longTermGoals?.trim() ?? '' : text(body.text, 'text', 600)
    if (!goalText) fail(400, 'No goals to read yet')
    const revamp = user.revamp
    const existing = [
      ...(revamp?.goals.map(g => g.title) ?? []),
      ...(revamp?.routines.map(r => E.fillTime(r.title, r.time)) ?? []),
    ]
    const result = await suggestGoals(goalText, existing, fromProfile, takeAiBudget(user.id, 'suggest'))
    res.json(createSuccessResponse('Suggestions ready', result))
  } catch (error) {
    respondError(res, error)
  }
}
