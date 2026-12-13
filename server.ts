import 'dotenv/config'
import express, { type NextFunction, type Request, type Response } from 'express'
import cors from 'cors'
import path from 'path'
import { initializeData, DATA_DIR } from './src/server/utils/dataOperations'
import {
  registerUser, loginUser, logoutUser, sendOtp, verifyOtpAndRegister,
  sendPasswordResetOtp, verifyPasswordResetOtp, resetPassword
} from './src/server/routes/authRoutes'
import {
  getCurrentUser, updateUserData, updateExperience, updateShards,
  getUserTasks, updateGeneratedTask, deleteGeneratedTask,
  addUserTask, addUserShopItem, deleteUserShopItem,
  getUserShopItemsList, buyUserShopItem, useUserInventoryItem,
  submitCatalogFeedback, refreshLinkedShopItem
} from './src/server/routes/userRoutes'
import { healthCheck } from './src/server/routes/healthRoutes'
import { submitFeedback } from './src/server/routes/feedbackRoutes'
import { submitDesignFeedback, listDesignFeedback } from './src/server/routes/designFeedbackRoutes'
import {
  getReminders, saveReminderSettings, subscribeReminders, unsubscribeReminders,
  sendTestReminder, getReminderMessage, startReminderScheduler
} from './src/server/routes/reminderRoutes'
import {
  getRevampState, saveRoutine, deleteRoutine, checkInRoutine, saveGoal, deleteGoal,
  logGrowthActivity, logNewActivity, logQuit, logCourage, logRest, setMode,
  scoreVerdict, undoEvent, coachMessage, suggestGoal
} from './src/server/routes/revampRoutes'
import { previewProduct } from './src/server/routes/productRoutes'
import {
  acceptPartyInvite,
  acceptFollowRequest,
  cancelFollowRequest,
  createParty,
  followUser,
  getCommunityState,
  declineFollowRequest,
  searchCommunityUsers,
  inviteToParty,
  leaveParty,
  unfollowUser
} from './src/server/routes/communityRoutes'
import {
  generateTasks,
  analyzeDailyActivity,
  generateIntakeQuestions,
  submitIntake,
  confirmIntake
} from './src/server/routes/aiRoutes'
import { logger } from './src/utils/logger'

const app = express()
const PORT = process.env.PORT || 3001
let communityRequestQueue: Promise<unknown> = Promise.resolve()
let feedbackRequestQueue: Promise<unknown> = Promise.resolve()

function serializeCommunityRequest<TRequest extends Request>(
  handler: (req: TRequest, res: Response) => Promise<unknown>
) {
  return (req: TRequest, res: Response, next: NextFunction) => {
    const operation = communityRequestQueue.then(() => handler(req, res))
    communityRequestQueue = operation.catch(() => undefined)
    void operation.catch(next)
  }
}

function serializeFeedbackRequest<TRequest extends Request>(
  handler: (req: TRequest, res: Response) => Promise<unknown>
) {
  return (req: TRequest, res: Response, next: NextFunction) => {
    const operation = feedbackRequestQueue.then(() => handler(req, res))
    feedbackRequestQueue = operation.catch(() => undefined)
    void operation.catch(next)
  }
}

// Get allowed origins from environment variable or use defaults
const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',')
  : [
      'http://localhost:5173',
      'http://localhost:5174',
      'http://localhost:5175',
      'http://localhost:5176',
      'https://stunning-enigma-q4grwvjxxpjh9g7r-5173.app.github.dev'
    ]

// -----------------------------
//  Middleware
// -----------------------------
app.use(cors({
  origin: allowedOrigins,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}))
app.options(/.*/, cors())
app.use(express.json())

// Request logging middleware
app.use((req, res, next) => {
  const timestamp = new Date().toISOString()
  logger.custom('🌐', `Server: ${timestamp} - ${req.method} ${req.path}`)

  if (req.body && Object.keys(req.body).length > 0) {
    const safeBody = req.path === '/api/feedback'
      ? {
          type: req.body.type,
          category: req.body.category,
          content: '[REDACTED]',
          diagnostics: '[REDACTED]'
        }
      : req.path === '/api/product/preview' || req.path === '/api/user/shop/add'
        ? {
            ...req.body,
            ...(req.body.url ? { url: '[REDACTED]' } : {}),
            ...(req.body.sourceUrl ? { sourceUrl: '[REDACTED]' } : {}),
            ...(req.body.referenceUrl ? { referenceUrl: '[REDACTED]' } : {}),
          }
        : { ...req.body }
    if (safeBody.password) safeBody.password = '[HIDDEN]'
    logger.custom('📥', 'Server: Request body:', safeBody)
  }

  const originalSend = res.send
  res.send = function (data) {
    logger.custom('📤', `Server: ${req.method} ${req.path} - Status: ${res.statusCode}`)
    return originalSend.call(this, data)
  }

  next()
})

// -----------------------------
//  API routes
// -----------------------------

// Health check route
app.get('/api/health', healthCheck)

// Authentication routes
app.post('/api/register', registerUser)
app.post('/api/login', loginUser)
app.post('/api/logout', logoutUser)

// OTP verification routes
app.post('/api/auth/send-otp', sendOtp)
app.post('/api/auth/verify-otp', verifyOtpAndRegister)

// Forgot password routes
app.post('/api/auth/forgot-password/send-otp', sendPasswordResetOtp)
app.post('/api/auth/forgot-password/verify-otp', verifyPasswordResetOtp)
app.post('/api/auth/forgot-password/reset', resetPassword)

// User management routes
app.get('/api/user/session/:sessionId', getCurrentUser)
app.get('/api/user/tasks/:sessionId', getUserTasks)
app.put('/api/user/:userId', updateUserData)

// Task management routes
app.post('/api/user/tasks/add', addUserTask)
app.put('/api/user/tasks/update', updateGeneratedTask)
app.delete('/api/user/tasks/delete', deleteGeneratedTask)

// Shop item management routes
app.post('/api/user/shop/add', addUserShopItem)
app.delete('/api/user/shop/delete', deleteUserShopItem)
app.get('/api/user/shop/:sessionId', getUserShopItemsList)
app.post('/api/user/shop/buy', buyUserShopItem)
app.post('/api/user/shop/refresh-price', refreshLinkedShopItem)

// Inventory routes
app.post('/api/user/inventory/use', useUserInventoryItem)

// Game mechanics routes
app.patch('/api/user/experience', updateExperience)
app.patch('/api/user/shards', updateShards)

// Azure AI routes
app.post('/api/ai/generate-tasks', generateTasks)
app.post('/api/ai/analyze-activity', analyzeDailyActivity)

// Rewards calibration intake routes (Milestone 1B)
app.post('/api/ai/intake/generate-questions', generateIntakeQuestions)
app.post('/api/ai/intake/submit', submitIntake)
app.post('/api/ai/intake/confirm', confirmIntake)

// Catalog feedback (Milestone 1D)
app.post('/api/user/catalog/feedback', submitCatalogFeedback)
app.post('/api/feedback', serializeFeedbackRequest(submitFeedback))
app.post('/api/product/preview', previewProduct)

// Community routes
app.get('/api/community/:sessionId', serializeCommunityRequest(getCommunityState))
app.get('/api/community/search/:sessionId', searchCommunityUsers)
app.post('/api/community/follow', serializeCommunityRequest(followUser))
app.post('/api/community/follow-request/accept', serializeCommunityRequest(acceptFollowRequest))
app.post('/api/community/follow-request/decline', serializeCommunityRequest(declineFollowRequest))
app.post('/api/community/follow-request/cancel', serializeCommunityRequest(cancelFollowRequest))
app.delete('/api/community/follow', serializeCommunityRequest(unfollowUser))
app.post('/api/community/party/create', serializeCommunityRequest(createParty))
app.post('/api/community/party/invite', serializeCommunityRequest(inviteToParty))
app.post('/api/community/party/accept', serializeCommunityRequest(acceptPartyInvite))
app.post('/api/community/party/leave', serializeCommunityRequest(leaveParty))

// Design feedback from prototypes and the revamp test build (stored locally)
app.post('/api/design-feedback', submitDesignFeedback)
app.get('/api/design-feedback', listDesignFeedback)

// Today (reward engine revamp)
app.get('/api/revamp/:sessionId', getRevampState)
app.post('/api/revamp/routine', saveRoutine)
app.delete('/api/revamp/routine', deleteRoutine)
app.post('/api/revamp/checkin', checkInRoutine)
app.post('/api/revamp/goal', saveGoal)
app.delete('/api/revamp/goal', deleteGoal)
app.post('/api/revamp/log', logGrowthActivity)
app.post('/api/revamp/new-activity', logNewActivity)
app.post('/api/revamp/quit', logQuit)
app.post('/api/revamp/courage', logCourage)
app.post('/api/revamp/rest', logRest)
app.post('/api/revamp/mode', setMode)
app.post('/api/revamp/verdict', scoreVerdict)
app.post('/api/revamp/undo', undoEvent)
app.post('/api/revamp/coach', coachMessage)
app.post('/api/revamp/suggest-goal', suggestGoal)

// Start- and end-of-day reminders (Web Push)
app.get('/api/reminders/message', getReminderMessage)
app.get('/api/reminders/:sessionId', getReminders)
app.post('/api/reminders/settings', saveReminderSettings)
app.post('/api/reminders/subscribe', subscribeReminders)
app.post('/api/reminders/unsubscribe', unsubscribeReminders)
app.post('/api/reminders/test', sendTestReminder)

// -----------------------------
//  Serve built frontend (Vite dist)
// -----------------------------
const distPath = path.resolve(__dirname, '../dist')
app.use(express.static(distPath))

// Serve index.html for everything that does NOT start with /api
app.get(/^\/(?!api($|\/)).*/, (_req, res) => {
  res.sendFile(path.join(distPath, 'index.html'));
});


// -----------------------------
//  Initialize and start server
// -----------------------------
async function startServer() {
  await initializeData()
  startReminderScheduler()

  app.listen(PORT, () => {
    logger.custom('🚀', `Solo Leveling API Server running on http://localhost:${PORT}`)
    logger.custom('📁', `Data directory: ${DATA_DIR}`)
    logger.custom('💾', `Storage mode: ${process.env.STORAGE_MODE || 'file'}`)
  })
}

startServer().catch((error) => {
  logger.error('Failed to start server:', error)
})
