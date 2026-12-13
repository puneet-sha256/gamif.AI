import type { User, CatalogVote } from './user.types'
import type { CatalogRow } from './catalog.types'

// API Request Types
export interface RegisterRequest {
  username: string;
  email: string;
  password: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface SendOtpRequest {
  username: string;
  email: string;
  password: string;
}

export interface VerifyOtpRequest {
  email: string;
  otp: string;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  email: string;
  otp: string;
  newPassword: string;
}

export interface LogoutRequest {
  sessionId?: string;
}

export interface ExperienceUpdateRequest {
  sessionId: string;
  strengthDelta?: number;
  intelligenceDelta?: number;
  charismaDelta?: number;
  disciplineDelta?: number;
  activityDate?: string; // Optional activity date (YYYY-MM-DD) for activity history
}

export interface ShardsUpdateRequest {
  sessionId: string;
  shardsDelta: number; // Can be positive (add) or negative (subtract)
  reason?: string; // Optional reason for the change (e.g., "Task completion", "Shop purchase")
}

export interface UpdateProfileRequest {
  sessionId: string;
  profile: {
    name?: string;
    dateOfBirth?: string;
  };
}

export interface UpdateGoalsRequest {
  sessionId: string;
  goals: string[];
}

export interface UpdateTaskRequest {
  sessionId: string;
  taskId: string;
  category: 'Strength' | 'Intelligence' | 'Charisma';
  updates: {
    title?: string;
    description?: string;
    expected_duration_minutes?: number;
    xp?: number;
    shards?: number;
  };
}

export interface DeleteTaskRequest {
  sessionId: string;
  taskId: string;
  category: 'Strength' | 'Intelligence' | 'Charisma';
}

export interface AddTaskRequest {
  sessionId: string;
  title: string; // User-provided title for the task
  description: string;
  category: 'Strength' | 'Intelligence' | 'Charisma';
  expected_duration_minutes?: number;
  xp: number;
  shards: number;
}

export interface AnalyzeDailyActivityRequest {
  sessionId: string;
  dailyActivity: string; // User's description of what they did today
  activityDate?: string; // Date of the activity (YYYY-MM-DD)
  currentTasks?: {
    Strength?: Array<{
      id: string;
      title?: string;
      description: string;
      category: string;
      expected_duration_minutes?: number;
      xp: number;
      shards: number
    }>;
    Intelligence?: Array<{
      id: string;
      title?: string;
      description: string;
      category: string;
      expected_duration_minutes?: number;
      xp: number;
      shards: number
    }>;
    Charisma?: Array<{
      id: string;
      title?: string;
      description: string;
      category: string;
      expected_duration_minutes?: number;
      xp: number;
      shards: number
    }>;
  };
}

// API Response Types
export interface ApiSuccessResponse<T = any> {
  success: true;
  message?: string;
  user?: T;
  sessionId?: string;
  changes?: any;
  data?: T;
  metadata?: any;
}

export interface ApiErrorResponse {
  success: false;
  message: string;
  code?: string;
}

export type ApiResponse<T = any> = ApiSuccessResponse<T> | ApiErrorResponse;

// Authentication response specifically
export interface AuthResponse {
  success: boolean
  message: string
  user?: Omit<User, 'passwordHash'>
  sessionId?: string
}

// Generic success/error response
export interface BaseResponse {
  success: boolean
  message: string
}

// Health Check Response
export interface HealthResponse {
  success: true;
  message: string;
  timestamp: string;
}

// Experience Update Response
export interface ExperienceUpdateResponse extends ApiSuccessResponse {
  changes: {
    strengthChange: number;
    intelligenceChange: number;
    charismaChange: number;
    totalExperienceChange: number;
  };
}

// Shards Update Response
export interface ShardsUpdateResponse extends ApiSuccessResponse {
  changes: {
    shardsChange: number;
    newShardsBalance: number;
    reason?: string;
  };
}

// Daily Activity Analysis Response
export interface ActivityMatch {
  name: string; // Activity name from user update
  match_type: 'exact' | 'similar' | 'goal-aligned' | 'unrelated';
  matched_task: string | null; // Task title if exact/similar match
  category: 'Strength' | 'Intelligence' | 'Charisma'; // Activity category
  goal_link: string | null; // Goal description if goal-aligned
  similarity_score: number | null; // 0.0-1.0 for similar matches
  alignment_factor: number | null; // 0.4-0.8 for goal-aligned activities
  effort_ratio: number; // 0.0-5.0
  notes: string; // Brief reasoning
}

export interface ActivityReward {
  activityName: string;
  matchType: string;
  category: string;
  matchedTask?: string;
  goalLink?: string;
  effortRatio: number;
  xpEarned: number;
  shardsEarned: number;
  calculationNotes: string;
}

export interface SkippedActivity {
  activityName: string;
  category: string;
  reason: string;
  notes: string;
}

export interface RewardCalculationResult {
  totalXP: number;
  totalShards: number;
  categoryBreakdown: {
    Strength: { xp: number; shards: number };
    Intelligence: { xp: number; shards: number };
    Charisma: { xp: number; shards: number };
  };
  activityRewards: ActivityReward[];
  skippedActivities: SkippedActivity[];
  processedCount: number;
  skippedCount: number;
}

export interface AnalyzeDailyActivityResponse extends ApiSuccessResponse {
  data: {
    matches: ActivityMatch[]; // Structured activity matches
    rewards: RewardCalculationResult | null; // Calculated rewards
    rawResponse: string; // The raw AI response for debugging
    processingTime?: number;
  };
}

// ─── Catalog feedback (Milestone 1D) ───────────────────────────────────────

export interface SubmitFeedbackRequest {
  sessionId: string;
  signature: string;  // tag|category|modifier of the row to nudge
  vote: CatalogVote;  // 'up' | 'over' | 'under'
}

export interface SubmitFeedbackResponse extends ApiSuccessResponse {
  data: {
    row: CatalogRow;  // updated catalog row
  };
}