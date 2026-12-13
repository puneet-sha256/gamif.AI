import type { Request, Response } from 'express'
import fs from 'fs-extra'
import path from 'path'
import { DATA_DIR, findSessionById, findUserById } from '../utils/dataOperations'
import { createSuccessResponse, createErrorResponse, ErrorMessages } from '../utils/responseHelpers'
import { logger } from '../../utils/logger'

// Design feedback captured from prototypes (docs/mockups) and the in-app revamp Feedback button.
// Stored as a JSON
// file regardless of STORAGE_MODE because it is review data, not user data.
// Status and reply are set by maintainers when an item is addressed.

const FEEDBACK_FILE = path.join(DATA_DIR, 'design-feedback.json')
const FEEDBACK_TYPES = ['bug', 'confusing', 'idea', 'like', 'reward', 'other'] as const
const MAX_MESSAGE_LENGTH = 4000
const MAX_CONTEXT_FIELD_LENGTH = 300
const MAX_ENTRIES = 2000
const CONTEXT_FIELDS = ['page', 'step', 'stepTitle', 'persona', 'target', 'url', 'source', 'screen', 'viewport', 'theme'] as const

type FeedbackType = typeof FEEDBACK_TYPES[number]
type FeedbackStatus = 'new' | 'discussing' | 'fixed' | 'later' | 'wontfix'
type FeedbackContext = Partial<Record<typeof CONTEXT_FIELDS[number], string>>

interface FeedbackEntry {
  id: number
  createdAt: string
  type: FeedbackType
  message: string
  context: FeedbackContext
  /** Present when sent from the app by a signed-in user */
  user?: { id: string; username: string }
  status: FeedbackStatus
  reply?: string
  updatedAt?: string
}

// Serialise read-modify-write cycles so concurrent submissions don't overwrite each other.
let writeQueue: Promise<unknown> = Promise.resolve()

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.catch(() => undefined).then(task)
  writeQueue = run
  return run
}

async function readEntries(): Promise<FeedbackEntry[]> {
  if (!(await fs.pathExists(FEEDBACK_FILE))) return []
  const data = await fs.readJson(FEEDBACK_FILE)
  return Array.isArray(data) ? data : []
}

function sanitizeContext(raw: unknown): FeedbackContext {
  const context: FeedbackContext = {}
  if (!raw || typeof raw !== 'object') return context
  const source = raw as Record<string, unknown>
  for (const field of CONTEXT_FIELDS) {
    const value = source[field]
    if (typeof value === 'string' && value.trim()) {
      context[field] = value.trim().slice(0, MAX_CONTEXT_FIELD_LENGTH)
    }
  }
  return context
}

async function userForSession(sessionId: unknown): Promise<{ id: string; username: string } | undefined> {
  if (typeof sessionId !== 'string' || !sessionId.trim()) return undefined
  const session = await findSessionById(sessionId.trim())
  const user = session ? await findUserById(session.userId) : null
  return user ? { id: user.id, username: user.username } : undefined
}

// Anonymous feedback only comes from the local mockup pages (docs/), which production doesn't serve
const allowAnonymous = () => process.env.NODE_ENV !== 'production'

export async function submitDesignFeedback(req: Request, res: Response) {
  const { type, message, context, sessionId } = (req.body ?? {}) as { type?: unknown; message?: unknown; context?: unknown; sessionId?: unknown }

  if (typeof type !== 'string' || !(FEEDBACK_TYPES as readonly string[]).includes(type)) {
    return res.status(400).json(createErrorResponse(`type must be one of: ${FEEDBACK_TYPES.join(', ')}`))
  }
  const text = typeof message === 'string' ? message.trim() : ''
  if (!text || text.length > MAX_MESSAGE_LENGTH) {
    return res.status(400).json(createErrorResponse(`message is required (max ${MAX_MESSAGE_LENGTH} characters)`))
  }

  try {
    const user = await userForSession(sessionId)
    if (!user && !allowAnonymous()) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }
    const entry = await enqueueWrite(async () => {
      const entries = await readEntries()
      if (entries.length >= MAX_ENTRIES) {
        throw Object.assign(new Error('Feedback limit reached'), { status: 507 })
      }
      const newEntry: FeedbackEntry = {
        id: entries.reduce((max, e) => Math.max(max, e.id), 0) + 1,
        createdAt: new Date().toISOString(),
        type: type as FeedbackType,
        message: text,
        context: sanitizeContext(context),
        ...(user ? { user } : {}),
        status: 'new',
      }
      await fs.ensureDir(DATA_DIR)
      await fs.writeJson(FEEDBACK_FILE, [...entries, newEntry], { spaces: 2 })
      return newEntry
    })

    logger.custom('💬', `Feedback #${entry.id} (${entry.type}) received`)
    res.status(201).json(createSuccessResponse('Feedback saved', { entry }))
  } catch (error) {
    const status = (error as { status?: number }).status
    if (status === 507) {
      return res.status(507).json(createErrorResponse('Feedback limit reached. Please ask a maintainer to archive older items.'))
    }
    logger.error('Submit feedback error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}

/** With ?sessionId= returns that user's entries; without it (local mockups only), prototype entries (no user) */
export async function listDesignFeedback(req: Request, res: Response) {
  try {
    const user = await userForSession(req.query.sessionId)
    if (!user && !allowAnonymous()) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }
    await writeQueue.catch(() => undefined)
    const entries = (await readEntries()).filter(e => (user ? e.user?.id === user.id : !e.user))
    entries.sort((a, b) => b.id - a.id)
    res.json(createSuccessResponse('Feedback retrieved', { entries }))
  } catch (error) {
    logger.error('List feedback error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}
