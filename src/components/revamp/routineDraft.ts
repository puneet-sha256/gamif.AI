import type { Attribute, CheckType, Routine } from '../../shared/types'
import { fillTime, type RoutineTemplate } from '../../shared/revamp/engine'
import type { RoutineInput } from '../../client/services/revampService'

export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]

/** Editable routine fields; `title` and `question` may contain a {time} token */
export interface RoutineDraft {
  title: string
  emoji: string
  attribute: Attribute
  checkType: CheckType
  time: string
  days: number[]
  question: string
}

export const routineDraftFrom = (source?: Partial<Routine | RoutineTemplate | RoutineInput> | null): RoutineDraft => ({
  title: source?.title ?? '',
  emoji: source?.emoji ?? '⭐',
  attribute: (source?.attribute as Attribute) ?? 'Strength',
  checkType: (source?.checkType as CheckType) ?? 'anytime',
  time: source?.time ?? '',
  days: source && 'days' in source && source.days?.length ? source.days : EVERY_DAY,
  question: source?.question ?? '',
})

export function routineDraftError(draft: RoutineDraft): string | null {
  if (!fillTime(draft.title, draft.time).trim()) return 'Give the routine a name.'
  if (draft.checkType === 'by_time' && !draft.time) return 'Pick the time it should be done by.'
  if (draft.days.length === 0) return 'Pick at least one day.'
  return null
}

export function routineDraftToInput(draft: RoutineDraft, id?: string): RoutineInput {
  const keepToken = draft.title.includes('{time}') && !!draft.time
  return {
    id,
    title: keepToken ? draft.title : fillTime(draft.title, draft.time),
    emoji: draft.emoji || '⭐',
    attribute: draft.attribute,
    checkType: draft.checkType,
    time: draft.checkType === 'anytime' ? undefined : draft.time || undefined,
    days: draft.days,
    question: draft.checkType === 'next_morning' ? draft.question || undefined : undefined,
  }
}
