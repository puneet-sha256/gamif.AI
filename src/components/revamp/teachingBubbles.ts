// Teaching bubble copy. Bodies support **bold** and _italic_.

export interface BubbleDef {
  /** CSS selector of the element the bubble points at */
  target: string
  title: string
  body: string
  placement?: 'top' | 'bottom'
}

const at = (key: string): string => `[data-bubble="${key}"]`

export const BUBBLES = {
  // ── Intro, shown once in this order ──
  'today-welcome': {
    target: at('today-header'),
    title: 'Welcome to Today',
    body: 'Your new home. Your routines, goals and the coach live here, built from **your own** goals. Everything you log earns XP and shards that wait in **Unclaimed Rewards**.',
  },
  'today-mode': {
    target: at('today-mode'),
    title: "How's today?",
    body: 'Sick, travelling, exam week or something else? Switch modes and the rules adapt: streaks are protected and gentle effort counts for more. Modes end on their own.',
  },
  'today-routines': {
    target: at('today-routines'),
    title: 'Routines, your way',
    body: "Each routine picks how it's checked off: ✅ any time, ⏰ by a set time (a late tick earns half), or 🌅 confirm next morning. Night routines stay locked until morning, so they're only ticked once they've really happened.",
  },
  'today-growth': {
    target: at('today-growth'),
    title: 'Beat your usual, not anyone else',
    body: "The vertical marker is your **usual**; the orange zone is today's **stretch** (+10–30%). Rewards compare each log with your own history, in your own units.",
  },
  'today-coach': {
    target: at('today-coach'),
    title: 'Just tell the coach',
    placement: 'top',
    body: "Type what you did in your own words, like _\"60 squats and read 20 pages\"_. The coach splits it up, fills gaps from your usual and asks only what's missing. Every question has ✏️ Other.",
  },
  'today-feed': {
    target: at('today-feed'),
    title: 'Every score is explained',
    body: 'Tap **Why?** on any reward to see exactly how it was calculated. Tell us if it felt too easy or too hard and future scores adjust a little.',
  },
  'rv-feedback': {
    target: at('rv-feedback'),
    title: 'Help shape this version',
    body: 'Something confusing, broken or great? Tap **Feedback** any time. You can point at the exact thing you mean, and see replies in **Your feedback**.',
  },

  // ── Contextual, shown the first time each feature appears ──
  'add-goal': {
    target: at('today-add-goal'),
    title: 'Start with any goal',
    body: "Write it in your own words. The coach suggests whether it's something to **grow**, a **routine**, something to **quit** or a **fear to face**, and you can change it with one tap.",
  },
  'routine-checktype': {
    target: at('routine-checktype'),
    title: 'How should it be checked?',
    body: "Pick what's honest for this routine. Anything you can tick right away is ✅. Deadlines are ⏰. Things that happen at night or while you sleep are 🌅: you'll confirm them the next morning.",
  },
  'routine-locked': {
    target: at('routine-locked'),
    title: 'Locked until morning',
    body: "Night routines can't be ticked tonight. Tomorrow morning an **About last night** card asks how it went.",
  },
  'morning-card': {
    target: at('today-morning'),
    title: 'Honesty pays',
    body: '**Close** earns half. **No** still earns +1 XP and only shrinks your streak. **Something came up** pauses it instead of breaking it.',
  },
  'log-options': {
    target: at('log-options'),
    title: 'One tap, or ✏️ Other',
    body: 'Options start from your usual. Use **Other** for any amount, and add how it felt in your own words. The preview shows the XP before you save.',
  },
  'quit-card': {
    target: at('today-quit'),
    title: 'Staying off something',
    body: 'Clean days and resisted urges earn XP. A slip shrinks the streak instead of resetting it, and logging it honestly still earns a little.',
  },
  'courage-card': {
    target: at('today-courage'),
    title: 'Measure discomfort, not minutes',
    body: 'After each step, say how scary it felt: scarier means more XP. When a step stops being scary, the next one is suggested.',
  },
  claim: {
    target: '[data-tour="unclaimed-rewards"]',
    title: 'Claim when you are ready',
    body: 'Your rewards wait here until you claim them. Claiming adds XP to your level and applies your streak bonus to shards.',
  },
  reminders: {
    target: at('today-reminders'),
    title: 'Start and end your day here',
    body: 'Turn on a **morning kickoff** and an **evening wrap-up** notification, so you plan the day and record everything before bed.',
  },
  'tab-journey': {
    target: at('tab-journey'),
    title: 'Journey unlocked',
    body: 'You reached **Level 5**. Journey shows your seasonal campaign, personal insights and achievement badges, all powered by the XP you claim.',
  },
  'tab-guild': {
    target: at('tab-guild'),
    title: 'Guild unlocked',
    body: 'You reached **Level 10**. Find other players, send private follow requests and form parties. Followers see limited stats; your goals and activity stay private.',
  },
} satisfies Record<string, BubbleDef>

export type BubbleId = keyof typeof BUBBLES

export const INTRO_SEQUENCE: BubbleId[] = [
  'today-welcome',
  'today-mode',
  'today-routines',
  'today-growth',
  'today-coach',
  'today-feed',
  'rv-feedback',
]
