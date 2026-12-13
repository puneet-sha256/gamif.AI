import { test, expect, type Page } from '@playwright/test'
import { createDefaultCatalog, loginAs, seedUsers, type TestUserCredentials } from './fixtures'

// The Today revamp only renders when the client is built with VITE_ENABLE_REVAMP=true.
// Run with: VITE_ENABLE_REVAMP=true npx playwright test revamp
test.skip(process.env.VITE_ENABLE_REVAMP !== 'true', 'Today revamp is off in this build (set VITE_ENABLE_REVAMP=true)')

const REVAMP_USER: TestUserCredentials = {
  id: 'revamp-test-user-id',
  username: 'revamptester',
  email: 'revamp-test@example.com',
  password: 'RevampTest123!',
}

// Every teaching bubble except the tab-unlock tips, so they don't cover the controls under test
const SEEN_BUBBLES = [
  'today-welcome', 'today-mode', 'today-routines', 'today-growth', 'today-coach', 'today-feed', 'rv-feedback',
  'add-goal', 'routine-checktype', 'routine-locked', 'morning-card', 'log-options', 'quit-card', 'courage-card',
  'claim', 'reminders',
]

function seedRevampUser(experience = 0) {
  seedUsers([{
    ...REVAMP_USER,
    profileData: { name: 'Revamp Tester', dateOfBirth: '1995-05-05' },
    goalsData: {
      longTermGoals: 'Wake up early every day, meditate daily, get stronger with push-ups and read more books every week.',
    },
    catalog: createDefaultCatalog(),
    stats: { experience, strength: experience },
  }])
}

async function openToday(page: Page) {
  await page.addInitScript(({ id, seen }) => {
    window.localStorage.setItem(`gamifai_tour_completed_v2_${id}`, 'true')
    window.localStorage.setItem(`gamifai_bubbles_v1_${id}`, JSON.stringify(seen))
  }, { id: REVAMP_USER.id, seen: SEEN_BUBBLES })
  await loginAs(page, REVAMP_USER)
  await expect(page.locator('[data-bubble="today-header"]')).toBeVisible({ timeout: 30_000 })
}

const navTabs = (page: Page) => page.locator('.nav-tabs .nav-tab')

test.describe('Today revamp', () => {
  test('Today is home and locked tabs stay hidden at low levels', async ({ page }) => {
    seedRevampUser()
    await openToday(page)

    await expect(navTabs(page)).toHaveText(['Today', 'Profile', 'Inventory', 'Shop'])
    await expect(page.getByRole('button', { name: 'Tasks' })).toHaveCount(0)
  })

  test('a Discipline routine can be added, ticked and claimed', async ({ page }) => {
    seedRevampUser()
    await openToday(page)

    await page.getByRole('button', { name: /Add a routine/ }).first().click()
    const sheet = page.getByRole('dialog', { name: 'Add a routine' })
    await sheet.getByRole('button', { name: /Meditate 10 min/ }).first().click()
    await expect(sheet.getByRole('button', { name: '🎯 Discipline' })).toHaveAttribute('aria-pressed', 'true')
    await sheet.getByRole('button', { name: 'Add routine' }).click()
    await expect(sheet).toBeHidden()

    const row = page.locator('[data-bubble="today-routines"] .today-row', { hasText: 'Meditate 10 min' })
    await expect(row.locator('.rv-badge')).toHaveText('Discipline')
    await page.getByRole('button', { name: 'Mark Meditate 10 min as done' }).click()
    await expect(row.locator('.today-xp')).toHaveText('+5')

    await page.getByRole('button', { name: /Unclaimed Rewards, 1 pending/ }).click()
    await expect(page.locator('.breakdown-item.discipline')).toContainText('+5 XP')
    await page.getByRole('button', { name: /Claim All Rewards/ }).click()
    await expect(page.locator('.alert-message')).toContainText('+5 XP', { timeout: 20_000 })
    await page.getByRole('button', { name: 'Close' }).first().click()

    await navTabs(page).filter({ hasText: 'Profile' }).click()
    await expect(page.locator('.legend-row', { hasText: 'Discipline' })).toContainText('5 XP')
    await expect(page.locator('.streak-card.discipline-streak')).toBeVisible()
  })

  test('Journey appears at Level 5 with an unlock tip', async ({ page }) => {
    seedRevampUser(450)
    await openToday(page)

    await expect(navTabs(page)).toHaveText(['Today', 'Profile', 'Inventory', 'Shop', 'Journey'])
    await expect(page.locator('.teaching-bubble__title')).toHaveText('Journey unlocked', { timeout: 15_000 })
  })
})
