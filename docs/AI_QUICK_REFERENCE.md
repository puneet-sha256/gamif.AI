# Quick Reference: AI Prompt Management

## Change a Prompt
1. Edit file in `src/server/prompts/*.prompt.md`
2. That's it! No code changes needed.

## Add New AI Feature

### 1. Create Prompt File
`src/server/prompts/my-feature.prompt.md`

### 2. Add to Config
`src/server/config/aiConfigs.ts`:
```typescript
export const AIPromptType = {
  MY_FEATURE: 'my-feature',  // Add here
} as const;

export const AI_CONFIGS = {
  [AIPromptType.MY_FEATURE]: {  // Add config here
    promptFile: 'my-feature.prompt.md',
    model: AI_DEPLOYMENTS.fast,  // or AI_DEPLOYMENTS.brain
    maxTokens: 4096,
    reasoningEffort: 'low'
  },
};
```

### 3. Use in Code
```typescript
const result = await azureAIService.generateCompletion(
  AIPromptType.MY_FEATURE,
  userMessage
);
```

## Model Selection
- `AI_DEPLOYMENTS.fast` (`gamif-fast`, gpt-6-luna) → Fast, cheap, structured output
- `AI_DEPLOYMENTS.brain` (`gamif-brain`, gpt-6-sol) → Judgment and reasoning
- Both are reasoning models: `temperature` is ignored; tune `reasoningEffort` instead

## Override Options
```typescript
await azureAIService.generateCompletion(
  AIPromptType.MY_FEATURE,
  userMessage,
  {
    maxTokens: 2048,
    systemMessageOverride: "Custom prompt..."
  }
);
```
