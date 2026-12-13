import type { Request, Response } from 'express'
import crypto from 'crypto'
import fs from 'fs-extra'
import path from 'path'
import type { ReminderSettings, ReminderSlot, RemindersState, User } from '../../shared/types'
import * as E from '../../shared/revamp/engine'
import { DATA_DIR, findSessionById, findUserById, updateSessionLastAccess } from '../utils/dataOperations'
import { createErrorResponse, createSuccessResponse, ErrorMessages } from '../utils/responseHelpers'
import { getVapidPublicKey, sendEmptyPush } from '../services/webPush'
import { logger } from '../../utils/logger'

// Start-of-day and end-of-day reminders for Today, delivered as Web Push notifications.
// Settings and device subscriptions are stored in data/reminders.json (independent of
// STORAGE_MODE) because the scheduler needs to scan them without loading every user.

const STORE_FILE = path.join(DATA_DIR, 'reminders.json')
const SEND_WINDOW_MINUTES = 60
const MAX_DEVICES = 5

type Kind = 'morning' | 'evening' | 'test'

interface StoredDevice {
  endpoint: string
  keys?: { p256dh?: string; auth?: string }
  createdAt: string
  label: string
  lastSentAt?: string
  lastKind?: Kind
}

interface StoredUser {
  settings: ReminderSettings
  devices: StoredDevice[]
  lastSent: Partial<Record<'morning' | 'evening', string>>
}

type Store = Record<string, StoredUser>

const DEFAULT_SETTINGS = (timezone = 'UTC'): ReminderSettings => ({
  morning: { enabled: true, time: '07:30' },
  evening: { enabled: true, time: '21:30' },
  timezone,
})

let queue: Promise<unknown> = Promise.resolve()

function withStore<T>(task: (store: Store) => T | Promise<T>, write: boolean): Promise<T> {
  const run = queue.catch(() => undefined).then(async () => {
    const store: Store = (await fs.pathExists(STORE_FILE)) ? await fs.readJson(STORE_FILE) : {}
    const result = await task(store)
    if (write) {
      await fs.ensureDir(DATA_DIR)
      await fs.writeJson(STORE_FILE, store, { spaces: 2 })
    }
    return result
  })
  queue = run
  return run
}

const deviceId = (endpoint: string): string => crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 12)

function validTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 64) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

function localNow(timeZone: string, now = new Date()): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(now).map(p => [p.type, p.value])
  )
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

function deviceLabel(userAgent: unknown): string {
  const ua = typeof userAgent === 'string' ? userAgent : ''
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : ''
  return os ? `${browser} on ${os}` : browser
}

function toState(publicKey: string, entry?: StoredUser): RemindersState {
  return {
    publicKey,
    settings: entry?.settings ?? DEFAULT_SETTINGS(),
    devices: (entry?.devices ?? []).map(d => ({ id: deviceId(d.endpoint), createdAt: d.createdAt, label: d.label, lastSentAt: d.lastSentAt })),
  }
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function authenticate(sessionId: unknown): Promise<User> {
  if (typeof sessionId !== 'string' || !sessionId.trim()) throw new HttpError(400, 'A valid sessionId is required')
  const session = await findSessionById(sessionId.trim())
  if (!session) throw new HttpError(401, ErrorMessages.INVALID_SESSION)
  await updateSessionLastAccess(sessionId.trim())
  const user = await findUserById(session.userId)
  if (!user) throw new HttpError(404, ErrorMessages.USER_NOT_FOUND)
  return user
}

function handle(fn: (req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response) => {
    try {
      await fn(req, res)
    } catch (error) {
      if (error instanceof HttpError) {
        res.status(error.status).json(createErrorResponse(error.message))
        return
      }
      logger.error('Reminders route error:', error)
      res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
    }
  }
}

function readSlot(value: unknown, fallback: ReminderSlot): ReminderSlot {
  const raw = (value ?? {}) as Record<string, unknown>
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : fallback.enabled,
    time: E.isValidTime(raw.time) ? raw.time : fallback.time,
  }
}

// ─── Messages ──────────────────────────────────────────────────────────────

interface ReminderMessage {
  title: string
  body: string
  url: string
  tag: string
}

async function buildMessage(userId: string, kind: Kind, settings: ReminderSettings): Promise<ReminderMessage> {
  const user = await findUserById(userId)
  const name = user?.profileData?.name?.split(' ')[0] || user?.username || 'there'
  const revamp = user?.revamp
  const { date, time } = localNow(settings.timezone)

  if (kind === 'test') {
    const parts = [
      settings.morning.enabled ? `a morning kickoff at ${E.fmtTime(settings.morning.time)}` : '',
      settings.evening.enabled ? `an evening wrap-up at ${E.fmtTime(settings.evening.time)}` : '',
    ].filter(Boolean)
    return {
      title: '🔔 Notifications are on',
      body: parts.length ? `You'll get ${parts.join(' and ')}.` : 'Turn on a morning or evening reminder to get nudges.',
      url: '/',
      tag: 'gamifai-test',
    }
  }

  const scheduled = (revamp?.routines ?? []).filter(r => r.days.includes(E.dayOfWeek(date)))
  if (kind === 'morning') {
    const lastNight = revamp ? E.morningPrompts(revamp, date, time).length : 0
    const growth = (revamp?.goals ?? []).filter(g => g.kind === 'grow').length
    const bits = [
      scheduled.length ? `${scheduled.length} routine${scheduled.length === 1 ? '' : 's'} today` : '',
      growth ? `${growth} goal${growth === 1 ? '' : 's'} to grow` : '',
      lastNight ? "last night's check-in is waiting" : '',
    ].filter(Boolean)
    return {
      title: `☀️ Good morning, ${name}`,
      body: bits.length
        ? `${bits.join(' · ')}. Pick one thing to stretch on today.`
        : 'Open Today and set up a routine or goal to start your day well.',
      url: '/',
      tag: 'gamifai-morning',
    }
  }

  const done = revamp ? scheduled.filter(r => E.routineStatus(revamp, r, date, time).state === 'done').length : 0
  const tickable = revamp ? scheduled.filter(r => r.checkType !== 'next_morning').length : 0
  const summary = revamp ? E.daySummary(revamp, date) : { xp: 0, count: 0 }
  const bits = [
    tickable ? `${done}/${tickable} routines done` : '',
    summary.xp ? `+${summary.xp} XP so far` : '',
  ].filter(Boolean)
  return {
    title: '🌙 Time to wrap up your day',
    body: `${bits.length ? `${bits.join(' · ')}. ` : ''}Tell the coach what else you did today before you sleep.`,
    url: '/',
    tag: 'gamifai-evening',
  }
}

async function sendToUser(userId: string, kind: Kind): Promise<Array<{ id: string; ok: boolean; status: number; error?: string }>> {
  // Record the kind first: the service worker asks for the message as soon as the push lands
  const devices = await withStore(store => {
    const entry = store[userId]
    if (!entry) return []
    entry.devices = entry.devices.map(d => ({ ...d, lastKind: kind }))
    return entry.devices
  }, true)
  const results: Array<{ id: string; ok: boolean; status: number; error?: string; gone: boolean; endpoint: string }> = []
  for (const device of devices) {
    const result = await sendEmptyPush(device.endpoint)
    results.push({ id: deviceId(device.endpoint), ok: result.ok, status: result.status, error: result.error, gone: result.gone, endpoint: device.endpoint })
  }
  const nowIso = new Date().toISOString()
  await withStore(store => {
    const entry = store[userId]
    if (!entry) return
    entry.devices = entry.devices
      .filter(d => !results.find(r => r.endpoint === d.endpoint && r.gone))
      .map(d => (results.find(r => r.endpoint === d.endpoint && r.ok) ? { ...d, lastSentAt: nowIso } : d))
  }, true)
  return results.map(({ id, ok, status, error }) => ({ id, ok, status, error }))
}

// ─── Routes ────────────────────────────────────────────────────────────────

export const getReminders = handle(async (req, res) => {
  const user = await authenticate(req.params.sessionId)
  const [publicKey, entry] = await Promise.all([getVapidPublicKey(), withStore(store => store[user.id], false)])
  res.json(createSuccessResponse('Reminders loaded', toState(publicKey, entry)))
})

export const saveReminderSettings = handle(async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>
  const user = await authenticate(body.sessionId)
  const entry = await withStore(store => {
    const current = store[user.id] ?? { settings: DEFAULT_SETTINGS(), devices: [], lastSent: {} }
    current.settings = {
      morning: readSlot(body.morning, current.settings.morning),
      evening: readSlot(body.evening, current.settings.evening),
      timezone: validTimeZone(body.timezone) ? body.timezone : current.settings.timezone,
    }
    if (minutesOf(current.settings.evening.time) <= minutesOf(current.settings.morning.time)) {
      throw new HttpError(400, 'The evening reminder must be later than the morning one')
    }
    store[user.id] = current
    return current
  }, true)
  res.json(createSuccessResponse('Reminders saved', toState(await getVapidPublicKey(), entry)))
})

export const subscribeReminders = handle(async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>
  const user = await authenticate(body.sessionId)
  const subscription = (body.subscription ?? {}) as { endpoint?: unknown; keys?: { p256dh?: string; auth?: string } }
  const endpoint = subscription.endpoint
  if (typeof endpoint !== 'string' || !/^https:\/\//.test(endpoint) || endpoint.length > 1000) {
    throw new HttpError(400, 'A push subscription with an https endpoint is required')
  }
  const entry = await withStore(store => {
    const current = store[user.id] ?? {
      settings: DEFAULT_SETTINGS(validTimeZone(body.timezone) ? body.timezone : 'UTC'),
      devices: [],
      lastSent: {},
    }
    if (validTimeZone(body.timezone)) current.settings.timezone = body.timezone
    const others = current.devices.filter(d => d.endpoint !== endpoint)
    current.devices = [
      ...others,
      { endpoint, keys: subscription.keys, createdAt: new Date().toISOString(), label: deviceLabel(body.userAgent) },
    ].slice(-MAX_DEVICES)
    store[user.id] = current
    return current
  }, true)
  logger.custom('🔔', `Reminder device registered for ${user.username} (${deviceLabel(body.userAgent)})`)
  res.json(createSuccessResponse('Notifications turned on for this device', toState(await getVapidPublicKey(), entry)))
})

export const unsubscribeReminders = handle(async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>
  const user = await authenticate(body.sessionId)
  const entry = await withStore(store => {
    const current = store[user.id]
    if (current) current.devices = current.devices.filter(d => d.endpoint !== body.endpoint && deviceId(d.endpoint) !== body.deviceId)
    return current
  }, true)
  res.json(createSuccessResponse('Notifications turned off for this device', toState(await getVapidPublicKey(), entry)))
})

export const sendTestReminder = handle(async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>
  const user = await authenticate(body.sessionId)
  const results = await sendToUser(user.id, 'test')
  if (results.length === 0) throw new HttpError(400, 'Turn on notifications for this device first')
  const sent = results.filter(r => r.ok).length
  res.json(createSuccessResponse(
    sent ? `Test sent to ${sent} device${sent === 1 ? '' : 's'}` : 'The push service did not accept the test',
    { results }
  ))
})

/** Called by the service worker when a (payload-free) push arrives */
export const getReminderMessage = handle(async (req, res) => {
  const endpoint = req.query.endpoint
  const found = await withStore(store => {
    for (const [userId, entry] of Object.entries(store)) {
      const device = entry.devices.find(d => d.endpoint === endpoint)
      if (device) return { userId, entry, kind: device.lastKind ?? 'morning' }
    }
    return null
  }, false)
  if (!found) throw new HttpError(404, 'Unknown device')
  res.json(createSuccessResponse('Message', await buildMessage(found.userId, found.kind, found.entry.settings)))
})

// ─── Scheduler ─────────────────────────────────────────────────────────────

async function tick(): Promise<void> {
  const due = await withStore(store => {
    const list: Array<{ userId: string; kind: 'morning' | 'evening'; date: string }> = []
    for (const [userId, entry] of Object.entries(store)) {
      if (entry.devices.length === 0 || !validTimeZone(entry.settings.timezone)) continue
      const { date, time } = localNow(entry.settings.timezone)
      for (const kind of ['morning', 'evening'] as const) {
        const slot = entry.settings[kind]
        const late = minutesOf(time) - minutesOf(slot.time)
        if (slot.enabled && late >= 0 && late < SEND_WINDOW_MINUTES && entry.lastSent?.[kind] !== date) {
          list.push({ userId, kind, date })
        }
      }
    }
    return list
  }, false)

  for (const item of due) {
    await withStore(store => {
      const entry = store[item.userId]
      if (entry) entry.lastSent = { ...entry.lastSent, [item.kind]: item.date }
    }, true)
    const results = await sendToUser(item.userId, item.kind)
    logger.custom('🔔', `${item.kind} reminder for ${item.userId}: ${results.filter(r => r.ok).length}/${results.length} delivered`)
  }
}

let started = false

export function startReminderScheduler(): void {
  if (started) return
  started = true
  setInterval(() => {
    tick().catch(error => logger.error('Reminder scheduler error:', error))
  }, 30_000)
  logger.custom('🔔', 'Reminder scheduler running (checks every 30 s)')
}
