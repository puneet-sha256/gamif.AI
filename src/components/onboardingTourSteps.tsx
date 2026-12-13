import type { TourStep } from './OnboardingTour'

export const ONBOARDING_TOUR_STEPS: TourStep[] = [
  {
    key: '',
    title: 'Welcome to Gamif.AI',
    body: (
      <>
        Turn real-world progress into XP, shards, and stat growth — Solo Leveling
        for your actual life. Log what you did each day, an AI matches it to your
        goals, and you level up.
        <br />
        <br />
        Let's tour the controls.
      </>
    ),
  },
  {
    key: 'header-greeting',
    tab: 'profile',
    title: 'Your hub',
    body: (
      <>
        Everything happens here. Switch tabs at the top, claim rewards from the
        header, send a bug report or feature request through Feedback, or log out
        anytime.
      </>
    ),
  },
  {
    key: 'unclaimed-rewards',
    tab: 'profile',
    title: 'Unclaimed Rewards',
    body: (
      <>
        When the AI matches your daily activities to your tasks and goals, the
        rewards land here. Click to view and claim XP and shards.
      </>
    ),
  },
  {
    key: 'theme-toggle',
    tab: 'profile',
    title: 'Account & preferences',
    body: (
      <>
        Open your profile menu for appearance, feedback, this guide, and a clear
        sign-out action. Your theme choice persists across sessions.
      </>
    ),
  },
  {
    key: 'tab-nav',
    tab: 'profile',
    title: 'Six tabs',
    body: (
      <>
        <strong>Profile</strong> for stats, <strong>Tasks</strong> for daily
        challenges, <strong>Inventory</strong> for what you own,{' '}
        <strong>Shop</strong> for what you want, <strong>Journey</strong> for
        campaigns and insights, and <strong>Guild</strong> for allies and parties.
      </>
    ),
  },
  {
    key: 'level-card',
    tab: 'profile',
    title: 'Level & XP',
    body: (
      <>
        Total XP determines your level. Earn it by logging activities that match
        your tasks and goals. Levels 1–10 cost 100 XP each, then the cost grows
        in 50-XP steps every 10 levels.
      </>
    ),
  },
  {
    key: 'shards-card',
    tab: 'profile',
    title: 'Shards',
    body: (
      <>
        💎 Shards are your currency. Earn them alongside XP, then spend them in
        the Shop on rewards you set for yourself.
      </>
    ),
  },
  {
    key: 'streak-multipliers',
    tab: 'profile',
    title: 'Streak multipliers',
    body: (
      <>
        Streak = consecutive days with any activity. Hit 10+ XP in a category
        daily to grow that category's multiplier — your shard rewards scale with
        it. Miss a day and the streak softly decays instead of resetting.
      </>
    ),
  },
  {
    key: 'ring-chart',
    tab: 'profile',
    title: 'Attribute distribution',
    body: (
      <>
        Your XP splits across <strong>Strength</strong>,{' '}
        <strong>Intelligence</strong>, and <strong>Charisma</strong> — the AI
        assigns each activity to one. The ring shows your balance; aim for a
        shape you like.
      </>
    ),
  },
  {
    key: 'activity-heatmap',
    tab: 'profile',
    title: 'Activity heatmap',
    body: (
      <>
        A year-at-a-glance view of your daily XP. Tap any cell to see exactly
        what you logged that day.
      </>
    ),
  },
  {
    key: 'tasks-tab',
    tab: 'tasks',
    title: 'Tasks',
    body: (
      <>
        AI-generated daily tasks based on your goals, plus any custom tasks you
        add. Edit, delete, or add your own with the buttons on the right.
      </>
    ),
  },
  {
    key: 'log-activity-btn',
    tab: 'tasks',
    title: 'Log Daily Activities — the core loop',
    body: (
      <>
        This is the most important button. Once a day, write what you actually
        did — the AI matches it to tasks and goals, calculates XP and shards,
        and queues them in Unclaimed Rewards.{' '}
        <strong>Skip this and nothing levels up.</strong>
      </>
    ),
  },
  {
    key: 'shop-tab',
    tab: 'shop',
    title: 'Shop & Inventory',
    body: (
      <>
        Add real-world rewards (a movie night, new headphones, a coffee) to your
        wishlist with a shard price. Buy them when you've earned enough —
        purchased items live in Inventory, and consumables can be "used" there.
      </>
    ),
  },
  {
    key: 'journey-hub',
    tab: 'journey',
    title: 'Journey, campaigns & achievements',
    body: (
      <>
        Your claimed XP damages the current seasonal boss, powers your personal
        analytics, and unlocks badges for meaningful milestones once you reach
        <strong> Level 5</strong>. Open <strong>How Journey works</strong> anytime
        for a refresher.
      </>
    ),
  },
  {
    key: 'guild-hub',
    tab: 'guild',
    title: 'Guild, allies & parties',
    body: (
      <>
        At <strong>Level 10</strong>, search players by name or username and send
        a private follow request. Accepted followers can see limited progress
        stats, while goals and activity stay private. Guild notifications let you
        accept or decline requests, follow back, and form parties.
      </>
    ),
  },
]

/** The tour for the Today revamp build: Today replaces the Tasks tab, and locked tabs are skipped */
export function tourStepsFor(revampEnabled: boolean, unlocked: { journey: boolean; guild: boolean } = { journey: true, guild: true }): TourStep[] {
  if (!revampEnabled) return ONBOARDING_TOUR_STEPS
  const visible: Array<[string, string]> = [
    ['Today', 'for your day'],
    ['Profile', 'for stats'],
    ['Inventory', 'for what you own'],
    ['Shop', 'for what you want'],
    ...(unlocked.journey ? [['Journey', 'for campaigns and insights'] as [string, string]] : []),
    ...(unlocked.guild ? [['Guild', 'for allies and parties'] as [string, string]] : []),
  ]
  const locked: Array<[string, number]> = [
    ...(unlocked.journey ? [] : [['Journey', 5] as [string, number]]),
    ...(unlocked.guild ? [] : [['Guild', 10] as [string, number]]),
  ]
  const tabCountWord = ['Four', 'Five', 'Six'][visible.length - 4]
  const tabNavBody = (
    <>
      {visible.map(([name, purpose], i) => (
        <span key={name}>
          {i > 0 && (i === visible.length - 1 ? ', and ' : ', ')}
          <strong>{name}</strong> {purpose}
        </span>
      ))}
      .
      {locked.length > 0 && (
        <>
          {' '}More tabs appear as you level up:{' '}
          {locked.map(([name, level], i) => (
            <span key={name}>
              {i > 0 && ' and '}
              <strong>{name}</strong> at Level {level}
            </span>
          ))}
          .
        </>
      )}
    </>
  )
  return ONBOARDING_TOUR_STEPS
    .filter(step => step.tab !== 'tasks')
    .filter(step => (step.tab !== 'journey' || unlocked.journey) && (step.tab !== 'guild' || unlocked.guild))
    .flatMap(step => {
    if (step.key === 'unclaimed-rewards') {
      return [{
        ...step,
        body: <>Everything you log on Today lands here as XP and shards. Click to view and claim them.</>,
      }]
    }
    if (step.key === 'level-card') {
      return [{
        ...step,
        body: (
          <>
            Total XP determines your level. Earn it with your routines and goals on Today.
            Levels 1–10 cost 100 XP each, then the cost grows in 50-XP steps every 10 levels.
          </>
        ),
      }]
    }
    if (step.key === 'ring-chart') {
      return [{
        ...step,
        body: (
          <>
            Your XP splits across <strong>Strength</strong> (body), <strong>Intelligence</strong>{' '}
            (mind and skills), <strong>Charisma</strong> (people) and <strong>Discipline</strong>{' '}
            (keeping your word to yourself). Each routine and goal on Today picks one.
          </>
        ),
      }]
    }
    if (step.key === 'streak-multipliers') {
      return [{
        ...step,
        body: (
          <>
            Streak = consecutive days with any activity. Hit 10+ XP in an attribute daily (5+ for
            Discipline) to grow its multiplier, and your shard rewards scale with it. Miss a day
            and the streak softly decays instead of resetting.
          </>
        ),
      }]
    }
    if (step.key !== 'tab-nav') return [step]
    return [
      {
        ...step,
        title: `${tabCountWord} tabs`,
        body: tabNavBody,
      },
      {
        key: 'today-hub',
        tab: 'today',
        title: 'Today: your new home',
        body: (
          <>
            Your routines, growth goals and the coach in one place, built from your own
            goals. Tell the coach what you did and it turns into XP. When the tour ends,
            short tips will point out each part as you use it.
          </>
        ),
      },
    ]
  })
}
