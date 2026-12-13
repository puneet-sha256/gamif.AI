import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  CheckAnswer,
  CoachProposal,
  CourageGoal,
  GrowthGoal,
  QuitGoal,
  RevampData,
  RevampEvent,
  RevampGoal,
  RemindersState,
  RevampStateResponse,
  Routine,
  User,
} from '../../shared/types'
import * as E from '../../shared/revamp/engine'
import {
  getClockOverride,
  isConfirmation,
  localClock,
  revampService,
  setClockOverride,
  type GoalInput,
  type RoutineInput,
} from '../../client/services/revampService'
import { AttributeBadge, Spinner } from './RevampUI'
import RoutineSheet from './RoutineSheet'
import GoalSheet from './GoalSheet'
import CoachSheet from './CoachSheet'
import RemindersSheet from './RemindersSheet'
import { reminderService } from '../../client/services/reminderService'
import { CourageSheet, LogSheet, ModeSheet, ProfileSheet, RewardSheet, SlipSheet, type LogSubmit, type ModeSubmit } from './ActionSheets'
import { TeachingBubbleProvider } from './TeachingBubble'
import { useTeachingBubbles } from './bubbleContext'
import './Today.css'

interface TodayHubProps {
  user: User
  sessionId: string | null
  /** Teaching bubbles wait while another overlay (like the onboarding tour) is open */
  bubblesEnabled: boolean
  /** Called after anything that changes unclaimed rewards */
  onRewardsChanged: () => Promise<void> | void
  /** Level-gated tabs currently shown in the navigation */
  unlockedTabs?: { journey: boolean; guild: boolean }
}

export default function TodayHub(props: TodayHubProps) {
  const [ready, setReady] = useState(false)
  return (
    <TeachingBubbleProvider userId={props.user.id} enabled={props.bubblesEnabled && ready}>
      <TodayView {...props} onReady={setReady} />
    </TeachingBubbleProvider>
  )
}

interface Toast {
  text: string
  event?: RevampEvent
  tone: 'ok' | 'error' | 'info'
}

type GoalSheetState = { goal?: RevampGoal | null; text?: string; fromProfile?: boolean } | null

const PREVIEW_TIMES = ['06:00', '07:30', '12:00', '21:30', '23:30']

function TodayView({ user, sessionId, onRewardsChanged, onReady, unlockedTabs }: TodayHubProps & { onReady: (ready: boolean) => void }) {
  const { request } = useTeachingBubbles()
  const [revamp, setRevamp] = useState<RevampData | null>(null)
  const [loadError, setLoadError] = useState('')
  const [clock, setClock] = useState(localClock())
  const [previewTime, setPreviewTime] = useState<string | null>(getClockOverride())
  const [toast, setToast] = useState<Toast | null>(null)
  const toastTimer = useRef(0)

  const [routineSheet, setRoutineSheet] = useState<{ routine?: Routine | null } | null>(null)
  const [goalSheet, setGoalSheet] = useState<GoalSheetState>(null)
  const [logGoal, setLogGoal] = useState<GrowthGoal | null>(null)
  const [slipGoal, setSlipGoal] = useState<QuitGoal | null>(null)
  const [courageGoal, setCourageGoal] = useState<CourageGoal | null>(null)
  const [modeOpen, setModeOpen] = useState(false)
  const [rewardEvent, setRewardEvent] = useState<RevampEvent | null>(null)
  const [profileGoal, setProfileGoal] = useState<GrowthGoal | null>(null)
  const [coachText, setCoachText] = useState('')
  const [coachBusy, setCoachBusy] = useState(false)
  const [coach, setCoach] = useState<{ message: string; proposals: CoachProposal[]; usedAI: boolean } | null>(null)
  const [morningNote, setMorningNote] = useState<Record<string, string>>({})
  const [busyIds, setBusyIds] = useState<string[]>([])
  const [remindersOpen, setRemindersOpen] = useState(false)
  const [reminders, setReminders] = useState<RemindersState | null>(null)
  const [dismissedCards, setDismissedCards] = useState<string[]>([])
  const coachInputRef = useRef<HTMLInputElement>(null)

  const { localDate: date, localTime: time } = clock

  const showToast = useCallback((next: Toast) => {
    window.clearTimeout(toastTimer.current)
    setToast(next)
    toastTimer.current = window.setTimeout(() => setToast(null), next.tone === 'error' ? 6000 : 4500)
  }, [])

  const load = useCallback(async () => {
    if (!sessionId) return
    try {
      const state = await revampService.getState(sessionId)
      setRevamp(state.revamp)
      setLoadError('')
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load Today')
    }
  }, [sessionId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    onReady(!!revamp)
  }, [revamp, onReady])

  useEffect(() => {
    if (sessionId) reminderService.get(sessionId).then(setReminders).catch(() => undefined)
  }, [sessionId])

  const cardKey = (kind: string) => `gamifai_daycard_${user.id}_${date}_${kind}`
  const dismissCard = (kind: string) => {
    try { window.localStorage.setItem(cardKey(kind), '1') } catch { /* storage blocked */ }
    setDismissedCards(prev => [...prev, kind])
  }
  const cardDismissed = (kind: string) => {
    if (dismissedCards.includes(kind)) return true
    try { return window.localStorage.getItem(cardKey(kind)) === '1' } catch { return false }
  }

  useEffect(() => {
    const timer = window.setInterval(() => setClock(localClock()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => () => window.clearTimeout(toastTimer.current), [])

  const applyResult = useCallback(async (result: RevampStateResponse, quiet = false) => {
    setRevamp(result.revamp)
    if (result.event) {
      await onRewardsChanged()
      if (!quiet) showToast({ text: `+${result.event.xp} XP · ${result.event.headline}`, event: result.event, tone: 'ok' })
      request('claim')
    } else if (result.message && !quiet) {
      showToast({ text: result.message, tone: 'info' })
    }
  }, [onRewardsChanged, request, showToast])

  const run = useCallback(async (id: string, task: () => Promise<RevampStateResponse | null | void>) => {
    setBusyIds(prev => [...prev, id])
    try {
      const result = await task()
      if (result) await applyResult(result)
    } catch (e) {
      showToast({ text: e instanceof Error ? e.message : 'Something went wrong', tone: 'error' })
    } finally {
      setBusyIds(prev => prev.filter(x => x !== id))
    }
  }, [applyResult, showToast])

  // ── Derived data ──
  const derived = useMemo(() => {
    if (!revamp) return null
    const mode = E.modeOn(revamp, date)
    const growth = revamp.goals.filter((g): g is GrowthGoal => g.kind === 'grow')
    const quits = revamp.goals.filter((g): g is QuitGoal => g.kind === 'quit')
    const courage = revamp.goals.filter((g): g is CourageGoal => g.kind === 'courage')
    const routines = revamp.routines.map(r => ({ routine: r, status: E.routineStatus(revamp, r, date, time) }))
    const order = { open: 0, overdue: 1, locked: 2, done: 3, off: 4 }
    routines.sort((a, b) => order[a.status.state] - order[b.status.state])
    return {
      mode,
      growth,
      quits,
      courage,
      routines,
      morning: E.morningPrompts(revamp, date, time),
      summary: E.daySummary(revamp, date),
      // Today's events, plus last night's routines confirmed this morning
      feed: revamp.events
        .filter(e => e.date === date || (e.type === 'routine' && e.date === E.addDays(date, -1)
          && revamp.routines.find(r => r.id === e.refId)?.checkType === 'next_morning'))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      rest: E.restAvailable(revamp, date),
      empty: revamp.goals.length === 0 && revamp.routines.length === 0,
    }
  }, [revamp, date, time])

  // ── Contextual teaching bubbles ──
  useEffect(() => {
    if (!derived) return
    if (derived.empty) request('add-goal')
    else request('reminders')
    if (derived.morning.length) request('morning-card')
    if (derived.quits.length) request('quit-card')
    if (derived.courage.length) request('courage-card')
  }, [derived, request])

  useEffect(() => {
    if (unlockedTabs?.journey) request('tab-journey')
    if (unlockedTabs?.guild) request('tab-guild')
  }, [unlockedTabs?.journey, unlockedTabs?.guild, request])

  // ── Actions ──
  const canUndo = (event: RevampEvent): boolean =>
    event.xp === 0 || !!user.unclaimedRewards?.activities.some(a => a.revampEventId === event.id)

  const tickRoutine = (routine: Routine, status: E.RoutineStatus) => {
    if (!sessionId) return
    if (status.state === 'locked') {
      showToast({ text: `🔒 ${E.fillTime(routine.title, routine.time)} is confirmed tomorrow morning, once it has really happened.`, tone: 'info' })
      request('routine-locked')
      return
    }
    if (status.state === 'done' && status.event) {
      setRewardEvent(status.event)
      return
    }
    if (status.state === 'open' || status.state === 'overdue') {
      void run(routine.id, () => revampService.checkIn(sessionId, routine.id))
    }
  }

  const answerMorning = (routine: Routine, answer: CheckAnswer) => {
    if (!sessionId) return
    const note = morningNote[routine.id]?.trim() || undefined
    void run(`m-${routine.id}`, () => revampService.checkIn(sessionId, routine.id, { date: E.addDays(date, -1), answer, note }))
  }

  const saveRoutine = async (input: RoutineInput) => {
    if (!sessionId) return
    await applyResult(await revampService.saveRoutine(sessionId, input))
  }
  const deleteRoutine = async (id: string) => {
    if (!sessionId) return
    await applyResult(await revampService.deleteRoutine(sessionId, id))
  }
  const saveGoal = async (input: GoalInput) => {
    if (!sessionId) return
    await applyResult(await revampService.saveGoal(sessionId, input))
  }
  const deleteGoal = async (id: string) => {
    if (!sessionId) return
    await applyResult(await revampService.deleteGoal(sessionId, id))
  }

  const submitLog = async (payload: LogSubmit) => {
    if (!sessionId || !logGoal) return null
    const result = await revampService.log(sessionId, { goalId: logGoal.id, ...payload })
    if (isConfirmation(result)) return result
    await applyResult(result)
    return null
  }

  const sendCoach = async () => {
    const text = coachText.trim()
    if (!sessionId || !text) return
    setCoachBusy(true)
    try {
      const result = await revampService.coach(sessionId, text)
      setCoach({ message: text, proposals: result.proposals, usedAI: result.usedAI })
      setCoachText('')
    } catch (e) {
      showToast({ text: e instanceof Error ? e.message : 'The coach could not read that', tone: 'error' })
    } finally {
      setCoachBusy(false)
    }
  }

  const changePreviewTime = (value: string) => {
    const next = value || null
    setClockOverride(next)
    setPreviewTime(next)
    setClock(localClock())
  }

  if (!sessionId) return null

  if (!revamp || !derived) {
    return (
      <div className="tab-content today-hub" data-tour="today-hub">
        <header className="today-head" data-bubble="today-header">
          <div>
            <p className="today-kicker">TODAY</p>
            <h2>{formatDay(date)}</h2>
          </div>
        </header>
        {loadError ? (
          <div className="today-card today-empty">
            <p>{loadError}</p>
            <button type="button" className="rv-btn rv-btn--primary" onClick={() => void load()}>Try again</button>
          </div>
        ) : (
          <p className="rv-muted"><Spinner /> Loading your day…</p>
        )}
      </div>
    )
  }

  const { mode } = derived
  const modeDaysLeft = mode.until ? E.daysBetween(date, mode.until) + 1 : 0
  const isBusy = (id: string) => busyIds.includes(id)
  const morningSlot = reminders?.settings.morning ?? { enabled: true, time: '07:30' }
  const eveningSlot = reminders?.settings.evening ?? { enabled: true, time: '21:30' }
  const routinesToday = derived.routines.filter(r => r.status.state !== 'off')
  const tickable = routinesToday.filter(r => r.routine.checkType !== 'next_morning')
  const ticked = tickable.filter(r => r.status.state === 'done').length
  const showMorningCard = !derived.empty && morningSlot.enabled && time >= E.MORNING_STARTS_AT && time < '12:00' && !cardDismissed('morning')
  const showEveningCard = !derived.empty && eveningSlot.enabled && time >= eveningSlot.time && !cardDismissed('evening')

  return (
    <div className="tab-content today-hub" data-tour="today-hub">
      <header className="today-head" data-bubble="today-header">
        <div>
          <p className="today-kicker">TODAY</p>
          <h2>{formatDay(date)}</h2>
          <p className="today-sub">
            {derived.summary.count
              ? <>Earned so far: <b>+{derived.summary.xp} XP</b> · {derived.summary.shards} 💎 from {derived.summary.count} {derived.summary.count === 1 ? 'log' : 'logs'}</>
              : 'Built from your own goals. Nothing logged yet today.'}
          </p>
        </div>
        <div className="today-head__actions">
          <button type="button" className="today-mode-pill" data-bubble="today-reminders" onClick={() => setRemindersOpen(true)}>
            🔔 {reminders && reminders.devices.length > 0
              ? [reminders.settings.morning, reminders.settings.evening].filter(s => s.enabled).map(s => E.fmtTime(s.time)).join(' · ') || 'Reminders off'
              : 'Reminders'}
          </button>
          <button type="button" className={`today-mode-pill ${mode.kind !== 'normal' ? 'is-active' : ''}`} data-bubble="today-mode" onClick={() => setModeOpen(true)}>
            {mode.emoji} {mode.kind === 'normal' ? 'Normal day' : `${mode.label} · ${modeDaysLeft} day${modeDaysLeft === 1 ? '' : 's'} left`}
          </button>
          <button type="button" className="rv-btn rv-btn--primary" data-bubble="today-add-goal" onClick={() => setGoalSheet({})}>＋ Add goal</button>
        </div>
      </header>

      {mode.kind !== 'normal' && (
        <div className="today-banner">
          <span>{mode.emoji}</span>
          <div>
            <b>{mode.label} mode</b> · until {formatShort(mode.until ?? date)}
            <br />
            <small>{E.describeRules(mode.rules)}</small>
          </div>
          <button type="button" className="rv-link" onClick={() => setModeOpen(true)}>Change</button>
        </div>
      )}

      {showMorningCard && (
        <section className="today-card today-daycard today-daycard--morning" aria-label="Start your day">
          <span className="today-daycard__icon" aria-hidden="true">☀️</span>
          <div className="rv-grow">
            <b>Good morning! Here's your day</b>
            <p>
              {routinesToday.length} routine{routinesToday.length === 1 ? '' : 's'} today
              {derived.growth.length ? ` · ${derived.growth.length} goal${derived.growth.length === 1 ? '' : 's'} to grow` : ''}
              {derived.morning.length ? " · start with last night's check-in" : ''}. Pick one thing to stretch on today.
            </p>
          </div>
          <button type="button" className="rv-btn rv-btn--small" onClick={() => dismissCard('morning')}>Let's go</button>
        </section>
      )}

      {showEveningCard && (
        <section className="today-card today-daycard today-daycard--evening" aria-label="Wrap up your day">
          <span className="today-daycard__icon" aria-hidden="true">🌙</span>
          <div className="rv-grow">
            <b>Time to wrap up your day</b>
            <p>
              {tickable.length ? `${ticked}/${tickable.length} routines done · ` : ''}
              {derived.summary.xp ? `+${derived.summary.xp} XP so far. ` : ''}
              Anything else you did today? Tell the coach before you sleep.
            </p>
          </div>
          <div className="today-daycard__actions">
            <button
              type="button"
              className="rv-btn rv-btn--small rv-btn--primary"
              onClick={() => {
                dismissCard('evening')
                coachInputRef.current?.focus()
                coachInputRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
              }}
            >
              Tell the coach
            </button>
            <button type="button" className="rv-btn rv-btn--small" onClick={() => dismissCard('evening')}>Done for today</button>
          </div>
        </section>
      )}

      {derived.morning.length > 0 && (
        <section className="today-card today-morning" data-bubble="today-morning" aria-labelledby="morning-title">
          <h3 id="morning-title">🌅 About last night</h3>
          {derived.morning.map(routine => (
            <div key={routine.id} className="today-morning__item">
              <p><b>{routine.emoji} {E.morningQuestion(routine)}</b></p>
              <div className="rv-chips">
                <button type="button" className="rv-chip" disabled={isBusy(`m-${routine.id}`)} onClick={() => answerMorning(routine, 'yes')}>✅ Yes</button>
                <button type="button" className="rv-chip" disabled={isBusy(`m-${routine.id}`)} onClick={() => answerMorning(routine, 'close')}>🤏 Close</button>
                <button type="button" className="rv-chip" disabled={isBusy(`m-${routine.id}`)} onClick={() => answerMorning(routine, 'no')}>🙅 No</button>
                <button type="button" className="rv-chip" disabled={isBusy(`m-${routine.id}`)} onClick={() => answerMorning(routine, 'excused')}>⏸ Something came up</button>
              </div>
              <input
                className="today-morning__note"
                value={morningNote[routine.id] ?? ''}
                maxLength={500}
                placeholder="✏️ Add a note (optional), e.g. late work call"
                onChange={event => setMorningNote(prev => ({ ...prev, [routine.id]: event.target.value }))}
              />
            </div>
          ))}
          <small className="rv-hint">Close earns half · No earns +1 XP and only shrinks the streak · Something came up pauses it.</small>
        </section>
      )}

      {derived.empty && (
        <section className="today-card today-welcome">
          <h3>Let's build your Today</h3>
          <p>Add the routines and goals that matter to you. Rewards compare your effort with your own history, so everyone starts from where they are.</p>
          <div className="rv-chips">
            {user.goalsData?.longTermGoals && (
              <button type="button" className="rv-btn rv-btn--primary" onClick={() => setGoalSheet({ fromProfile: true })}>✨ Suggest from my goals</button>
            )}
            <button type="button" className="rv-btn" onClick={() => setGoalSheet({})}>＋ Add a goal</button>
            <button type="button" className="rv-btn" onClick={() => setRoutineSheet({})}>＋ Add a routine</button>
          </div>
        </section>
      )}

      <div className="today-grid">
        <section className="today-section" data-bubble="today-routines" aria-labelledby="routines-title">
          <div className="today-section__head">
            <h3 id="routines-title">🔁 Daily routines</h3>
            <small>{mode.rules.routinesOptional ? 'optional in this mode' : 'small reward + streak'}</small>
          </div>
          <div className="today-card today-list">
            {derived.routines.length === 0 && <p className="rv-muted">No routines yet. Sleep, water, journaling, anything, at your own times.</p>}
            {derived.routines.map(({ routine, status }) => (
              <div key={routine.id} className={`today-row today-row--${status.state}`} data-bubble={status.state === 'locked' ? 'routine-locked' : undefined}>
                <button
                  type="button"
                  className={`today-check today-check--${status.state}`}
                  disabled={status.state === 'off' || isBusy(routine.id)}
                  onClick={() => tickRoutine(routine, status)}
                  aria-label={
                    status.state === 'done' ? `${routine.title}: done. Show why`
                      : status.state === 'locked' ? `${routine.title}: locked until tomorrow morning`
                      : `Mark ${E.fillTime(routine.title, routine.time)} as done`
                  }
                >
                  {isBusy(routine.id) ? <Spinner /> : { open: '', overdue: '!', done: '✓', locked: '🔒', off: '–' }[status.state]}
                </button>
                <div className="rv-grow">
                  <div className="today-row__title">{routine.emoji} {E.fillTime(routine.title, routine.time)} <AttributeBadge attribute={routine.attribute} /></div>
                  <div className="today-row__sub">{status.sub}{status.optional && status.state !== 'done' ? ' · optional today' : ''}</div>
                </div>
                {status.state === 'overdue' && (
                  <button type="button" className="rv-btn rv-btn--small" disabled={isBusy(routine.id)} onClick={() => tickRoutine(routine, status)}>Did it late</button>
                )}
                {status.event && <span className="today-xp">+{status.event.xp}</span>}
                <button type="button" className="rv-icon-btn" aria-label={`Edit ${routine.title}`} onClick={() => setRoutineSheet({ routine })}>✎</button>
              </div>
            ))}
            <button type="button" className="today-add" onClick={() => setRoutineSheet({})}>＋ Add a routine</button>
          </div>
        </section>

        <section className="today-section" data-bubble="today-growth" aria-labelledby="growth-title">
          <div className="today-section__head">
            <h3 id="growth-title">🌱 Growing</h3>
            <small>{mode.rules.stretchTargets ? 'beat your usual for a stretch bonus' : 'any effort counts in this mode'}</small>
          </div>
          <div className="today-stack">
            {derived.growth.length === 0 && (
              <div className="today-card"><p className="rv-muted">Nothing to grow yet. Push-ups, pages, piano minutes, anything with a natural unit.</p>
                <button type="button" className="today-add" onClick={() => setGoalSheet({})}>＋ Add something to grow</button></div>
            )}
            {derived.growth.map(goal => <GrowthCard key={goal.id} goal={goal} revamp={revamp} date={date} stretch={mode.rules.stretchTargets} onLog={() => setLogGoal(goal)} onProfile={() => setProfileGoal(goal)} />)}
          </div>
        </section>

        {derived.quits.length > 0 && (
          <section className="today-section" data-bubble="today-quit" aria-labelledby="quit-title">
            <div className="today-section__head">
              <h3 id="quit-title">🛡️ Staying off</h3>
              <small>clean days and resisted urges earn XP</small>
            </div>
            <div className="today-stack">
              {derived.quits.map(goal => {
                const can = E.quitAvailability(revamp, goal, date)
                const today = E.quitEventsOn(revamp, goal.id, date)
                const urges = today.filter(e => e.quitType === 'urge_resisted').length
                return (
                  <article key={goal.id} className="today-card today-quit">
                    <header>
                      <span className="today-emoji">{goal.emoji}</span>
                      <div className="rv-grow">
                        <b>{goal.title}</b>
                        <small>🛡️ {goal.streak}-day clean streak · best {goal.bestStreak}</small>
                      </div>
                      <AttributeBadge attribute={goal.attribute} />
                      <button type="button" className="rv-icon-btn" aria-label={`Edit ${goal.title}`} onClick={() => setGoalSheet({ goal })}>✎</button>
                    </header>
                    <div className="rv-chips">
                      <button type="button" className="rv-chip" disabled={!can.clean_day || isBusy(`q-${goal.id}`)} onClick={() => void run(`q-${goal.id}`, () => revampService.quit(sessionId, { goalId: goal.id, type: 'clean_day' }))}>
                        {today.some(e => e.quitType === 'clean_day') ? '✓ Clean today' : '🛡️ Stayed off it today'}
                      </button>
                      <button type="button" className="rv-chip" disabled={!can.urge_resisted || isBusy(`q-${goal.id}`)} onClick={() => void run(`q-${goal.id}`, () => revampService.quit(sessionId, { goalId: goal.id, type: 'urge_resisted' }))}>
                        💪 Resisted an urge{urges ? ` (${urges})` : ''}
                      </button>
                      <button type="button" className="rv-chip" onClick={() => setSlipGoal(goal)}>🙏 Slipped</button>
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
        )}

        {derived.courage.length > 0 && (
          <section className="today-section" data-bubble="today-courage" aria-labelledby="courage-title">
            <div className="today-section__head">
              <h3 id="courage-title">🦁 Courage</h3>
              <small>rewards follow how scary it felt</small>
            </div>
            <div className="today-stack">
              {derived.courage.map(goal => {
                const progress = E.courageProgress(revamp, goal)
                return (
                  <article key={goal.id} className="today-card today-courage">
                    <header>
                      <span className="today-emoji">{goal.emoji}</span>
                      <div className="rv-grow">
                        <b>{goal.title}</b>
                        <small>{progress.currentStep ? `Next step: ${progress.currentStep.title}` : 'Ladder complete'}</small>
                      </div>
                      <AttributeBadge attribute={goal.attribute} />
                      <button type="button" className="rv-icon-btn" aria-label={`Edit ${goal.title}`} onClick={() => setGoalSheet({ goal })}>✎</button>
                    </header>
                    <ol className="today-ladder">
                      {goal.ladder.map(step => {
                        const attempts = E.courageAttempts(revamp, goal.id, step.id)
                        const isCurrent = progress.currentStep?.id === step.id
                        return (
                          <li key={step.id} className={`${isCurrent ? 'is-current' : ''} ${attempts.length ? 'is-tried' : ''}`}>
                            <span>{step.title}</span>
                            <small>{attempts.length ? `${attempts.length}× · last ${attempts.at(-1)?.anxiety}/10` : `feels like ${step.expectedAnxiety}/10`}</small>
                          </li>
                        )
                      })}
                    </ol>
                    {progress.suggestion && <p className="rv-hint">✨ {progress.suggestion}</p>}
                    <button type="button" className="rv-btn rv-btn--small rv-btn--primary" onClick={() => setCourageGoal(goal)}>🦁 I did it</button>
                  </article>
                )
              })}
            </div>
          </section>
        )}

        <section className="today-section today-section--feed" data-bubble="today-feed" aria-labelledby="feed-title">
          <div className="today-section__head">
            <h3 id="feed-title">⭐ Today's rewards</h3>
            <small>tap Why? to see how each was calculated</small>
          </div>
          <div className="today-card today-list">
            {derived.feed.length === 0 && <p className="rv-muted">Nothing logged yet today. Tick a routine, or tell the coach what you did below.</p>}
            {derived.feed.map(event => (
              <div key={event.id} className="today-row today-row--feed">
                <span className="today-emoji">{event.emoji}</span>
                <div className="rv-grow">
                  <div className="today-row__title">{event.title}</div>
                  <div className="today-row__sub">{event.headline}{event.source === 'coach' ? ' · via coach' : ''}{event.verdict ? ' · feedback sent' : ''}</div>
                </div>
                <span className="today-xp">+{event.xp}</span>
                <button type="button" className="rv-btn rv-btn--small" onClick={() => setRewardEvent(event)}>Why?</button>
              </div>
            ))}
            {derived.rest && (
              <button type="button" className="today-add" disabled={isBusy('rest')} onClick={() => void run('rest', () => revampService.rest(sessionId))}>
                🛌 Log a rest day (+5 XP). Recovery is part of the plan.
              </button>
            )}
          </div>
        </section>
      </div>

      {import.meta.env.DEV && (
        <div className="today-devtools">
          <span>🧪 Test build: preview another time of day</span>
          <select value={previewTime ?? ''} onChange={event => changePreviewTime(event.target.value)} aria-label="Preview time of day">
            <option value="">Real time ({E.fmtTime(localClockReal())})</option>
            {PREVIEW_TIMES.map(t => <option key={t} value={t}>{E.fmtTime(t)}</option>)}
          </select>
          {previewTime && <small>Actions you take now are recorded at {E.fmtTime(previewTime)}.</small>}
        </div>
      )}

      <form
        className="today-coach"
        data-bubble="today-coach"
        onSubmit={event => { event.preventDefault(); void sendCoach() }}
      >
        <span aria-hidden="true">🧠</span>
        <input
          ref={coachInputRef}
          value={coachText}
          maxLength={1500}
          disabled={coachBusy}
          placeholder='Tell the coach what you did, e.g. "did 60 squats, read 20 pages, skipped dessert"'
          onChange={event => setCoachText(event.target.value)}
          aria-label="Tell the coach what you did"
        />
        <button type="submit" className="rv-btn rv-btn--primary" disabled={coachBusy || !coachText.trim()}>
          {coachBusy ? <><Spinner /> Reading…</> : 'Send'}
        </button>
      </form>

      {toast && (
        <div className={`today-toast today-toast--${toast.tone}`} role="status">
          <span>{toast.text}</span>
          {toast.event && <button type="button" className="rv-link" onClick={() => { setRewardEvent(toast.event ?? null); setToast(null) }}>Why?</button>}
        </div>
      )}

      <RemindersSheet
        isOpen={remindersOpen}
        sessionId={sessionId}
        onClose={() => setRemindersOpen(false)}
        onChanged={setReminders}
      />
      <RoutineSheet
        isOpen={!!routineSheet}
        routine={routineSheet?.routine}
        onClose={() => setRoutineSheet(null)}
        onSave={saveRoutine}
        onDelete={deleteRoutine}
      />
      <GoalSheet
        isOpen={!!goalSheet}
        sessionId={sessionId}
        goal={goalSheet?.goal}
        initialText={goalSheet?.text}
        fromProfile={goalSheet?.fromProfile}
        onClose={() => setGoalSheet(null)}
        onSaveGoal={saveGoal}
        onSaveRoutine={saveRoutine}
        onDeleteGoal={deleteGoal}
      />
      <LogSheet isOpen={!!logGoal} goal={logGoal} revamp={revamp} date={date} onClose={() => setLogGoal(null)} onSubmit={submitLog} />
      <SlipSheet
        isOpen={!!slipGoal}
        goal={slipGoal}
        paused={mode.rules.pauseStreaks}
        onClose={() => setSlipGoal(null)}
        onSubmit={async payload => { if (slipGoal) await applyResult(await revampService.quit(sessionId, { goalId: slipGoal.id, type: 'slip', ...payload })) }}
      />
      <CourageSheet
        isOpen={!!courageGoal}
        goal={courageGoal}
        revamp={revamp}
        onClose={() => setCourageGoal(null)}
        onSubmit={async payload => { if (courageGoal) await applyResult(await revampService.courage(sessionId, { goalId: courageGoal.id, ...payload })) }}
      />
      <ModeSheet
        isOpen={modeOpen}
        revamp={revamp}
        date={date}
        onClose={() => setModeOpen(false)}
        onSubmit={async (payload: ModeSubmit) => { await applyResult(await revampService.setMode(sessionId, payload)) }}
      />
      <RewardSheet
        isOpen={!!rewardEvent}
        event={rewardEvent}
        canUndo={!!rewardEvent && canUndo(rewardEvent)}
        onClose={() => setRewardEvent(null)}
        onVerdict={async (verdict, note) => {
          if (!rewardEvent) return
          const result = await revampService.verdict(sessionId, rewardEvent.id, verdict, note)
          setRevamp(result.revamp)
          setRewardEvent(result.revamp.events.find(e => e.id === rewardEvent.id) ?? null)
        }}
        onUndo={async () => {
          if (!rewardEvent) return
          const result = await revampService.undo(sessionId, rewardEvent.id)
          setRevamp(result.revamp)
          await onRewardsChanged()
          showToast({ text: 'Undone. The reward was removed.', tone: 'info' })
        }}
      />
      <ProfileSheet
        isOpen={!!profileGoal}
        goal={profileGoal}
        revamp={revamp}
        date={date}
        onClose={() => setProfileGoal(null)}
        onEdit={goal => { setProfileGoal(null); setGoalSheet({ goal }) }}
        onHarder={goal => { setProfileGoal(null); setGoalSheet({ text: `Harder ${goal.activity.toLowerCase()} variation` }) }}
      />
      <CoachSheet
        isOpen={!!coach}
        sessionId={sessionId}
        message={coach?.message ?? ''}
        proposals={coach?.proposals ?? []}
        usedAI={coach?.usedAI ?? true}
        revamp={revamp}
        date={date}
        time={time}
        onClose={() => setCoach(null)}
        onChanged={result => void applyResult(result, true)}
        onAddGoal={text => { setCoach(null); setGoalSheet({ text }) }}
      />
    </div>
  )
}

function GrowthCard({ goal, revamp, date, stretch, onLog, onProfile }: {
  goal: GrowthGoal
  revamp: RevampData
  date: string
  /** False in modes without stretch targets */
  stretch: boolean
  onLog: () => void
  onProfile: () => void
}) {
  const profile = E.growthProfile(revamp, goal, date)
  const max = Math.max(profile.stretchHigh * 1.15, profile.todayTotal, 1)
  const pct = (n: number) => `${Math.min(100, (n / max) * 100)}%`
  const fmt = (n: number) => E.formatAmount(n, goal.unit, goal.unitKind)
  const inStretch = stretch && profile.todayTotal >= profile.stretchLow
  return (
    <article className="today-card today-growth">
      <header>
        <span className="today-emoji">{goal.emoji}</span>
        <div className="rv-grow">
          <b>{goal.activity}</b>
          {goal.title !== goal.activity && <small>{goal.title}</small>}
        </div>
        <AttributeBadge attribute={goal.attribute} />
      </header>
      <div className="today-meter" role="img" aria-label={`Today ${fmt(profile.todayTotal)}; usual ${fmt(profile.usual)}; stretch zone ${fmt(profile.stretchLow)} to ${fmt(profile.stretchHigh)}`}>
        {stretch && <span className="today-meter__zone" style={{ left: pct(profile.stretchLow), width: `calc(${pct(profile.stretchHigh)} - ${pct(profile.stretchLow)})` }} />}
        <span className={`today-meter__fill ${inStretch ? 'is-stretch' : ''}`} style={{ width: pct(profile.todayTotal) }} />
        <span className="today-meter__usual" style={{ left: pct(profile.usual) }} />
      </div>
      <div className="today-growth__meta">
        <span>Today <b>{fmt(profile.todayTotal)}</b></span>
        <span>Usual {fmt(profile.usual)}</span>
        {stretch
          ? <span className="today-growth__stretch">🔥 {E.formatRange(profile.stretchLow, profile.stretchHigh, goal.unit, goal.unitKind)}</span>
          : <span>Any effort counts in this mode</span>}
      </div>
      <div className="today-growth__actions">
        <button type="button" className="rv-btn rv-btn--primary rv-btn--small" onClick={onLog}>＋ Log</button>
        <button type="button" className="rv-btn rv-btn--small" onClick={onProfile}>Profile{profile.logCount ? ` · ${profile.logCount} log${profile.logCount === 1 ? '' : 's'}` : ''}</button>
      </div>
    </article>
  )
}

function localClockReal(): string {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

function formatDay(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
}

function formatShort(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}
