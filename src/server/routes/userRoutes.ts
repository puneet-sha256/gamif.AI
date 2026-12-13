import type { Request, Response } from 'express'
import {
  validateExperienceUpdateRequest,
  validateShardsUpdateRequest
} from '../utils/validation'
import {
  findSessionById,
  findUserById,
  updateUser,
  updateSessionLastAccess,
  getUserGeneratedTasks,
  updateTaskInGeneratedTasks,
  deleteTaskFromGeneratedTasks,
  addTaskToGeneratedTasks,
  addShopItem,
  deleteShopItem,
  getUserShopItems,
  buyShopItem,
  useInventoryItem,
  updateShopItem
} from '../utils/dataOperations'
import {
  createSuccessResponse,
  createErrorResponse,
  sanitizeUser,
  ErrorMessages,
  SuccessMessages
} from '../utils/responseHelpers'
import type { User, UserStats, CatalogVote } from '../../shared/types'
import { logger } from '../../utils/logger'
import { pendingSubset, summarizeUnclaimed } from '../utils/unclaimedRewards'
import { calculateActualLevel } from '../../utils/levelCalculation'
import {
  calculateStreaksFromHistory,
  getStreakMultipliers,
  updateStreakCache
} from '../../utils/streakCalculation'
import { applyFeedbackToRow } from '../utils/catalogFeedback'
import {
  extractProductUrl,
  fetchProductMetadata,
  productSourceName,
} from '../services/productMetadataService'

// Get current user by session
export async function getCurrentUser(req: Request, res: Response) {
  try {
    const { sessionId } = req.params

    const session = await findSessionById(sessionId)
    if (!session) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }

    const user = await findUserById(session.userId)
    if (!user) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    // Update session last access
    await updateSessionLastAccess(sessionId)

    res.json(createSuccessResponse(
      'User data retrieved successfully',
      undefined,
      sanitizeUser(user)
    ))

  } catch (error) {
    logger.error('Get user by session error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}

// Fields a signed-in user may change directly. Everything else (credentials, stats, shop,
// history, catalog, community, Today data) only changes through the server's own routes.
const CLIENT_EDITABLE_FIELDS = ['profileData', 'goalsData', 'unclaimedRewards'] as const
const MAX_NAME_LENGTH = 100
const MAX_GOALS_LENGTH = 10_000

type EditableUpdates = Partial<Pick<User, typeof CLIENT_EDITABLE_FIELDS[number]>>

class UpdateError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function readEditableUpdates(user: User, body: Record<string, unknown>): EditableUpdates {
  const blocked = Object.keys(body).filter(key => !(CLIENT_EDITABLE_FIELDS as readonly string[]).includes(key))
  if (blocked.length) throw new UpdateError(400, `These fields can't be changed here: ${blocked.join(', ')}`)
  const changes: EditableUpdates = {}

  if ('profileData' in body) {
    const profile = body.profileData as Record<string, unknown> | null
    const name = typeof profile?.name === 'string' ? profile.name.trim() : ''
    const dateOfBirth = typeof profile?.dateOfBirth === 'string' ? profile.dateOfBirth.trim() : ''
    if (!name || name.length > MAX_NAME_LENGTH) throw new UpdateError(400, `A name of up to ${MAX_NAME_LENGTH} characters is required`)
    if (!dateOfBirth || dateOfBirth.length > 40 || Number.isNaN(Date.parse(dateOfBirth))) {
      throw new UpdateError(400, 'A valid date of birth is required')
    }
    changes.profileData = { name, dateOfBirth }
  }

  if ('goalsData' in body) {
    const goals = body.goalsData as Record<string, unknown> | null
    const longTermGoals = typeof goals?.longTermGoals === 'string' ? goals.longTermGoals : ''
    if (!longTermGoals.trim() || longTermGoals.length > MAX_GOALS_LENGTH) {
      throw new UpdateError(400, `Goals are required (up to ${MAX_GOALS_LENGTH} characters)`)
    }
    changes.goalsData = { longTermGoals }
  }

  if ('unclaimedRewards' in body) {
    const submitted = body.unclaimedRewards as { activities?: unknown } | null
    if (submitted === null) {
      changes.unclaimedRewards = undefined
    } else {
      const kept = pendingSubset(user.unclaimedRewards?.activities ?? [], submitted?.activities)
      if (!kept) throw new UpdateError(409, 'Your rewards changed in the meantime. Refresh and try again.')
      changes.unclaimedRewards = summarizeUnclaimed(kept, new Date().toISOString()) ?? undefined
    }
  }

  return changes
}

// Update the signed-in user's own profile, goals or pending rewards
export async function updateUserData(req: Request, res: Response) {
  try {
    const { userId } = req.params
    const { sessionId, ...body } = (req.body ?? {}) as Record<string, unknown>

    const session = typeof sessionId === 'string' && sessionId.trim() ? await findSessionById(sessionId.trim()) : null
    if (!session) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }
    if (session.userId !== userId) {
      logger.warn(`Blocked update of user ${userId} from a session of user ${session.userId}`)
      return res.status(403).json(createErrorResponse('You can only update your own account'))
    }

    const user = await findUserById(userId)
    if (!user) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    const changes = readEditableUpdates(user, body)
    await updateSessionLastAccess(session.sessionId)
    const updatedUser = await updateUser(userId, changes)
    if (!updatedUser) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    res.json(createSuccessResponse(
      SuccessMessages.UPDATE_SUCCESS,
      undefined,
      sanitizeUser(updatedUser)
    ))

  } catch (error) {
    if (error instanceof UpdateError) {
      return res.status(error.status).json(createErrorResponse(error.message))
    }
    logger.error('Update user error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}

// Update experience points for attributes
export async function updateExperience(req: Request, res: Response) {
  try {
    // Validate request body
    if (!validateExperienceUpdateRequest(req.body)) {
      return res.status(400).json(createErrorResponse(
        'Invalid request. Session ID is required and deltas must be valid numbers'
      ))
    }

    const { sessionId, strengthDelta, intelligenceDelta, charismaDelta, disciplineDelta, activityDate } = req.body

    const strengthChange = strengthDelta || 0
    const intelligenceChange = intelligenceDelta || 0
    const charismaChange = charismaDelta || 0
    const disciplineChange = disciplineDelta || 0

    // Use provided activityDate or default to today
    const activityDateToUse = activityDate || new Date().toISOString().split('T')[0]

    // Verify session
    const session = await findSessionById(sessionId)
    if (!session) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }

    // Find user
    const user = await findUserById(session.userId)
    if (!user) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    // Ensure user has stats with proper typing
    if (!user.stats) {
      user.stats = {
        experience: 0,
        shards: 0,
        strength: 0,
        intelligence: 0,
        charisma: 0
      } as UserStats
    }

    // Calculate old level before XP change
    const oldExperience = user.stats.experience || 0
    const oldLevel = calculateActualLevel(oldExperience)

    // STEP 1: Calculate streaks BEFORE applying today's XP
    // This gives us yesterday's streak to use for today's multiplier
    const currentStreaks = calculateStreaksFromHistory(user.activityHistory, activityDateToUse)
    const multipliers = getStreakMultipliers(currentStreaks)

    // Calculate new attribute values (prevent negative values)
    const newStrength = Math.max(0, (user.stats.strength || 0) + strengthChange)
    const newIntelligence = Math.max(0, (user.stats.intelligence || 0) + intelligenceChange)
    const newCharisma = Math.max(0, (user.stats.charisma || 0) + charismaChange)
    const newDiscipline = Math.max(0, (user.stats.discipline || 0) + disciplineChange)

    // Update stats
    user.stats.strength = newStrength
    user.stats.intelligence = newIntelligence
    user.stats.charisma = newCharisma
    if (newDiscipline > 0 || user.stats.discipline !== undefined) {
      user.stats.discipline = newDiscipline
    }
    
    // Total experience is sum of all attributes
    user.stats.experience = newStrength + newIntelligence + newCharisma + newDiscipline

    // Calculate new level after XP change
    const newLevel = calculateActualLevel(user.stats.experience)
    const leveledUp = newLevel > oldLevel

    // STEP 2: Update activity history for heatmap
    if (!user.activityHistory) {
      user.activityHistory = {
        dailyActivities: [],
        lastUpdated: new Date().toISOString()
      }
    }

    // Find activity for the specified date or create new one
    const targetActivity = user.activityHistory.dailyActivities.find(
      activity => activity.date === activityDateToUse
    )

    // Helper function to calculate total XP from category changes
    const calculateTotal = (str: number, int: number, cha: number, dis = 0) => 
      Math.max(0, str) + Math.max(0, int) + Math.max(0, cha) + Math.max(0, dis)

    if (targetActivity) {
      // Update existing activity
      targetActivity.strength += Math.max(0, strengthChange)
      targetActivity.intelligence += Math.max(0, intelligenceChange)
      targetActivity.charisma += Math.max(0, charismaChange)
      if (disciplineChange > 0 || targetActivity.discipline !== undefined) {
        targetActivity.discipline = (targetActivity.discipline || 0) + Math.max(0, disciplineChange)
      }
      targetActivity.total = calculateTotal(
        targetActivity.strength,
        targetActivity.intelligence,
        targetActivity.charisma,
        targetActivity.discipline
      )
    } else {
      // Create new activity for the specified date
      const newStrengthXP = Math.max(0, strengthChange)
      const newIntelligenceXP = Math.max(0, intelligenceChange)
      const newCharismaXP = Math.max(0, charismaChange)
      const newDisciplineXP = Math.max(0, disciplineChange)
      
      user.activityHistory.dailyActivities.push({
        date: activityDateToUse,
        strength: newStrengthXP,
        intelligence: newIntelligenceXP,
        charisma: newCharismaXP,
        ...(newDisciplineXP > 0 ? { discipline: newDisciplineXP } : {}),
        total: calculateTotal(newStrengthXP, newIntelligenceXP, newCharismaXP, newDisciplineXP)
      })
    }

    user.activityHistory.lastUpdated = new Date().toISOString()

    // Keep only last 365 days of activity history
    const cutoffDate = new Date()
    cutoffDate.setDate(cutoffDate.getDate() - 365)
    const cutoffDateStr = cutoffDate.toISOString().split('T')[0]
    
    user.activityHistory.dailyActivities = user.activityHistory.dailyActivities.filter(
      activity => activity.date >= cutoffDateStr
    )

    // STEP 3: Update streak cache after saving activity
    user.activityHistory.streakCache = updateStreakCache(user.activityHistory, activityDateToUse)

    // Update session last access and save user
    await updateSessionLastAccess(sessionId)
    const updatedUser = await updateUser(user.id, user)

    if (!updatedUser) {
      return res.status(500).json(createErrorResponse('Failed to update user'))
    }

    // Return updated stats with multipliers based on PREVIOUS day's streak
    res.json(createSuccessResponse(
      SuccessMessages.EXPERIENCE_UPDATED,
      undefined,
      sanitizeUser(updatedUser),
      undefined,
      {
        strengthChange,
        intelligenceChange,
        charismaChange,
        disciplineChange,
        totalExperienceChange: strengthChange + intelligenceChange + charismaChange + disciplineChange,
        streaks: {
          strength: currentStreaks.strengthStreak,
          intelligence: currentStreaks.intelligenceStreak,
          charisma: currentStreaks.charismaStreak,
          discipline: currentStreaks.disciplineStreak
        },
        multipliers: {
          strength: multipliers.strengthMultiplier,
          intelligence: multipliers.intelligenceMultiplier,
          charisma: multipliers.charismaMultiplier,
          discipline: multipliers.disciplineMultiplier
        }
      },
      {
        leveledUp,
        oldLevel,
        newLevel
      }
    ))

  } catch (error) {
    logger.error('Update experience error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}

// Update shards (in-game currency)
export async function updateShards(req: Request, res: Response) {
  try {
    // Validate request body
    if (!validateShardsUpdateRequest(req.body)) {
      return res.status(400).json(createErrorResponse(
        'Invalid request. Session ID and shards delta (number) are required'
      ))
    }

    const { sessionId, shardsDelta, reason } = req.body

    // Verify session
    const session = await findSessionById(sessionId)
    if (!session) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }

    // Find user
    const user = await findUserById(session.userId)
    if (!user) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    // Ensure user has stats
    if (!user.stats) {
      user.stats = {
        experience: 0,
        shards: 0,
        strength: 0,
        intelligence: 0,
        charisma: 0
      } as UserStats
    }

    // Calculate new shards value (prevent negative shards)
    const currentShards = user.stats.shards || 0
    const newShards = Math.max(0, currentShards + shardsDelta)
    
    // Check if user has enough shards for subtraction
    if (shardsDelta < 0 && currentShards + shardsDelta < 0) {
      return res.status(400).json(createErrorResponse(
        `Insufficient shards. Current balance: ${currentShards}, attempted to subtract: ${Math.abs(shardsDelta)}`
      ))
    }

    // Update shards
    user.stats.shards = newShards

    // Update session last access and save user
    await updateSessionLastAccess(sessionId)
    const updatedUser = await updateUser(user.id, user)

    if (!updatedUser) {
      return res.status(500).json(createErrorResponse('Failed to update user'))
    }

    // Return updated stats
    res.json(createSuccessResponse(
      reason 
        ? `Shards updated successfully: ${reason}` 
        : `Shards ${shardsDelta >= 0 ? 'added' : 'subtracted'} successfully`,
      undefined,
      sanitizeUser(updatedUser),
      undefined,
      {
        shardsChange: shardsDelta,
        newShardsBalance: newShards,
        reason
      }
    ))

  } catch (error) {
    logger.error('Update shards error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}

// Get user's generated tasks
export async function getUserTasks(req: Request, res: Response) {
  try {
    const { sessionId } = req.params

    const session = await findSessionById(sessionId)
    if (!session) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }

    const user = await findUserById(session.userId)
    if (!user) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    // Update session last access
    await updateSessionLastAccess(sessionId)

    // Get generated tasks
    const generatedTasks = await getUserGeneratedTasks(user.id)

    res.json(createSuccessResponse(
      'Generated tasks retrieved successfully',
      { generatedTasks },
      undefined,
      undefined,
      {
        hasGeneratedTasks: !!generatedTasks,
        tasksLastUpdated: generatedTasks?.lastUpdated
      }
    ))

  } catch (error) {
    logger.error('Get user tasks error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}

// Update a specific generated task
export async function updateGeneratedTask(req: Request, res: Response) {
  try {
    const { sessionId, taskId, category, updates } = req.body

    // Validate required fields
    if (!sessionId || !taskId || !category || !updates) {
      return res.status(400).json(createErrorResponse(
        'Session ID, task ID, category, and updates are required'
      ))
    }

    // Validate category
    if (!['Strength', 'Intelligence', 'Charisma'].includes(category)) {
      return res.status(400).json(createErrorResponse(
        'Invalid category. Must be Strength, Intelligence, or Charisma'
      ))
    }

    // Verify session
    const session = await findSessionById(sessionId)
    if (!session) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }

    // Find user
    const user = await findUserById(session.userId)
    if (!user) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    // Update the task
    const success = await updateTaskInGeneratedTasks(user.id, taskId, category, updates)

    if (!success) {
      return res.status(404).json(createErrorResponse(
        'Task not found or could not be updated'
      ))
    }

    // Update session last access
    await updateSessionLastAccess(sessionId)

    // Get updated tasks
    const updatedTasks = await getUserGeneratedTasks(user.id)

    res.json(createSuccessResponse(
      'Task updated successfully',
      { generatedTasks: updatedTasks }
    ))

  } catch (error) {
    logger.error('Update generated task error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}

// Delete a specific generated task
export async function deleteGeneratedTask(req: Request, res: Response) {
  try {
    const { sessionId, taskId, category } = req.body

    // Validate required fields
    if (!sessionId || !taskId || !category) {
      return res.status(400).json(createErrorResponse(
        'Session ID, task ID, and category are required'
      ))
    }

    // Validate category
    if (!['Strength', 'Intelligence', 'Charisma'].includes(category)) {
      return res.status(400).json(createErrorResponse(
        'Invalid category. Must be Strength, Intelligence, or Charisma'
      ))
    }

    // Verify session
    const session = await findSessionById(sessionId)
    if (!session) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }

    // Find user
    const user = await findUserById(session.userId)
    if (!user) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    // Delete the task
    const success = await deleteTaskFromGeneratedTasks(user.id, taskId, category)

    if (!success) {
      return res.status(404).json(createErrorResponse(
        'Task not found or could not be deleted'
      ))
    }

    // Update session last access
    await updateSessionLastAccess(sessionId)

    // Get updated tasks
    const updatedTasks = await getUserGeneratedTasks(user.id)

    res.json(createSuccessResponse(
      'Task deleted successfully',
      { generatedTasks: updatedTasks }
    ))

  } catch (error) {
    logger.error('Delete generated task error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}
// Add a user-created task
export async function addUserTask(req: Request, res: Response) {
  try {
    const { sessionId, title, description, category, expected_duration_minutes, xp, shards } = req.body

    // Validate required fields
    if (!sessionId || !title || !description || !category || xp === undefined || shards === undefined) {
      return res.status(400).json(createErrorResponse(
        'Missing required fields: sessionId, title, description, category, xp, and shards are required'
      ))
    }

    // Validate category
    if (!['Strength', 'Intelligence', 'Charisma'].includes(category)) {
      return res.status(400).json(createErrorResponse(
        'Invalid category. Must be Strength, Intelligence, or Charisma'
      ))
    }

    // Verify session
    const session = await findSessionById(sessionId)
    if (!session) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }

    // Find user
    const user = await findUserById(session.userId)
    if (!user) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    // Add the task
    const success = await addTaskToGeneratedTasks(user.id, {
      title,
      description,
      category,
      expected_duration_minutes,
      xp,
      shards
    })

    if (!success) {
      return res.status(500).json(createErrorResponse('Failed to add task'))
    }

    // Update session last access
    await updateSessionLastAccess(sessionId)

    // Get updated tasks
    const updatedTasks = await getUserGeneratedTasks(user.id)

    res.json(createSuccessResponse(
      'Task added successfully',
      { generatedTasks: updatedTasks }
    ))

  } catch (error) {
    logger.error('Add user task error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}

// Add a shop item
export async function addUserShopItem(req: Request, res: Response) {
  try {
    const {
      sessionId,
      title,
      description,
      price,
      image,
      isConsumable,
      isKeyItem,
      allowMultiplePurchases,
      sourceUrl,
      referenceUrl,
    } = req.body

    // Validate required fields
    if (!sessionId || (!sourceUrl && (!title || price === undefined))) {
      return res.status(400).json(createErrorResponse(
        'Provide a sessionId and either a product URL or manual title and price'
      ))
    }

    // Validate price is a positive number
    if (!sourceUrl && (typeof price !== 'number' || price < 0)) {
      return res.status(400).json(createErrorResponse(
        'Price must be a non-negative number'
      ))
    }

    // Verify session
    const session = await findSessionById(sessionId)
    if (!session) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }

    // Find user
    const user = await findUserById(session.userId)
    if (!user) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    let linkedMetadata
    if (sourceUrl) {
      if (typeof sourceUrl !== 'string' || sourceUrl.length > 2000) {
        return res.status(400).json(createErrorResponse('Product URL is invalid'))
      }
      try {
        linkedMetadata = await fetchProductMetadata(sourceUrl)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Product details could not be retrieved'
        return res.status(422).json(createErrorResponse(message))
      }
    }
    const manualReferenceUrl = !linkedMetadata && referenceUrl
      ? extractProductUrl(referenceUrl)
      : undefined
    if (referenceUrl && !manualReferenceUrl) {
      return res.status(400).json(createErrorResponse('Reference product URL is invalid'))
    }

    const success = await addShopItem(user.id, {
      title: linkedMetadata?.title || String(title).trim(),
      description: linkedMetadata?.description || description,
      price: linkedMetadata?.shardPrice ?? price,
      image: linkedMetadata?.imageUrl || image,
      isConsumable,
      isKeyItem,
      allowMultiplePurchases,
      sourceUrl: linkedMetadata?.sourceUrl || manualReferenceUrl,
      sourceName: linkedMetadata?.sourceName
        || (manualReferenceUrl ? productSourceName(manualReferenceUrl) : undefined),
      currency: linkedMetadata?.currency,
      livePrice: linkedMetadata?.price,
      priceFetchedAt: linkedMetadata?.fetchedAt,
      shardRate: linkedMetadata?.shardRate,
      priceSource: linkedMetadata ? 'live' : manualReferenceUrl ? 'manual' : undefined,
    })

    if (!success) {
      return res.status(500).json(createErrorResponse('Failed to add shop item'))
    }

    // Update session last access
    await updateSessionLastAccess(sessionId)

    // Get updated shop items
    const updatedItems = await getUserShopItems(user.id)

    res.json(createSuccessResponse(
      'Shop item added successfully',
      { shopItems: updatedItems }
    ))

  } catch (error) {
    logger.error('Add shop item error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}

export async function refreshLinkedShopItem(req: Request, res: Response) {
  try {
    const { sessionId, itemId } = req.body || {}
    if (typeof sessionId !== 'string' || typeof itemId !== 'string') {
      return res.status(400).json(createErrorResponse('sessionId and itemId are required'))
    }
    const session = await findSessionById(sessionId)
    if (!session) return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    const user = await findUserById(session.userId)
    if (!user) return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    const item = user.shopItems?.find(entry => entry.id === itemId)
    if (!item?.sourceUrl) {
      return res.status(400).json(createErrorResponse('This wishlist item is not linked to a product page'))
    }

    let metadata
    try {
      metadata = await fetchProductMetadata(item.sourceUrl)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Product price could not be refreshed'
      return res.status(422).json(createErrorResponse(message))
    }
    const success = await updateShopItem(user.id, item.id, {
      title: metadata.title,
      description: metadata.description || item.description,
      image: metadata.imageUrl || item.image,
      price: metadata.shardPrice,
      sourceUrl: metadata.sourceUrl,
      sourceName: metadata.sourceName,
      currency: metadata.currency,
      livePrice: metadata.price,
      priceFetchedAt: metadata.fetchedAt,
      shardRate: metadata.shardRate,
      priceSource: 'live',
    })
    if (!success) return res.status(404).json(createErrorResponse('Wishlist item not found'))
    await updateSessionLastAccess(sessionId)
    const shopItems = await getUserShopItems(user.id)
    return res.json(createSuccessResponse('Product price refreshed successfully', { shopItems }))
  } catch (error) {
    logger.error('Refresh linked shop item error:', error)
    return res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}

// Delete a shop item
export async function deleteUserShopItem(req: Request, res: Response) {
  try {
    const { sessionId, itemId } = req.body

    // Validate required fields
    if (!sessionId || !itemId) {
      return res.status(400).json(createErrorResponse(
        'Session ID and item ID are required'
      ))
    }

    // Verify session
    const session = await findSessionById(sessionId)
    if (!session) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }

    // Find user
    const user = await findUserById(session.userId)
    if (!user) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    // Delete the shop item
    const success = await deleteShopItem(user.id, itemId)

    if (!success) {
      return res.status(404).json(createErrorResponse(
        'Shop item not found or could not be deleted'
      ))
    }

    // Update session last access
    await updateSessionLastAccess(sessionId)

    // Get updated shop items
    const updatedItems = await getUserShopItems(user.id)

    res.json(createSuccessResponse(
      'Shop item deleted successfully',
      { shopItems: updatedItems }
    ))

  } catch (error) {
    logger.error('Delete shop item error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}

// Get user's shop items
export async function getUserShopItemsList(req: Request, res: Response) {
  try {
    const { sessionId } = req.params

    // Verify session
    const session = await findSessionById(sessionId)
    if (!session) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }

    // Find user
    const user = await findUserById(session.userId)
    if (!user) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    // Update session last access
    await updateSessionLastAccess(sessionId)

    // Get shop items
    const shopItems = await getUserShopItems(user.id)

    res.json(createSuccessResponse(
      'Shop items retrieved successfully',
      { shopItems }
    ))

  } catch (error) {
    logger.error('Get shop items error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}

// Buy a shop item
export async function buyUserShopItem(req: Request, res: Response) {
  try {
    const { sessionId, itemId, itemPrice, itemDetails } = req.body

    // Validate required fields
    if (!sessionId || !itemId || itemPrice === undefined) {
      return res.status(400).json(createErrorResponse(
        'Session ID, item ID, and item price are required'
      ))
    }

    // Validate price is a positive number
    if (typeof itemPrice !== 'number' || itemPrice < 0) {
      return res.status(400).json(createErrorResponse(
        'Item price must be a non-negative number'
      ))
    }

    // Verify session
    const session = await findSessionById(sessionId)
    if (!session) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }

    // Find user
    const user = await findUserById(session.userId)
    if (!user) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    const linkedItem = user.shopItems?.find(item => item.id === itemId)
    if (linkedItem?.sourceUrl && linkedItem.priceSource === 'live') {
      try {
        const metadata = await fetchProductMetadata(linkedItem.sourceUrl)
        const refreshed = await updateShopItem(user.id, linkedItem.id, {
          title: metadata.title,
          description: metadata.description || linkedItem.description,
          image: metadata.imageUrl || linkedItem.image,
          price: metadata.shardPrice,
          sourceUrl: metadata.sourceUrl,
          sourceName: metadata.sourceName,
          currency: metadata.currency,
          livePrice: metadata.price,
          priceFetchedAt: metadata.fetchedAt,
          shardRate: metadata.shardRate,
          priceSource: 'live',
        })
        if (!refreshed) {
          return res.status(404).json(createErrorResponse('Wishlist item not found'))
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Current product price could not be verified'
        return res.status(422).json(createErrorResponse(
          `Purchase paused because the current retailer price could not be verified: ${message}`
        ))
      }
    }

    // Buy the shop item (itemDetails is optional for built-in shop items)
    const result = await buyShopItem(user.id, itemId, itemPrice, itemDetails)

    if (!result.success) {
      return res.status(400).json(createErrorResponse(
        result.message || 'Failed to purchase item'
      ))
    }

    // Update session last access
    await updateSessionLastAccess(sessionId)

    // Get updated user data
    const updatedUser = await findUserById(user.id)

    res.json(createSuccessResponse(
      result.message || 'Item purchased successfully',
      undefined,
      updatedUser ? sanitizeUser(updatedUser) : undefined
    ))

  } catch (error) {
    logger.error('Buy shop item error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}

// Use an inventory item
export async function useUserInventoryItem(req: Request, res: Response) {
  try {
    const { sessionId, itemId } = req.body

    // Validate required fields
    if (!sessionId || !itemId) {
      return res.status(400).json(createErrorResponse(
        'Session ID and item ID are required'
      ))
    }

    // Verify session
    const session = await findSessionById(sessionId)
    if (!session) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }

    // Find user
    const user = await findUserById(session.userId)
    if (!user) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    // Use the inventory item
    const result = await useInventoryItem(user.id, itemId)

    if (!result.success) {
      return res.status(400).json(createErrorResponse(
        result.message || 'Failed to use item'
      ))
    }

    // Update session last access
    await updateSessionLastAccess(sessionId)

    // Get updated user data
    const updatedUser = await findUserById(user.id)

    res.json(createSuccessResponse(
      result.message || 'Item used successfully',
      undefined,
      updatedUser ? sanitizeUser(updatedUser) : undefined
    ))

  } catch (error) {
    logger.error('Use inventory item error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}

// Submit user feedback on a catalog row (Milestone 1D).
// Vote 'up' / 'over' / 'under' nudges the row's rate and adjusts stability_score.
export async function submitCatalogFeedback(req: Request, res: Response) {
  try {
    const { sessionId, signature, vote } = req.body as {
      sessionId?: string
      signature?: string
      vote?: CatalogVote
    }

    if (!sessionId || !signature || !vote) {
      return res.status(400).json(createErrorResponse(
        'sessionId, signature, and vote are required'
      ))
    }
    if (vote !== 'up' && vote !== 'over' && vote !== 'under') {
      return res.status(400).json(createErrorResponse(
        'vote must be one of: up, over, under'
      ))
    }

    const session = await findSessionById(sessionId)
    if (!session) {
      return res.status(401).json(createErrorResponse(ErrorMessages.INVALID_SESSION))
    }

    const user = await findUserById(session.userId)
    if (!user) {
      return res.status(404).json(createErrorResponse(ErrorMessages.USER_NOT_FOUND))
    }

    if (!user.catalog) {
      return res.status(400).json(createErrorResponse(
        'No catalog. Complete the rewards calibration intake first.'
      ))
    }

    const row = user.catalog.rows[signature]
    if (!row) {
      return res.status(404).json(createErrorResponse(
        `Catalog row not found for signature: ${signature}`
      ))
    }

    const updatedRow = applyFeedbackToRow(row, vote)
    const updatedCatalog = {
      ...user.catalog,
      rows: { ...user.catalog.rows, [signature]: updatedRow },
      lastUpdated: new Date().toISOString(),
    }

    await updateUser(user.id, { catalog: updatedCatalog })
    await updateSessionLastAccess(sessionId)
    logger.success(`Catalog feedback applied: ${signature} ← ${vote}`)

    res.json(createSuccessResponse(
      'Feedback applied',
      { row: updatedRow },
      undefined,
      undefined,
      undefined,
      { vote }
    ))
  } catch (error) {
    logger.error('Submit feedback error:', error)
    res.status(500).json(createErrorResponse(ErrorMessages.INTERNAL_ERROR))
  }
}
