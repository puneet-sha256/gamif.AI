import './Dashboard.css'
import { useAuth } from '../contexts/AuthContext'
import { useAlert } from '../contexts/AlertContext'
import { useConfirm } from '../contexts/ConfirmContext'
import { useCallback, useEffect, useRef, useState } from 'react'
import StatCard from './StatCard'
import TaskItem from './TaskItem'
import ShopItem from './ShopItem'
import ProgressBar from './ProgressBar'
import DailyActivityModal from './DailyActivityModal'
import TaskModal from './TaskModal'
import ShopItemModal from './ShopItemModal'
import RewardClaimModal from './RewardClaimModal'
import TaskHistoryModal from './TaskHistoryModal'
import ActivityHeatmap from './ActivityHeatmap'
import OnboardingTour from './OnboardingTour'
import IntakeCalibration from './IntakeCalibration'
import TimeAliveCounter from './TimeAliveCounter'
import DateOfBirthModal from './DateOfBirthModal'
import JourneyHub from './JourneyHub'
import CommunityHub from './CommunityHub'
import FeedbackModal from './FeedbackModal'
import FollowRequestsModal from './FollowRequestsModal'
import SystemIcon from './SystemIcon'
import AccountMenu from './AccountMenu'
import { tourStepsFor } from './onboardingTourSteps'
import TodayHub from './revamp/TodayHub'
import QuickFeedback from './revamp/QuickFeedback'
import { resetTeachingBubbles } from './revamp/bubbleContext'
import { REVAMP_ENABLED } from '../client/revampFlag'

// Levels at which the Today revamp shows the Journey and Guild tabs
const JOURNEY_LEVEL = 5
const GUILD_LEVEL = 10
import { communityService, type CommunityState } from '../client/services/communityService'
import {
  mapGeneratedTasksToTaskItems,
  groupMappedTasksByCategory,
  hasGeneratedTasks,
  TASK_CATEGORIES,
  type MappedTaskItem
} from '../utils/taskMapping'
import type { GeneratedTask } from '../types'
import { userDatabase } from '../client/services/fileUserDatabase'
import { aiService } from '../client/services/aiService'
import { userService } from '../client/services/userService'
import { shopService } from '../client/services/shopService'
import { apiClient } from '../client/services/apiClient'
import { calculateLevelProgress } from '../utils/levelCalculation'
import { calculateStreakMultiplier, formatMultiplier, calculateStreaksFromHistory, calculateDisplayStreaks, DISCIPLINE_STREAK_MIN_XP } from '../utils/streakCalculation'

interface DashboardProps {
  onLogout: () => void
}

type TabType = 'today' | 'profile' | 'tasks' | 'inventory' | 'shop' | 'journey' | 'guild'

const TAB_NAMES: Record<TabType, string> = {
  today: 'Today',
  profile: 'Profile',
  tasks: 'Tasks',
  inventory: 'Inventory',
  shop: 'Shop',
  journey: 'Journey',
  guild: 'Guild',
}

const Dashboard: React.FC<DashboardProps> = ({ onLogout }) => {
  const { user, logout, editGeneratedTask, deleteGeneratedTask, addUserTask, addShopItem, deleteShopItem, getShopItems, buyShopItem, useInventoryItem, updateUser, refreshUser, refreshUserTasks } = useAuth()
  const { showSuccess, showError, showWarning, showInfo } = useAlert()
  const { showConfirm } = useConfirm()
  const [activeTab, setActiveTab] = useState<TabType>(REVAMP_ENABLED ? 'today' : 'profile')
  const [communityState, setCommunityState] = useState<CommunityState>({
    followers: [],
    following: [],
    receivedFollowRequests: [],
    sentFollowRequests: [],
    partyInvites: [],
  })
  const [showDailyInput, setShowDailyInput] = useState(false)
  const [showFeedback, setShowFeedback] = useState(false)
  const [showFollowRequests, setShowFollowRequests] = useState(false)
  const [dailyActivity, setDailyActivity] = useState('')
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [isLoadingTasks, setIsLoadingTasks] = useState(false)
  
  // Task modal state (unified for add and edit)
  const [showTaskModal, setShowTaskModal] = useState(false)
  const [editingTask, setEditingTask] = useState<GeneratedTask & { category: string } | null>(null)

  // Shop modal state
  const [showShopItemModal, setShowShopItemModal] = useState(false)

  // Reward claim modal state
  const [showRewardClaimModal, setShowRewardClaimModal] = useState(false)
  const [isClaiming, setIsClaiming] = useState(false)

  // Task history modal state
  const [showTaskHistoryModal, setShowTaskHistoryModal] = useState(false)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)

  // Window width state for responsive chart sizing
  const [windowWidth, setWindowWidth] = useState(typeof window !== 'undefined' ? window.innerWidth : 1024)

  // Onboarding tour state — initialized lazily from localStorage based on userId.
  const tourStorageKey = user?.id ? `gamifai_tour_completed_v2_${user.id}` : null
  const [showTour, setShowTour] = useState(false)

  useEffect(() => {
    if (!tourStorageKey) {
      setShowTour(false)
      return
    }
    try {
      const seen = window.localStorage.getItem(tourStorageKey) === 'true'
      setShowTour(!seen)
    } catch {
      setShowTour(false) // localStorage blocked → don't loop the tour
    }
  }, [tourStorageKey])

  const closeTour = (markCompleted: boolean) => {
    setShowTour(false)
    if (markCompleted && tourStorageKey) {
      try { window.localStorage.setItem(tourStorageKey, 'true') } catch { /* no-op */ }
    }
    // Hand over to the Today teaching bubbles
    if (REVAMP_ENABLED) setActiveTab('today')
  }

  const showTodayTips = () => {
    if (!user?.id) return
    resetTeachingBubbles(user.id)
    setActiveTab('today')
  }

  const relaunchTour = () => {
    // Ensure the user lands on the profile tab so the welcome step has the right context.
    setActiveTab('profile')
    setShowTour(true)
  }

  const handleCommunityStateChange = useCallback((state: CommunityState) => {
    setCommunityState(state)
  }, [])
  const closeFeedback = useCallback(() => setShowFeedback(false), [])
  const closeFollowRequests = useCallback(() => setShowFollowRequests(false), [])

  useEffect(() => {
    const sessionId = userDatabase.getSessionId()
    if (!user?.id || !sessionId) return

    communityService.getState(sessionId)
      .then(response => {
        if (response.data) setCommunityState(response.data)
      })
      .catch(error => {
        console.error('Dashboard: Failed to load community summary:', error)
      })
  }, [user?.id])

  // Track window resize for responsive chart
  useEffect(() => {
    const handleResize = () => {
      setWindowWidth(window.innerWidth)
    }
    
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  // Generate tasks once the user has goals and a calibrated catalog but no tasks yet.
  // Attempted once per user per visit: the server rejects generation before calibration, and
  // retrying on every user refresh would loop. The Today revamp replaces AI tasks, so it skips this.
  const taskGenerationAttempted = useRef<string | null>(null)
  useEffect(() => {
    const generateInitialTasks = async () => {
      if (REVAMP_ENABLED) return
      if (!user?.id || !user.goalsData || !user.profileData || !user.catalog) return
      if (hasGeneratedTasks(user.generatedTasks) || taskGenerationAttempted.current === user.id) return
      taskGenerationAttempted.current = user.id
      setIsLoadingTasks(true)
      const sessionId = userDatabase.getSessionId()
      if (sessionId) {
        try {
          const result = await aiService.generateTasks(sessionId, user.goalsData, user.profileData)
          if (result.success) await refreshUserTasks()
        } catch (error) {
          console.error('❌ Dashboard: Error generating tasks:', error)
        }
      }
      setIsLoadingTasks(false)
    }
    generateInitialTasks()
  }, [user?.id, user?.catalog, user?.goalsData, user?.profileData, user?.generatedTasks, refreshUserTasks])

  // Handle task edit - opens modal with task data
  const handleEditTask = (taskId: string, category: 'Strength' | 'Intelligence' | 'Charisma') => {
    if (!user?.generatedTasks) return
    
    const tasks = user.generatedTasks[category]
    const task = tasks?.find(t => t.id === taskId)
    
    if (task) {
      setEditingTask({
        ...task,
        category
      })
      setShowTaskModal(true)
    }
  }

  // Handle task delete
  const handleDeleteTask = async (taskId: string, category: 'Strength' | 'Intelligence' | 'Charisma') => {
    const success = await deleteGeneratedTask(taskId, category)
    if (!success) {
      showError('Failed to delete task. Please try again.')
    }
    // User is already refreshed by deleteGeneratedTask in AuthContext
  }

  // Unified handler for both add and edit task
  const handleSaveTask = async (task: {
    title?: string
    description: string
    category?: 'Strength' | 'Intelligence' | 'Charisma'
    expected_duration_minutes?: number
    xp: number
    shards: number
  }) => {
    if (editingTask) {
      // Edit mode - use category from editingTask
      const updates: { title?: string; description?: string; expected_duration_minutes?: number; xp?: number; shards?: number } = {
        title: task.title, // Always include title (can be empty or filled)
        description: task.description,
        expected_duration_minutes: task.expected_duration_minutes,
        xp: task.xp,
        shards: task.shards
      }
      
      const success = await editGeneratedTask(editingTask.id, editingTask.category as 'Strength' | 'Intelligence' | 'Charisma', updates)
      if (success) {
        setShowTaskModal(false)
        setEditingTask(null)
        // User is already refreshed by editGeneratedTask in AuthContext
      } else {
        throw new Error('Failed to update task')
      }
    } else {
      // Add mode - category is required
      if (!task.title) {
        throw new Error('Title is required for new tasks')
      }
      if (!task.category) {
        throw new Error('Category is required for new tasks')
      }
      const success = await addUserTask({
        title: task.title,
        description: task.description,
        category: task.category,
        expected_duration_minutes: task.expected_duration_minutes,
        xp: task.xp,
        shards: task.shards
      })
      if (success) {
        setShowTaskModal(false)
        // User is already refreshed by addUserTask in AuthContext
      } else {
        throw new Error('Failed to add task')
      }
    }
  }

  // Handler for adding shop items
  const handleAddShopItem = async (item: {
    title: string
    description?: string
    price: number
    image?: string
    sourceUrl?: string
    referenceUrl?: string
  }) => {
    const success = await addShopItem(item)
    if (success) {
      setShowShopItemModal(false)
    } else {
      throw new Error('Failed to add shop item')
    }
  }

  // Handler for deleting shop items
  const handleDeleteShopItem = async (itemId: string) => {
    const confirmed = await showConfirm(
      'Are you sure you want to delete this item?',
      'Delete',
      'Cancel'
    )
    if (confirmed) {
      const success = await deleteShopItem(itemId)
      if (!success) {
        showError('Failed to delete shop item. Please try again.')
      }
    }
  }

  const handleRefreshLinkedItem = async (itemId: string): Promise<number | undefined> => {
    const sessionId = userDatabase.getSessionId()
    if (!sessionId) {
      showError('Your session has expired. Please sign in again.')
      return undefined
    }
    try {
      const response = await shopService.refreshLinkedItem(sessionId, itemId)
      const refreshedItem = response.data?.shopItems.find(item => item.id === itemId)
      await refreshUser()
      showSuccess('Product price and shard cost refreshed.')
      return refreshedItem?.price
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Could not refresh product price.')
      return undefined
    }
  }

  // Handler for buying shop items
  const handleBuyShopItem = async (
    itemId: string, 
    itemTitle: string, 
    itemPrice: number,
    itemDescription?: string,
    itemImage?: string,
    isConsumable?: boolean,
    isKeyItem?: boolean,
    allowMultiplePurchases?: boolean
  ) => {
    // Check if this is a user's wishlist item or a built-in shop item
    const isWishlistItem = user?.shopItems?.some(item => item.id === itemId)
    
    // For built-in shop items, pass the item details
    const itemDetails = !isWishlistItem ? {
      title: itemTitle,
      description: itemDescription,
      image: itemImage,
      isConsumable,
      isKeyItem,
      allowMultiplePurchases
    } : undefined
    
    const success = await buyShopItem(itemId, itemPrice, itemDetails)
    if (success) {
      showSuccess(`🎉 Congratulations! You've successfully purchased "${itemTitle}" for ${itemPrice.toFixed(2)} 💎 shards!`)
    } else {
      showError('Failed to purchase item. Please make sure you have enough shards.')
    }
  }

  const handleLogout = async () => {
    try {
      await logout()
      onLogout()
    } catch (error) {
      console.error('❌ Dashboard: Error during logout:', error)
    }
  }

  const analyzeDailyActivity = async (activityDate: string) => {
    if (!dailyActivity.trim()) return
    
    setIsAnalyzing(true)
    
    try {
      const sessionId = userDatabase.getSessionId()
      if (!sessionId) {
        showError('Session expired. Please log in again.')
        return
      }

      // Prepare current tasks data to send to the AI
      const currentTasks = user && user.generatedTasks ? {
        Strength: user.generatedTasks.Strength?.map(task => ({
          id: task.id,
          title: task.title || '',
          description: task.description,
          category: 'Strength' as const,
          expected_duration_minutes: task.expected_duration_minutes,
          xp: task.xp,
          shards: task.shards
        })),
        Intelligence: user.generatedTasks.Intelligence?.map(task => ({
          id: task.id,
          title: task.title || '',
          description: task.description,
          category: 'Intelligence' as const,
          expected_duration_minutes: task.expected_duration_minutes,
          xp: task.xp,
          shards: task.shards
        })),
        Charisma: user.generatedTasks.Charisma?.map(task => ({
          id: task.id,
          title: task.title || '',
          description: task.description,
          category: 'Charisma' as const,
          expected_duration_minutes: task.expected_duration_minutes,
          xp: task.xp,
          shards: task.shards
        }))
      } : undefined

      // Call the AI service for activity analysis
      const result = await aiService.analyzeDailyActivity({
        sessionId,
        dailyActivity,
        currentTasks,
        activityDate
      })

      if (result.success && result.data) {

        if (result.data.rewards?.activityRewards && result.data.rewards.activityRewards.length > 0) {
          // Backend has already saved unclaimedRewards and taskHistory — just refresh user data
          await refreshUserTasks()
          showSuccess(`🎉 Great job! You've earned rewards from ${result.data.rewards.activityRewards.length} activities.\n\nClick the "Unclaimed Rewards" button to view and claim them!`)
        } else {
          showInfo('No activities were identified in your update that match your goals.')
        }
        
        setDailyActivity('')
        setShowDailyInput(false)
      } else {
        console.error('❌ AI Analysis failed:', result.message)
        showError(`Failed to analyze activity: ${result.message}`)
      }
    } catch (error) {
      console.error('❌ Error analyzing daily activity:', error)
      showError('Sorry, there was an error analyzing your activity. Please try again.')
    } finally {
      setIsAnalyzing(false)
    }
  }

  const handleClaimRewards = async () => {
    if (!user?.unclaimedRewards) return
    
    setIsClaiming(true)
    
    try {
      const sessionId = userDatabase.getSessionId()
      if (!sessionId) {
        showError('Session expired. Please log in again.')
        setIsClaiming(false)
        return
      }

      const rewards = user.unclaimedRewards
      
      // Calculate current level before claiming rewards
      const currentLevel = calculateLevelProgress(user?.stats?.experience || 0).actualLevel
      
      // Group activities by date
      const activitiesByDate = new Map<string, {
        activities: typeof rewards.activities,
        strengthXP: number,
        intelligenceXP: number,
        charismaXP: number,
        disciplineXP: number,
        totalXP: number,
        totalShards: number
      }>()
      
      rewards.activities.forEach(activity => {
        // Fallback to today's date if activityDate is missing (for backward compatibility)
        const date = activity.activityDate || new Date().toISOString().split('T')[0]
        if (!activitiesByDate.has(date)) {
          activitiesByDate.set(date, {
            activities: [],
            strengthXP: 0,
            intelligenceXP: 0,
            charismaXP: 0,
            disciplineXP: 0,
            totalXP: 0,
            totalShards: 0
          })
        }
        
        const dateGroup = activitiesByDate.get(date)!
        dateGroup.activities.push(activity)
        dateGroup.totalXP += activity.xpEarned
        dateGroup.totalShards = Number((dateGroup.totalShards + activity.shardsEarned).toFixed(2))
        
        if (activity.category === 'Strength') {
          dateGroup.strengthXP += activity.xpEarned
        } else if (activity.category === 'Intelligence') {
          dateGroup.intelligenceXP += activity.xpEarned
        } else if (activity.category === 'Charisma') {
          dateGroup.charismaXP += activity.xpEarned
        } else if (activity.category === 'Discipline') {
          dateGroup.disciplineXP += activity.xpEarned
        }
      })
      
      // Step 1: Claim rewards for each date and check for level-ups
      let allSuccess = true
      const claimedDates: string[] = []
      let leveledUp = false
      let newLevel = currentLevel
      let totalBaseShards = 0
      let totalFinalShards = 0
      let hasMultipliers = false
      
      for (const [date, dateRewards] of activitiesByDate.entries()) {
        // Calculate base shards breakdown for this date
        const baseShardsBreakdown = {
          strength: 0,
          intelligence: 0,
          charisma: 0,
          discipline: 0
        }
        
        dateRewards.activities.forEach(activity => {
          if (activity.category === 'Strength') {
            baseShardsBreakdown.strength = Number((baseShardsBreakdown.strength + activity.shardsEarned).toFixed(2))
          } else if (activity.category === 'Intelligence') {
            baseShardsBreakdown.intelligence = Number((baseShardsBreakdown.intelligence + activity.shardsEarned).toFixed(2))
          } else if (activity.category === 'Charisma') {
            baseShardsBreakdown.charisma = Number((baseShardsBreakdown.charisma + activity.shardsEarned).toFixed(2))
          } else if (activity.category === 'Discipline') {
            baseShardsBreakdown.discipline = Number((baseShardsBreakdown.discipline + activity.shardsEarned).toFixed(2))
          }
        })

        console.log('📊 Claiming rewards for date:', date)
        console.log('📦 Base shards breakdown:', baseShardsBreakdown)
        console.log('💰 Total shards:', dateRewards.totalShards)
        
        let result: Awaited<ReturnType<typeof userService.claimRewards>>
        try {
          result = await userService.claimRewards({
            sessionId,
            totalXP: dateRewards.totalXP,
            totalShards: dateRewards.totalShards,
            strengthXP: dateRewards.strengthXP,
            intelligenceXP: dateRewards.intelligenceXP,
            charismaXP: dateRewards.charismaXP,
            disciplineXP: dateRewards.disciplineXP,
            activityDate: date,
            baseShardsBreakdown
          })
        } catch (claimError) {
          console.error(`❌ Failed to claim rewards for date ${date}:`, claimError)
          allSuccess = false
          break
        }
        
        console.log('🎯 Claim result:', {
          baseShards: result.baseShards,
          finalShards: result.finalShards,
          multipliers: result.appliedMultipliers
        })
        
        if (!result.success) {
          allSuccess = false
          console.error(`❌ Failed to claim rewards for date ${date}`)
          break
        } else {
          claimedDates.push(date)
          // Track base and final shards
          if (result.baseShards !== undefined && result.finalShards !== undefined) {
            totalBaseShards = Number((totalBaseShards + result.baseShards).toFixed(2))
            totalFinalShards = Number((totalFinalShards + result.finalShards).toFixed(2))
            if (result.baseShards !== result.finalShards) {
              hasMultipliers = true
            }
          } else {
            totalBaseShards = Number((totalBaseShards + dateRewards.totalShards).toFixed(2))
            totalFinalShards = Number((totalFinalShards + dateRewards.totalShards).toFixed(2))
          }

          // Check if we leveled up from this experience result
          const experienceMetadata = result.experienceResult?.metadata
          if (experienceMetadata?.leveledUp) {
            leveledUp = true
            newLevel = experienceMetadata.newLevel
          }
        }
      }
      
      if (allSuccess) {
        
        // Step 2: Clear unclaimed rewards in backend
        
        if (!user.id) {
          console.error('❌ User ID not found')
          showError('Failed to clear rewards. Please try again.')
          return
        }
        
        // Use apiClient to clear unclaimed rewards
        try {
          const clearResponse = await apiClient.put(`/user/${user.id}`, { 
            sessionId,
            unclaimedRewards: null 
          })
          
          if (clearResponse.success) {
            
            // Step 3: Refresh user data from server to sync UI
            await refreshUserTasks()
            
            // Build success message with multiplier info
            let message = ''
            if (leveledUp) {
              message = `🎊✨ LEVEL UP! ✨🎊\n\nCongratulations! You've reached Level ${newLevel}!\n\n`
            } else {
              message = `🎉 Congratulations!\n\nYou've claimed:\n`
            }
            
            message += `+${rewards.totalXP} XP\n`
            
            if (hasMultipliers && totalBaseShards !== totalFinalShards) {
              message += `+${totalBaseShards.toFixed(2)} 💎 Base Shards\n`
              message += `✨ Streak Bonus: ${(totalFinalShards - totalBaseShards).toFixed(2)} 💎\n`
              message += `= ${totalFinalShards.toFixed(2)} 💎 Total Shards\n`
            } else {
              message += `+${totalFinalShards.toFixed(2)} 💎 Shards\n`
            }
            
            if (!leveledUp) {
              message += `\nKeep up the great work!`
            } else {
              message += `\nYou're becoming unstoppable!`
            }
            
            showSuccess(message)
            setShowRewardClaimModal(false)
          } else {
            console.error('⚠️ Rewards applied but failed to clear unclaimed rewards in backend')
            showWarning('Rewards claimed successfully, but there was an issue clearing the unclaimed rewards. Please refresh the page.')
          }
        } catch (clearError) {
          console.error('❌ Error clearing unclaimed rewards:', clearError)
          showWarning('Rewards claimed successfully, but there was an issue clearing the unclaimed rewards. Please refresh the page.')
        }
      } else {
        console.error('❌ Failed to claim rewards - API call failed')
        // Dates that were already applied must not stay claimable, or a retry would award them twice
        if (claimedDates.length > 0 && user.id) {
          const remaining = rewards.activities.filter(
            activity => !claimedDates.includes(activity.activityDate || new Date().toISOString().split('T')[0])
          )
          const sum = (category?: string, field: 'xpEarned' | 'shardsEarned' = 'xpEarned') => Number(remaining
            .filter(activity => !category || activity.category === category)
            .reduce((total, activity) => total + activity[field], 0)
            .toFixed(2))
          try {
            await apiClient.put(`/user/${user.id}`, {
              sessionId,
              unclaimedRewards: remaining.length === 0 ? null : {
                activities: remaining,
                totalXP: sum(),
                totalShards: sum(undefined, 'shardsEarned'),
                categoryBreakdown: {
                  Strength: { xp: sum('Strength'), shards: sum('Strength', 'shardsEarned') },
                  Intelligence: { xp: sum('Intelligence'), shards: sum('Intelligence', 'shardsEarned') },
                  Charisma: { xp: sum('Charisma'), shards: sum('Charisma', 'shardsEarned') },
                  Discipline: { xp: sum('Discipline'), shards: sum('Discipline', 'shardsEarned') },
                },
                lastUpdated: new Date().toISOString(),
              },
            })
            await refreshUserTasks()
          } catch (clearError) {
            console.error('❌ Error removing claimed dates from unclaimed rewards:', clearError)
          }
          showError('Some rewards were claimed, but not all. Please try again for the rest.')
        } else {
          showError('Failed to claim rewards. Please try again.')
        }
      }
    } catch (error) {
      console.error('❌ Error claiming rewards:', error)
      showError('Sorry, there was an error claiming your rewards. Please try again.')
    } finally {
      setIsClaiming(false)
    }
  }

  const handleClaimIndividualReward = async (index: number) => {
    if (!user?.unclaimedRewards) return
    
    try {
      const sessionId = userDatabase.getSessionId()
      if (!sessionId) {
        showError('Session expired. Please log in again.')
        return
      }

      const rewards = user.unclaimedRewards
      const activity = rewards.activities[index]
      
      if (!activity) {
        showError('Activity not found.')
        return
      }

      // Calculate XP distribution for this single activity
      const strengthXP = activity.category === 'Strength' ? activity.xpEarned : 0
      const intelligenceXP = activity.category === 'Intelligence' ? activity.xpEarned : 0
      const charismaXP = activity.category === 'Charisma' ? activity.xpEarned : 0

      // Calculate base shards breakdown
      const baseShardsBreakdown = {
        strength: activity.category === 'Strength' ? activity.shardsEarned : 0,
        intelligence: activity.category === 'Intelligence' ? activity.shardsEarned : 0,
        charisma: activity.category === 'Charisma' ? activity.shardsEarned : 0,
        discipline: activity.category === 'Discipline' ? activity.shardsEarned : 0
      }

      // Step 1: Use the userService API to claim individual reward
      const result = await userService.claimRewards({
        sessionId,
        totalXP: activity.xpEarned,
        totalShards: activity.shardsEarned,
        strengthXP,
        intelligenceXP,
        charismaXP,
        disciplineXP: activity.category === 'Discipline' ? activity.xpEarned : 0,
        // Fallback to today's date if activityDate is missing (for backward compatibility)
        activityDate: activity.activityDate || new Date().toISOString().split('T')[0],
        baseShardsBreakdown
      })
      
      if (result.success) {
        if (!user.id) {
          console.error('❌ User ID not found')
          showError('Failed to update rewards. Please try again.')
          return
        }

        // Check if we leveled up
        const experienceMetadata = result.experienceResult?.metadata
        const leveledUp = experienceMetadata?.leveledUp
        const newLevel = experienceMetadata?.newLevel

        // Step 2: Remove the claimed activity from unclaimed rewards
        const updatedActivities = rewards.activities.filter((_, i) => i !== index)
        
        // Recalculate totals
        let newTotalXP = 0
        let newTotalShards = 0
        const newCategoryBreakdown = {
          Strength: { xp: 0, shards: 0 },
          Intelligence: { xp: 0, shards: 0 },
          Charisma: { xp: 0, shards: 0 },
          Discipline: { xp: 0, shards: 0 }
        }

        updatedActivities.forEach(act => {
          newTotalXP += act.xpEarned
          newTotalShards = Number((newTotalShards + act.shardsEarned).toFixed(2))
          newCategoryBreakdown[act.category].xp += act.xpEarned
          newCategoryBreakdown[act.category].shards = Number((newCategoryBreakdown[act.category].shards + act.shardsEarned).toFixed(2))
        })

        const updatedRewards = updatedActivities.length > 0 ? {
          activities: updatedActivities,
          totalXP: newTotalXP,
          totalShards: newTotalShards,
          categoryBreakdown: newCategoryBreakdown,
          lastUpdated: new Date().toISOString()
        } : null

        try {
          const updateResponse = await apiClient.put(`/user/${user.id}`, { 
            sessionId,
            unclaimedRewards: updatedRewards 
          })
          
          if (updateResponse.success) {
            // Step 3: Refresh user data from server to sync UI
            await refreshUserTasks()
            
            // Get base and final shards for display
            const baseShards = result.baseShards ?? activity.shardsEarned
            const finalShards = result.finalShards ?? activity.shardsEarned
            
            // Build success message
            let message = ''
            if (leveledUp) {
              message = `🎊✨ LEVEL UP! ✨🎊\n\nCongratulations! You've reached Level ${newLevel}!\n\n`
            } else {
              message = `🎉 Claimed reward!\n\n`
            }
            
            message += `+${activity.xpEarned} XP (${activity.category})\n`
            
            if (baseShards !== finalShards) {
              message += `+${baseShards.toFixed(2)} 💎 Base Shards\n`
              message += `✨ Streak Bonus: ${(finalShards - baseShards).toFixed(2)} 💎\n`
              message += `= ${finalShards.toFixed(2)} 💎 Total Shards`
            } else {
              message += `+${finalShards.toFixed(2)} 💎 Shards`
            }
            
            if (leveledUp) {
              message += `\n\nYou're becoming unstoppable!`
            }
            
            showSuccess(message)
          } else {
            console.error('⚠️ Reward claimed but failed to update unclaimed rewards in backend')
            showWarning('Reward claimed successfully, but there was an issue updating. Please refresh the page.')
          }
        } catch (updateError) {
          console.error('❌ Error updating unclaimed rewards:', updateError)
          showWarning('Reward claimed successfully, but there was an issue updating. Please refresh the page.')
        }
      } else {
        console.error('❌ Failed to claim individual reward - API call failed')
        showError('Failed to claim reward. Please try again.')
      }
    } catch (error) {
      console.error('❌ Error claiming individual reward:', error)
      showError('Sorry, there was an error claiming your reward. Please try again.')
    }
  }

  const profileData = user?.profileData

  // Calculate attribute distribution from total experience
  const calculateAttributeDistribution = () => {
    const totalExp = user?.stats?.experience || 0
    const strength = user?.stats?.strength || 0
    const intelligence = user?.stats?.intelligence || 0
    const charisma = user?.stats?.charisma || 0
    const discipline = user?.stats?.discipline || 0
    
    // If attributes don't sum to total experience, show as percentage distribution
    const attributeSum = strength + intelligence + charisma + discipline
    
    if (attributeSum === 0 || totalExp === 0) {
      return { 
        strength: 0, 
        intelligence: 0, 
        charisma: 0, 
        discipline: 0,
        total: 0,
        strengthPercent: 0,
        intelligencePercent: 0,
        charismaPercent: 0,
        disciplinePercent: 0
      }
    }
    
    return {
      strength: strength,
      intelligence: intelligence,
      charisma: charisma,
      discipline: discipline,
      total: totalExp,
      strengthPercent: (strength / totalExp * 100),
      intelligencePercent: (intelligence / totalExp * 100),
      charismaPercent: (charisma / totalExp * 100),
      disciplinePercent: (discipline / totalExp * 100)
    }
  }

  // Handle heatmap cell click
  const handleHeatmapCellClick = (date: string) => {
    setSelectedDate(date)
    setShowTaskHistoryModal(true)
  }

  // Get task history for selected date
  const getTaskHistoryForDate = (date: string | null) => {
    if (!date || !user?.taskHistory) return null
    
    const dailyTasks = user.taskHistory.dailyTasks.find(dt => dt.date === date)
    return dailyTasks || null
  }

  

  if (!user) {
    return <div>Loading user data...</div>
  }

  const userLevel = calculateLevelProgress(user.stats?.experience || 0).actualLevel
  // Discipline is earned only through Today, so it shows with the revamp (or once a user has some)
  const showDiscipline = REVAMP_ENABLED || (user.stats?.discipline ?? 0) > 0
  // The Today revamp reveals Journey and Guild only once their level is reached
  const journeyUnlocked = !REVAMP_ENABLED || userLevel >= JOURNEY_LEVEL
  const guildUnlocked = !REVAMP_ENABLED || userLevel >= GUILD_LEVEL
  const visibleTabCount = 4 + (journeyUnlocked ? 1 : 0) + (guildUnlocked ? 1 : 0)
  const shownTab: TabType = (activeTab === 'journey' && !journeyUnlocked) || (activeTab === 'guild' && !guildUnlocked)
    ? 'today'
    : activeTab

  const renderProfileTab = () => (
    <div className="tab-content">
      <div className="profile-overview">
        <p className="section-eyebrow">PERSONAL COMMAND CENTER</p>
        <h2>Progress overview</h2>
        <p>Your growth, consistency, and recent activity at a glance.</p>
      </div>
      
      <div className="profile-content">
        {profileData && (
          <div className="profile-info-section">
            <div className="profile-card">
              <h3>Personal Information</h3>
              <div className="profile-details">
                <div className="profile-item">
                  <span className="label">Player Name:</span>
                  <span className="value">{profileData.name}</span>
                </div>
                {profileData.dateOfBirth && (
                  <div className="profile-item">
                    <span className="label">Time Alive:</span>
                    <span className="value">
                      <TimeAliveCounter dateOfBirth={profileData.dateOfBirth} />
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="player-stats-section">
          <div className="stats-row">
            <div className="tour-anchor" data-tour="level-card">
              <StatCard
                icon="⚔️"
                title={`Level ${calculateLevelProgress(user?.stats?.experience || 0).actualLevel}`}
                className="level-card"
              >
                <ProgressBar
                  current={calculateLevelProgress(user?.stats?.experience || 0).current}
                  max={calculateLevelProgress(user?.stats?.experience || 0).needed}
                  percentage={calculateLevelProgress(user?.stats?.experience || 0).percentage}
                />
              </StatCard>
            </div>

            <div className="tour-anchor" data-tour="shards-card">
              <StatCard
                icon="💎"
                title="Shards"
                value={(user?.stats?.shards || 0).toFixed(2)}
              />
            </div>
          </div>

          {/* Streak Multipliers Section */}
          <div className="streak-multipliers-section" data-tour="streak-multipliers">
            <h3 className="streak-section-title">Streak multipliers</h3>
            <div className="streak-cards">
              {(() => {
                // Calculate display streaks (consecutive days with any XP) and multiplier streaks (10+ XP)
                const today = new Date().toISOString().split('T')[0]
                const displayStreaks = calculateDisplayStreaks(user?.activityHistory?.dailyActivities || [], today)
                const multiplierStreaks = calculateStreaksFromHistory(user?.activityHistory, today)
                
                return (
                  <>
                    <div className="streak-card strength-streak">
                      <div className="streak-header">
                        <span className="streak-icon">💪</span>
                        <span className="streak-category">Strength</span>
                      </div>
                      <div className="streak-info">
                        <div className="streak-count">
                          {displayStreaks.strengthStreak} day{displayStreaks.strengthStreak !== 1 ? 's' : ''}
                        </div>
                        <div className="streak-multiplier">
                          {formatMultiplier(calculateStreakMultiplier(multiplierStreaks.strengthStreak))}
                        </div>
                      </div>
                    </div>

                    <div className="streak-card intelligence-streak">
                      <div className="streak-header">
                        <span className="streak-icon">🧠</span>
                        <span className="streak-category">Intelligence</span>
                      </div>
                      <div className="streak-info">
                        <div className="streak-count">
                          {displayStreaks.intelligenceStreak} day{displayStreaks.intelligenceStreak !== 1 ? 's' : ''}
                        </div>
                        <div className="streak-multiplier">
                          {formatMultiplier(calculateStreakMultiplier(multiplierStreaks.intelligenceStreak))}
                        </div>
                      </div>
                    </div>

                    <div className="streak-card charisma-streak">
                      <div className="streak-header">
                        <span className="streak-icon">✨</span>
                        <span className="streak-category">Charisma</span>
                      </div>
                      <div className="streak-info">
                        <div className="streak-count">
                          {displayStreaks.charismaStreak} day{displayStreaks.charismaStreak !== 1 ? 's' : ''}
                        </div>
                        <div className="streak-multiplier">
                          {formatMultiplier(calculateStreakMultiplier(multiplierStreaks.charismaStreak))}
                        </div>
                      </div>
                    </div>

                    {showDiscipline && (
                      <div className="streak-card discipline-streak">
                        <div className="streak-header">
                          <span className="streak-icon">🎯</span>
                          <span className="streak-category">Discipline</span>
                        </div>
                        <div className="streak-info">
                          <div className="streak-count">
                            {displayStreaks.disciplineStreak} day{displayStreaks.disciplineStreak !== 1 ? 's' : ''}
                          </div>
                          <div className="streak-multiplier">
                            {formatMultiplier(calculateStreakMultiplier(multiplierStreaks.disciplineStreak))}
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )
              })()}
            </div>
            <p className="streak-description">
              Streak shows consecutive days with any activity. Multipliers require 10+ XP daily{showDiscipline ? ` (${DISCIPLINE_STREAK_MIN_XP}+ for Discipline)` : ''} and use soft decay. 
              {user?.activityHistory?.streakCache && 
                ` Multipliers cached: ${new Date(user.activityHistory.streakCache.asOfDate).toLocaleDateString()}`
              }
            </p>
          </div>
        </div>

        <div className="experience-section">
          <div className="experience-card" data-tour="ring-chart">
            <h3>Experience Distribution</h3>
            {(() => {
              const distribution = calculateAttributeDistribution()
              const { strength, intelligence, charisma, discipline, total } = distribution
              
              if (total === 0) {
                return (
                  <div className="no-experience">
                    <span>No experience earned yet</span>
                  </div>
                )
              }

              // Calculate angles for the ring segments
              const strengthAngle = (strength / total) * 360
              const intelligenceAngle = (intelligence / total) * 360
              const charismaAngle = (charisma / total) * 360

              // Responsive sizing based on window width
              const getResponsiveRadius = () => {
                if (windowWidth < 480) return 55  // Extra small mobile
                if (windowWidth < 768) return 60  // Mobile
                return 70  // Tablet and desktop
              }
              
              const getResponsiveStrokeWidth = () => {
                if (windowWidth < 480) return 14  // Extra small mobile
                if (windowWidth < 768) return 16  // Mobile
                return 18  // Tablet and desktop
              }

              const radius = getResponsiveRadius()
              const strokeWidth = getResponsiveStrokeWidth()
              const normalizedRadius = radius - strokeWidth * 0.5
              const circumference = normalizedRadius * 2 * Math.PI

              // Calculate stroke dash arrays for each segment
              const strengthDash = (strengthAngle / 360) * circumference
              const intelligenceDash = (intelligenceAngle / 360) * circumference
              const charismaDash = (charismaAngle / 360) * circumference
              const disciplineDash = (discipline / total) * circumference

              return (
                <div className="experience-content">
                  <div className="ring-chart-wrapper">
                    <svg height={radius * 2} width={radius * 2}>
                      {/* Background circle */}
                      <circle
                        cx={radius}
                        cy={radius}
                        r={normalizedRadius}
                        stroke="rgba(148, 163, 184, 0.2)"
                        strokeWidth={strokeWidth}
                        fill="transparent"
                      />
                      
                      {/* Strength segment */}
                      <circle
                        cx={radius}
                        cy={radius}
                        r={normalizedRadius}
                        stroke="#ef4444"
                        strokeWidth={strokeWidth}
                        fill="transparent"
                        strokeDasharray={`${strengthDash} ${circumference}`}
                        strokeDashoffset={0}
                        transform={`rotate(-90 ${radius} ${radius})`}
                        className="strength-segment"
                      />
                      
                      {/* Intelligence segment */}
                      <circle
                        cx={radius}
                        cy={radius}
                        r={normalizedRadius}
                        stroke="#3b82f6"
                        strokeWidth={strokeWidth}
                        fill="transparent"
                        strokeDasharray={`${intelligenceDash} ${circumference}`}
                        strokeDashoffset={-strengthDash}
                        transform={`rotate(-90 ${radius} ${radius})`}
                        className="intelligence-segment"
                      />
                      
                      {/* Charisma segment */}
                      <circle
                        cx={radius}
                        cy={radius}
                        r={normalizedRadius}
                        stroke="#8b5cf6"
                        strokeWidth={strokeWidth}
                        fill="transparent"
                        strokeDasharray={`${charismaDash} ${circumference}`}
                        strokeDashoffset={-(strengthDash + intelligenceDash)}
                        transform={`rotate(-90 ${radius} ${radius})`}
                        className="charisma-segment"
                      />

                      {discipline > 0 && (
                        <circle
                          cx={radius}
                          cy={radius}
                          r={normalizedRadius}
                          stroke="#d97706"
                          strokeWidth={strokeWidth}
                          fill="transparent"
                          strokeDasharray={`${disciplineDash} ${circumference}`}
                          strokeDashoffset={-(strengthDash + intelligenceDash + charismaDash)}
                          transform={`rotate(-90 ${radius} ${radius})`}
                          className="discipline-segment"
                        />
                      )}
                    </svg>
                    
                    <div className="ring-center-text">
                      <div className="total-exp">{total}</div>
                      <div className="exp-label">Total XP</div>
                    </div>
                  </div>
                  
                  <div className="experience-legend">
                    <div className="legend-row">
                      <div className="legend-color strength-color"></div>
                      <span className="legend-label">💪 Strength</span>
                      <span className="legend-stats">{strength} XP ({distribution.strengthPercent.toFixed(1)}%)</span>
                    </div>
                    <div className="legend-row">
                      <div className="legend-color intelligence-color"></div>
                      <span className="legend-label">🧠 Intelligence</span>
                      <span className="legend-stats">{intelligence} XP ({distribution.intelligencePercent.toFixed(1)}%)</span>
                    </div>
                    <div className="legend-row">
                      <div className="legend-color charisma-color"></div>
                      <span className="legend-label">✨ Charisma</span>
                      <span className="legend-stats">{charisma} XP ({distribution.charismaPercent.toFixed(1)}%)</span>
                    </div>
                    {showDiscipline && (
                      <div className="legend-row">
                        <div className="legend-color discipline-color"></div>
                        <span className="legend-label">🎯 Discipline</span>
                        <span className="legend-stats">{discipline} XP ({distribution.disciplinePercent.toFixed(1)}%)</span>
                      </div>
                    )}
                  </div>
                </div>
              )
            })()}
          </div>
        </div>

        {/* Activity Heatmap Section */}
        <div className="heatmap-section" data-tour="activity-heatmap">
          <ActivityHeatmap
            activityHistory={user?.activityHistory}
            onCellClick={handleHeatmapCellClick}
            showDiscipline={showDiscipline}
          />
        </div>
      </div>
    </div>
  )

  const renderTasksTab = () => {
    // Check if we have generated tasks
    const hasUserTasks = hasGeneratedTasks(user?.generatedTasks)
    
    if (isLoadingTasks) {
      return (
        <div className="tab-content">
          <div className="tasks-header">
            <h2>Tasks</h2>
            <p>Loading your personalized tasks...</p>
          </div>
          <div className="loading-tasks">⏳ Thinking...</div>
        </div>
      )
    }

    if (!hasUserTasks) {
      return (
        <div className="tab-content">
          <div className="tasks-header">
            <h2>Tasks</h2>
            <p>Complete tasks to earn experience and shards</p>
          </div>
          
          <div className="no-tasks-message">
            <div className="no-tasks-content">
              <h3>No tasks generated yet</h3>
              <p>Complete your profile and goals setup to get personalized daily tasks!</p>
              <button 
                onClick={() => refreshUserTasks()}
                className="refresh-tasks-btn"
                disabled={isLoadingTasks}
              >
                {isLoadingTasks ? (
                  <>
                    <span className="loading-spinner"></span>
                    Thinking...
                  </>
                ) : (
                  <>Refresh tasks</>
                )}
              </button>
            </div>
          </div>
        </div>
      )
    }

    // Convert generated tasks to mappable format
    const mappedTasks = mapGeneratedTasksToTaskItems(user.generatedTasks!)
    const groupedTasks = groupMappedTasksByCategory(mappedTasks)

    return (
      <div className="tab-content">
        <div className="tasks-header" data-tour="tasks-tab">
          <div className="tasks-header-content">
            <h2>Tasks</h2>
            <p>Focused actions generated from your goals. Complete the work, then log what actually happened.</p>
          </div>
          <div className="tasks-header-actions">
            <button
              className="daily-activity-btn-header"
              onClick={() => setShowDailyInput(true)}
              data-tour="log-activity-btn"
            >
              <span className="btn-text">Log Daily Activities</span>
            </button>
            <button
              onClick={() => {
                setEditingTask(null)
                setShowTaskModal(true)
              }}
              className="add-task-btn"
            >
              Add task
            </button>
          </div>
        </div>
        
        <div className="tasks-grid">
          {/* Strength Tasks */}
          {groupedTasks.Strength.length > 0 && (
            <div className="task-section">
              <h3>Strength tasks</h3>
              <div className="task-list">
                {groupedTasks.Strength.map((task: MappedTaskItem) => (
                  <TaskItem
                    key={task.id}
                    icon={task.icon}
                    description={task.originalTask.title ? `${task.originalTask.title}: ${task.description}` : task.description}
                    category={task.category + (task.originalTask.title ? ' ✨' : '')}
                    xpReward={task.xpReward}
                    shardReward={task.shardReward}
                    durationMinutes={task.durationMinutes}
                    taskId={task.originalTask.id}
                    taskCategory={task.taskCategory}
                    onEdit={handleEditTask}
                    onDelete={handleDeleteTask}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Intelligence Tasks */}
          {groupedTasks.Intelligence.length > 0 && (
            <div className="task-section">
              <h3>Intelligence tasks</h3>
              <div className="task-list">
                {groupedTasks.Intelligence.map((task: MappedTaskItem) => (
                  <TaskItem
                    key={task.id}
                    icon={task.icon}
                    description={task.originalTask.title ? `${task.originalTask.title}: ${task.description}` : task.description}
                    category={task.category + (task.originalTask.title ? ' ✨' : '')}
                    xpReward={task.xpReward}
                    shardReward={task.shardReward}
                    durationMinutes={task.durationMinutes}
                    taskId={task.originalTask.id}
                    taskCategory={task.taskCategory}
                    onEdit={handleEditTask}
                    onDelete={handleDeleteTask}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Charisma Tasks */}
          {groupedTasks.Charisma.length > 0 && (
            <div className="task-section">
              <h3>Charisma tasks</h3>
              <div className="task-list">
                {groupedTasks.Charisma.map((task: MappedTaskItem) => (
                  <TaskItem
                    key={task.id}
                    icon={task.icon}
                    description={task.originalTask.title ? `${task.originalTask.title}: ${task.description}` : task.description}
                    category={task.category + (task.originalTask.title ? ' ✨' : '')}
                    xpReward={task.xpReward}
                    shardReward={task.shardReward}
                    durationMinutes={task.durationMinutes}
                    taskId={task.originalTask.id}
                    taskCategory={task.taskCategory}
                    onEdit={handleEditTask}
                    onDelete={handleDeleteTask}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
        
        <DailyActivityModal
          isOpen={showDailyInput}
          onClose={() => setShowDailyInput(false)}
          dailyActivity={dailyActivity}
          setDailyActivity={setDailyActivity}
          isAnalyzing={isAnalyzing}
          onAnalyze={analyzeDailyActivity}
        />

        {/* Unified Task Modal (for both add and edit) */}
        <TaskModal
          isOpen={showTaskModal}
          onClose={() => {
            setShowTaskModal(false)
            setEditingTask(null)
          }}
          onSave={handleSaveTask}
          taskData={editingTask}
        />
      </div>
    )
  }

  const renderShopTab = () => {
    const userShopItems = getShopItems()

    return (
      <div className="tab-content">
        <div className="shop-header" data-tour="shop-tab">
          <div className="shop-header-content">
            <h2>Shop</h2>
            <p>A deliberate reward list funded by the consistency you build.</p>
          </div>
          <div className="shop-header-actions">
            <div className="currency-display">
              <span className="currency-amount">{(user?.stats?.shards || 0).toFixed(2)} 💎 Shards</span>
            </div>
            <button 
              onClick={() => setShowShopItemModal(true)}
              className="add-task-btn"
            >
              Add item
            </button>
          </div>
        </div>
        
        <div className="shop-grid">
          {/* User's Custom Items */}
          {userShopItems.length > 0 ? (
            <div className="shop-section">
              <h3>My wishlist</h3>
              <div className="shop-items">
                {userShopItems.map((item) => (
                  <ShopItem
                    key={item.id}
                    id={item.id}
                    image={item.image || '🎁'}
                    title={item.title}
                    description={item.description || 'Custom reward'}
                    price={item.price}
                    userShards={user?.stats?.shards || 0}
                    isUserItem={true}
                    sourceUrl={item.sourceUrl}
                    sourceName={item.sourceName}
                    currency={item.currency}
                    livePrice={item.livePrice}
                    priceFetchedAt={item.priceFetchedAt}
                    priceSource={item.priceSource}
                    onRefreshPrice={item.sourceUrl ? () => handleRefreshLinkedItem(item.id) : undefined}
                    onBuy={(confirmedPrice) => handleBuyShopItem(item.id, item.title, confirmedPrice, item.description, item.image, item.isConsumable, item.isKeyItem, item.allowMultiplePurchases)}
                    onDelete={() => handleDeleteShopItem(item.id)}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="no-tasks-message">
              <div className="no-tasks-content">
                <h3>Your wishlist is empty</h3>
                <p>Add a deliberate reward manually or paste a product link to get started.</p>
              </div>
            </div>
          )}
        </div>

        {/* Shop Item Modal */}
        <ShopItemModal
          isOpen={showShopItemModal}
          onClose={() => setShowShopItemModal(false)}
          onSave={handleAddShopItem}
        />
      </div>
    )
  }

  const renderInventoryTab = () => {
    const inventoryItems = user?.inventory || []
    
    // Separate items into key items and consumables
    const keyItems = inventoryItems.filter(item => item.isKeyItem)
    const consumables = inventoryItems.filter(item => item.isConsumable)
    const regularItems = inventoryItems.filter(item => !item.isKeyItem && !item.isConsumable)

    const handleUseItem = async (itemId: string, itemTitle: string) => {
      const confirmed = await showConfirm(
        `Are you sure you want to use "${itemTitle}"?\n\nThis item will be consumed and removed from your inventory.`,
        'Use',
        'Cancel'
      )
      
      if (confirmed) {
        const success = await useInventoryItem(itemId)
        if (success) {
          showSuccess(`You used "${itemTitle}"!`)
        } else {
          showError('Failed to use item. Please try again.')
        }
      }
    }

    return (
      <div className="tab-content">
        <div className="shop-header">
          <div className="shop-header-content">
            <h2>Inventory</h2>
            <p>Your purchased items</p>
          </div>
        </div>
        
        {inventoryItems.length === 0 ? (
          <div className="no-tasks-message">
            <div className="no-tasks-content">
              <h3>🎒 Your Inventory is Empty</h3>
              <p>Purchase items from the shop to see them here!</p>
            </div>
          </div>
        ) : (
          <div className="shop-grid">
            {/* Key Items Section */}
            {keyItems.length > 0 && (
              <div className="shop-section">
                <h3>🔑 Key Items</h3>
                <div className="shop-items">
                  {keyItems.map((item) => (
                    <div key={item.id} className="shop-item">
                      <div className="item-image">{item.image || '🎁'}</div>
                      <div className="item-info">
                        <h4>{item.title}</h4>
                        <p>{item.description || 'Key item'}</p>
                        <div className="item-price">Owned: {item.count}x</div>
                      </div>
                      <div className="shop-item-actions">
                        <span className="item-badge key-item-badge">Key Item</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Consumable Items Section */}
            {consumables.length > 0 && (
              <div className="shop-section">
                <h3>⚡ Consumables</h3>
                <div className="shop-items">
                  {consumables.map((item) => (
                    <div key={item.id} className="shop-item">
                      <div className="item-image">{item.image || '🎁'}</div>
                      <div className="item-info">
                        <h4>{item.title}</h4>
                        <p>{item.description || 'Consumable item'}</p>
                        <div className="item-price">Owned: {item.count}x</div>
                      </div>
                      <div className="shop-item-actions">
                        <button 
                          className="buy-button" 
                          onClick={() => handleUseItem(item.id, item.title)}
                          title={`Use ${item.title}`}
                        >
                          Use
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Regular Items Section */}
            {regularItems.length > 0 && (
              <div className="shop-section">
                <h3>📦 Regular Items</h3>
                <div className="shop-items">
                  {regularItems.map((item) => (
                    <div key={item.id} className="shop-item">
                      <div className="item-image">{item.image || '🎁'}</div>
                      <div className="item-info">
                        <h4>{item.title}</h4>
                        <p>{item.description || 'Purchased item'}</p>
                        <div className="item-price">Owned: {item.count}x</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  const renderTabContent = () => {
    switch (shownTab) {
      case 'today':
        return (
          <TodayHub
            user={user}
            sessionId={userDatabase.getSessionId()}
            bubblesEnabled={!showTour && !!user.catalog}
            onRewardsChanged={refreshUserTasks}
            unlockedTabs={{ journey: journeyUnlocked, guild: guildUnlocked }}
          />
        )
      case 'profile':
        return renderProfileTab()
      case 'tasks':
        return renderTasksTab()
      case 'inventory':
        return renderInventoryTab()
      case 'shop':
        return renderShopTab()
      case 'journey':
        return (
          <JourneyHub
            user={user}
            socialCounts={{
              followers: communityState.followers.length,
              following: communityState.following.length,
              partyMembers: communityState.party?.members.length || 0,
            }}
          />
        )
      case 'guild':
        if (userLevel < 10) {
          return (
            <div className="tab-content progression-hub" data-tour="guild-hub">
              <div className="feature-lock guild-feature-lock" role="status">
                <span className="feature-lock-icon" aria-hidden="true">🔒</span>
                <div>
                  <p className="progression-kicker">GUILD LOCKED</p>
                  <h2>Reach Level 10 to unlock Guilds</h2>
                  <p>
                    You are Level {userLevel}. Keep completing real-world quests
                    to unlock followers, accountability partners, and parties.
                  </p>
                  <strong>
                    {10 - userLevel} level{10 - userLevel === 1 ? '' : 's'} to go
                  </strong>
                </div>
              </div>
            </div>
          )
        }
        return (
          <CommunityHub
            currentUserId={user.id}
            sessionId={userDatabase.getSessionId()}
            communityState={communityState}
            onStateChange={handleCommunityStateChange}
          />
        )
      default:
        return renderProfileTab()
    }
  }

  // Rewards calibration intake — block dashboard until the user has a personal catalog.
  // The overlay sits above everything; refreshUser fetches the updated user (now with catalog)
  // and the overlay unmounts naturally.
  const showIntake = !!user && !user.catalog

  return (
    <div className="dashboard-container">
      {showIntake && <IntakeCalibration onComplete={refreshUser} />}
      <div className="dashboard-header" data-tour="header-greeting">
        <div className="dashboard-logo">
          <h1>GAMIF.AI</h1>
          <div className="subtitle">Life Operating System</div>
        </div>
        <div className="user-info">
          <button
            className={`unclaimed-rewards-button ${user?.unclaimedRewards && user.unclaimedRewards.activities.length > 0 ? 'has-rewards' : ''}`}
            onClick={() => setShowRewardClaimModal(true)}
            data-tour="unclaimed-rewards"
            aria-label={`Unclaimed Rewards, ${user?.unclaimedRewards?.activities.length || 0} pending`}
            title="Unclaimed Rewards"
          >
            <span className="reward-icon"><SystemIcon name="rewards" size={17} /></span>
            <span className="reward-text">Unclaimed Rewards</span>
            {user?.unclaimedRewards && user.unclaimedRewards.activities.length > 0 && (
              <span className="reward-badge">{user.unclaimedRewards.activities.length}</span>
            )}
          </button>
          {(userLevel >= 10 || communityState.receivedFollowRequests.length > 0) && (
            <button
              type="button"
              className={`guild-notification-button ${communityState.receivedFollowRequests.length ? 'has-notifications' : ''}`}
              onClick={() => setShowFollowRequests(true)}
              aria-label={`Guild notifications, ${communityState.receivedFollowRequests.length} pending`}
              title="Guild notifications"
            >
              <span aria-hidden="true"><SystemIcon name="notifications" size={17} /></span>
              {communityState.receivedFollowRequests.length > 0 && (
                <span className="guild-notification-count">
                  {communityState.receivedFollowRequests.length}
                </span>
              )}
            </button>
          )}
          <AccountMenu
            name={profileData?.name || user.username}
            username={user.username}
            onFeedback={() => setShowFeedback(true)}
            onReplayTour={relaunchTour}
            onShowTips={REVAMP_ENABLED ? showTodayTips : undefined}
            onLogout={handleLogout}
          />
        </div>
      </div>
      
      <div className="dashboard-navigation">
        <div
          className={REVAMP_ENABLED ? 'nav-tabs nav-tabs--counted' : 'nav-tabs'}
          data-tour="tab-nav"
          style={REVAMP_ENABLED ? ({ '--nav-count': visibleTabCount } as React.CSSProperties) : undefined}
        >
          {REVAMP_ENABLED && (
            <button
              className={`nav-tab ${activeTab === 'today' ? 'active' : ''}`}
              onClick={() => setActiveTab('today')}
            >
              <span className="tab-icon"><SystemIcon name="today" /></span>
              Today
            </button>
          )}
          <button 
            className={`nav-tab ${activeTab === 'profile' ? 'active' : ''}`}
            onClick={() => setActiveTab('profile')}
          >
            <span className="tab-icon"><SystemIcon name="profile" /></span>
            Profile
          </button>
          {/* Today replaces AI tasks in the revamp */}
          {!REVAMP_ENABLED && (
            <button 
              className={`nav-tab ${activeTab === 'tasks' ? 'active' : ''}`}
              onClick={() => setActiveTab('tasks')}
            >
              <span className="tab-icon"><SystemIcon name="tasks" /></span>
              Tasks
            </button>
          )}
          <button 
            className={`nav-tab ${activeTab === 'inventory' ? 'active' : ''}`}
            onClick={() => setActiveTab('inventory')}
          >
            <span className="tab-icon"><SystemIcon name="inventory" /></span>
            Inventory
          </button>
          <button 
            className={`nav-tab ${activeTab === 'shop' ? 'active' : ''}`}
            onClick={() => setActiveTab('shop')}
          >
            <span className="tab-icon"><SystemIcon name="shop" /></span>
            Shop
          </button>
          {journeyUnlocked && (
            <button
              className={`nav-tab ${activeTab === 'journey' ? 'active' : ''}`}
              onClick={() => setActiveTab('journey')}
              data-bubble="tab-journey"
            >
              <span className="tab-icon"><SystemIcon name="journey" /></span>
              Journey
            </button>
          )}
          {guildUnlocked && (
            <button
              className={`nav-tab ${activeTab === 'guild' ? 'active' : ''}`}
              onClick={() => setActiveTab('guild')}
              aria-label={`Guild${userLevel < GUILD_LEVEL ? `, unlocks at Level ${GUILD_LEVEL}` : ''}`}
              data-bubble="tab-guild"
            >
              <span className="tab-icon">
                <SystemIcon name="guild" />
              </span>
              Guild
            </button>
          )}
        </div>
      </div>
      
      <div className="dashboard-content">
        {renderTabContent()}
      </div>

      {/* Reward Claim Modal */}
      <RewardClaimModal
        isOpen={showRewardClaimModal}
        onClose={() => setShowRewardClaimModal(false)}
        unclaimedRewards={user?.unclaimedRewards || null}
        onClaimRewards={handleClaimRewards}
        onClaimIndividualReward={handleClaimIndividualReward}
        isClaiming={isClaiming}
      />

      {/* Task History Modal */}
      <TaskHistoryModal
        isOpen={showTaskHistoryModal}
        onClose={() => {
          setShowTaskHistoryModal(false)
          setSelectedDate(null)
        }}
        date={selectedDate}
        taskHistory={getTaskHistoryForDate(selectedDate)}
      />

      {/* First-time onboarding tour, after the rewards calibration so it highlights the real dashboard */}
      <OnboardingTour
        isOpen={showTour && !showIntake}
        steps={tourStepsFor(REVAMP_ENABLED, { journey: journeyUnlocked, guild: guildUnlocked })}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onComplete={() => closeTour(true)}
        onSkip={() => closeTour(true)}
      />

      {/* DOB capture for users created before this field existed */}
      <DateOfBirthModal
        isOpen={!!profileData?.name && !profileData?.dateOfBirth}
        existingName={profileData?.name || ''}
      />

      <FeedbackModal
        isOpen={showFeedback}
        sessionId={userDatabase.getSessionId()}
        onClose={closeFeedback}
        onSubmitted={showSuccess}
      />

      {REVAMP_ENABLED && !showTour && !showIntake && (
        <QuickFeedback userId={user.id} sessionId={userDatabase.getSessionId()} screen={TAB_NAMES[shownTab]} />
      )}

      <FollowRequestsModal
        isOpen={showFollowRequests}
        sessionId={userDatabase.getSessionId()}
        requests={communityState.receivedFollowRequests}
        onClose={closeFollowRequests}
        onUpdated={handleCommunityStateChange}
      />
    </div>
  )
}

export default Dashboard
