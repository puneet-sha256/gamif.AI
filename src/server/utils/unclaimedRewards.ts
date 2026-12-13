import type { UnclaimedReward, UnclaimedRewards } from '../../shared/types'

const round2 = (value: number) => Math.round(value * 100) / 100

/** Rebuilds totals and the per-attribute breakdown from the pending activities (null when none remain) */
export function summarizeUnclaimed(activities: UnclaimedReward[], nowIso: string): UnclaimedRewards | null {
  if (activities.length === 0) return null
  const categoryBreakdown: Record<UnclaimedReward['category'], { xp: number; shards: number }> = {
    Strength: { xp: 0, shards: 0 },
    Intelligence: { xp: 0, shards: 0 },
    Charisma: { xp: 0, shards: 0 },
    Discipline: { xp: 0, shards: 0 },
  }
  for (const activity of activities) {
    const bucket = categoryBreakdown[activity.category]
    if (!bucket) continue
    bucket.xp += activity.xpEarned
    bucket.shards = round2(bucket.shards + activity.shardsEarned)
  }
  return {
    activities,
    totalXP: activities.reduce((sum, a) => sum + a.xpEarned, 0),
    totalShards: round2(activities.reduce((sum, a) => sum + a.shardsEarned, 0)),
    categoryBreakdown,
    lastUpdated: nowIso,
  }
}

const rewardKey = (a: Partial<UnclaimedReward>) => JSON.stringify([
  a.activityName, a.category, a.xpEarned, a.shardsEarned, a.timestamp, a.activityDate, a.revampEventId ?? null,
])

/**
 * Clients may only remove pending rewards (after claiming them), never add or change one.
 * Returns the server's own copies of the submitted rewards, or null if any of them isn't pending.
 */
export function pendingSubset(current: UnclaimedReward[], submitted: unknown): UnclaimedReward[] | null {
  if (!Array.isArray(submitted)) return null
  const available = new Map<string, UnclaimedReward[]>()
  for (const activity of current) {
    const key = rewardKey(activity)
    available.set(key, [...(available.get(key) ?? []), activity])
  }
  const kept: UnclaimedReward[] = []
  for (const item of submitted) {
    if (!item || typeof item !== 'object') return null
    const matches = available.get(rewardKey(item as Partial<UnclaimedReward>))
    if (!matches?.length) return null
    kept.push(matches.shift()!)
  }
  return kept
}
