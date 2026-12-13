import { test, expect, type APIRequestContext } from '@playwright/test'
import { seedUsers, type TestUserCredentials } from './fixtures'
import type { UnclaimedReward } from '../../src/shared/types'

// PUT /api/user/:userId must only let a signed-in user change a few fields of their own account
const API = 'http://localhost:3001/api'

const OWNER: TestUserCredentials = {
  id: 'update-owner-user-id',
  username: 'updateowner',
  email: 'update-owner@example.com',
  password: 'UpdateOwner123!',
}

const OTHER: TestUserCredentials = {
  id: 'update-other-user-id',
  username: 'updateother',
  email: 'update-other@example.com',
  password: 'UpdateOther123!',
}

const reward = (activityName: string, xpEarned: number): UnclaimedReward => ({
  activityName,
  matchType: 'today',
  category: 'Strength',
  effortRatio: 1,
  xpEarned,
  shardsEarned: xpEarned * 2,
  calculationNotes: 'seeded',
  timestamp: '2026-09-15T08:00:00.000Z',
  activityDate: '2026-09-15',
})

const PENDING = [reward('Push-ups', 20), reward('Plank', 10)]

async function login(request: APIRequestContext, user: TestUserCredentials): Promise<string> {
  const response = await request.post(`${API}/login`, { data: { email: user.email, password: user.password } })
  expect(response.ok()).toBeTruthy()
  const body = await response.json()
  return body.sessionId ?? body.data?.sessionId
}

const update = (request: APIRequestContext, userId: string, data: object) =>
  request.put(`${API}/user/${userId}`, { data })

test.describe('Updating a user account', () => {
  test.beforeEach(() => {
    seedUsers([
      {
        ...OWNER,
        profileData: { name: 'Owner', dateOfBirth: '1995-01-01' },
        stats: { experience: 30, strength: 30, shards: 5 },
        unclaimedRewards: {
          activities: PENDING,
          totalXP: 30,
          totalShards: 60,
          categoryBreakdown: {
            Strength: { xp: 30, shards: 60 },
            Intelligence: { xp: 0, shards: 0 },
            Charisma: { xp: 0, shards: 0 },
          },
          lastUpdated: '2026-09-15T08:00:00.000Z',
        },
      },
      { ...OTHER, profileData: { name: 'Other', dateOfBirth: '1996-02-02' } },
    ])
  })

  test('requires a session that belongs to the account', async ({ request }) => {
    const noSession = await update(request, OWNER.id, { profileData: { name: 'Hacked', dateOfBirth: '2000-01-01' } })
    expect(noSession.status()).toBe(401)

    const otherSession = await login(request, OTHER)
    const crossAccount = await update(request, OWNER.id, {
      sessionId: otherSession,
      profileData: { name: 'Hacked', dateOfBirth: '2000-01-01' },
    })
    expect(crossAccount.status()).toBe(403)

    const ownerSession = await login(request, OWNER)
    const me = await (await request.get(`${API}/user/session/${ownerSession}`)).json()
    expect(me.user.profileData.name).toBe('Owner')
  })

  test('rejects fields that only the server may change', async ({ request }) => {
    const sessionId = await login(request, OWNER)
    for (const field of [
      { stats: { experience: 99999, shards: 99999 } },
      { passwordHash: 'x' },
      { email: 'attacker@example.com' },
      { shopItems: [] },
    ]) {
      const response = await update(request, OWNER.id, { sessionId, ...field })
      expect(response.status(), JSON.stringify(field)).toBe(400)
    }
    const me = await (await request.get(`${API}/user/session/${sessionId}`)).json()
    expect(me.user.stats.experience).toBe(30)
    expect(me.user.email).toBe(OWNER.email)
  })

  test('lets the owner update their profile and only remove pending rewards', async ({ request }) => {
    const sessionId = await login(request, OWNER)

    const profile = await update(request, OWNER.id, { sessionId, profileData: { name: 'Owner Renamed', dateOfBirth: '1995-01-01' } })
    expect(profile.status()).toBe(200)
    expect((await profile.json()).user.profileData.name).toBe('Owner Renamed')

    const forged = await update(request, OWNER.id, {
      sessionId,
      unclaimedRewards: { activities: [...PENDING, reward('Fake marathon', 5000)] },
    })
    expect(forged.status()).toBe(409)

    const edited = await update(request, OWNER.id, {
      sessionId,
      unclaimedRewards: { activities: [{ ...PENDING[0], xpEarned: 5000 }] },
    })
    expect(edited.status()).toBe(409)

    const removeOne = await update(request, OWNER.id, {
      sessionId,
      unclaimedRewards: { activities: [PENDING[1]], totalXP: 99999 },
    })
    expect(removeOne.status()).toBe(200)
    const remaining = (await removeOne.json()).user.unclaimedRewards
    expect(remaining.activities).toHaveLength(1)
    expect(remaining.totalXP).toBe(10)

    const clear = await update(request, OWNER.id, { sessionId, unclaimedRewards: null })
    expect(clear.status()).toBe(200)
    expect((await clear.json()).user.unclaimedRewards).toBeUndefined()
  })
})
