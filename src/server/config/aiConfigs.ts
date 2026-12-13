/**
 * AI Prompt Configuration
 * 
 * This file defines the mapping between different AI use cases and their corresponding:
 * - Prompt files
 * - Model selections
 * - Generation parameters
 * - Azure OpenAI deployment configurations
 */

// Azure OpenAI configuration
export const AZURE_OPENAI_CONFIG = {
  endpoint: "https://gamifai-resource.cognitiveservices.azure.com/"
} as const;

export const AIPromptType = {
  TASK_GENERATION: 'task-generation',
  /** @deprecated Replaced by ACTIVITY_EXTRACTION in milestone 1C. Kept for legacy callers only. */
  ACTIVITY_ANALYSIS: 'activity-analysis',
  INTAKE_QUESTION_GENERATION: 'intake-question-generation',
  INTAKE_EXTRACTION: 'intake-extraction',
  ACTIVITY_EXTRACTION: 'activity-extraction',
  ACTIVITY_VALUATION: 'activity-valuation',
  REVAMP_COACH: 'revamp-coach',
  REVAMP_GOAL_SETUP: 'revamp-goal-setup',
} as const;

export type AIPromptType = typeof AIPromptType[keyof typeof AIPromptType];

export type ReasoningEffort = 'low' | 'medium' | 'high';

export interface AIDeploymentProfile {
  /** Azure OpenAI deployment name */
  deployment: string;
  /** Azure OpenAI API version */
  apiVersion: string;
  /** Model behind the deployment (used in logs; keep in sync with Azure) */
  modelName: string;
  /**
   * Reasoning models (GPT-5 and later) reject temperature/top_p and `max_tokens`, and their
   * hidden reasoning tokens count against `max_completion_tokens`.
   */
  reasoning: boolean;
}

/**
 * Deployments are named by role, so the model behind a role can be swapped in Azure
 * without code changes. Update `modelName`/`reasoning` here when the model family changes.
 */
export const AI_DEPLOYMENTS = {
  /** Judgment work where reward accuracy depends on reasoning */
  brain: { deployment: 'gamif-brain', apiVersion: '2025-04-01-preview', modelName: 'gpt-6-sol', reasoning: true },
  /** High-volume, structured work where deep reasoning isn't load-bearing */
  fast: { deployment: 'gamif-fast', apiVersion: '2025-04-01-preview', modelName: 'gpt-6-luna', reasoning: true },
} as const satisfies Record<string, AIDeploymentProfile>;

export interface AIPromptConfig {
  /** Name of the prompt file (without path) in src/server/prompts/ */
  promptFile: string;
  /** Deployment profile (see AI_DEPLOYMENTS) */
  model: AIDeploymentProfile;
  /** Temperature (0-2). Ignored by reasoning models, which only support the default. */
  temperature?: number;
  /** Maximum visible output tokens (reasoning models get extra headroom for hidden reasoning) */
  maxTokens?: number;
  /** Reasoning depth for reasoning models; higher is slower and costlier */
  reasoningEffort?: ReasoningEffort;
  /** Enable JSON response format */
  responseFormat?: 'json' | 'text';
}

/**
 * Configuration mapping for each AI prompt type
 * 
 * To add a new use case:
 * 1. Add enum value to AIPromptType
 * 2. Create a .prompt.md file in src/server/prompts/
 * 3. Add configuration here with a deployment profile and generation settings
 */
export const AI_CONFIGS: Record<AIPromptType, AIPromptConfig> = {
  [AIPromptType.TASK_GENERATION]: {
    promptFile: 'task-generation.prompt.md',
    model: AI_DEPLOYMENTS.fast,
    temperature: 1,
    maxTokens: 4096,
    reasoningEffort: 'low'
  },
  [AIPromptType.ACTIVITY_ANALYSIS]: {
    promptFile: 'activity-analysis.prompt.md',
    model: AI_DEPLOYMENTS.brain,
    temperature: 0.2,
    maxTokens: 2048,
    reasoningEffort: 'low',
    responseFormat: 'json'
  },
  [AIPromptType.INTAKE_QUESTION_GENERATION]: {
    promptFile: 'intake-question-generation.prompt.md',
    model: AI_DEPLOYMENTS.fast,
    temperature: 0.3,
    maxTokens: 3072,
    reasoningEffort: 'low',
    responseFormat: 'json'
  },
  [AIPromptType.INTAKE_EXTRACTION]: {
    promptFile: 'intake-extraction.prompt.md',
    model: AI_DEPLOYMENTS.brain,
    temperature: 0,
    maxTokens: 3072,
    reasoningEffort: 'medium',
    responseFormat: 'json'
  },
  [AIPromptType.ACTIVITY_EXTRACTION]: {
    promptFile: 'activity-extraction.prompt.md',
    model: AI_DEPLOYMENTS.brain,
    temperature: 0,
    maxTokens: 2048,
    // 'low' matched 'medium' on sample logs at about two-thirds of the latency; this runs on every log
    reasoningEffort: 'low',
    responseFormat: 'json'
  },
  [AIPromptType.ACTIVITY_VALUATION]: {
    promptFile: 'activity-valuation.prompt.md',
    model: AI_DEPLOYMENTS.brain,
    temperature: 0,
    maxTokens: 1024,
    reasoningEffort: 'low',
    responseFormat: 'json'
  },
  // Today (reward engine revamp): reads free text into parts; fixed code scores them
  [AIPromptType.REVAMP_COACH]: {
    promptFile: 'revamp-coach.prompt.md',
    model: AI_DEPLOYMENTS.brain,
    temperature: 0,
    maxTokens: 2048,
    reasoningEffort: 'low',
    responseFormat: 'json'
  },
  [AIPromptType.REVAMP_GOAL_SETUP]: {
    promptFile: 'revamp-goal-setup.prompt.md',
    model: AI_DEPLOYMENTS.brain,
    temperature: 0.3,
    maxTokens: 2048,
    reasoningEffort: 'low',
    responseFormat: 'json'
  },
};
