import { useEffect, useState } from 'react'
import type { CoachProposal, CourageGoal, QuitEventType, RevampData, RevampNeedsConfirmation, RevampStateResponse } from '../../shared/types'
import * as E from '../../shared/revamp/engine'
import { isConfirmation, revampService } from '../../client/services/revampService'
import { AttributeBadge, ChoiceChips, Sheet, Spinner } from './RevampUI'

interface CardState {
  include: boolean
  amount: number | null
  touched: boolean
  otherActive: boolean
  other: string
  quitType: QuitEventType
  trigger: string | null
  anxiety: number | null
  status: 'pending' | 'done' | 'error' | 'confirm' | 'skipped'
  message?: string
  confirm?: RevampNeedsConfirmation
}

const QUIT_LABELS: Record<QuitEventType, string> = {
  clean_day: '🛡️ Stayed off it today',
  urge_resisted: '💪 Resisted an urge',
  slip: '🙏 Slipped',
}

/** Whether the coach can act on this proposal right now, and why not */
function availability(revamp: RevampData, p: CoachProposal, date: string, time: string): { ok: boolean; reason?: string; date?: string } {
  if (p.kind === 'harmful' || p.kind === 'unknown') return { ok: false }
  if (p.kind === 'routine') {
    const routine = revamp.routines.find(r => r.id === p.refId)
    if (!routine) return { ok: false, reason: 'Routine not found' }
    if (routine.checkType === 'next_morning') {
      const yesterday = E.addDays(date, -1)
      if (E.morningPrompts(revamp, date, time).some(r => r.id === routine.id)) return { ok: true, date: yesterday }
      return { ok: false, reason: "Night routines are confirmed the next morning, so this one can't be ticked yet." }
    }
    const status = E.routineStatus(revamp, routine, date, time)
    if (status.state === 'done') return { ok: false, reason: 'Already ticked today ✓' }
    if (status.state === 'off') return { ok: false, reason: 'This routine is off today' }
  }
  if (p.kind === 'quit') {
    const goal = revamp.goals.find(g => g.id === p.refId && g.kind === 'quit')
    if (!goal) return { ok: false, reason: 'Goal not found' }
  }
  return { ok: true }
}

function initialState(revamp: RevampData, p: CoachProposal, date: string, time: string): CardState {
  const actionable = availability(revamp, p, date, time).ok
  return {
    include: actionable,
    amount: typeof p.amount === 'number' && p.amount > 0 ? p.amount : null,
    touched: false,
    otherActive: false,
    other: '',
    quitType: p.quitType ?? 'clean_day',
    trigger: p.trigger ?? null,
    anxiety: p.anxiety ?? null,
    status: actionable ? 'pending' : 'skipped',
  }
}

interface CoachSheetProps {
  isOpen: boolean
  sessionId: string | null
  message: string
  proposals: CoachProposal[]
  usedAI: boolean
  revamp: RevampData
  date: string
  time: string
  onClose: () => void
  onChanged: (state: RevampStateResponse) => void
  onAddGoal: (text: string) => void
}

export default function CoachSheet({ isOpen, sessionId, message, proposals, usedAI, revamp, date, time, onClose, onChanged, onAddGoal }: CoachSheetProps) {
  const [cards, setCards] = useState<Record<string, CardState>>({})
  const [busy, setBusy] = useState(false)
  const [earned, setEarned] = useState(0)

  useEffect(() => {
    if (!isOpen) return
    setCards(Object.fromEntries(proposals.map(p => [p.id, initialState(revamp, p, date, time)])))
    setEarned(0)
    // Only reset when a new set of proposals arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, proposals])

  const update = (id: string, patch: Partial<CardState>) => setCards(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }))

  const amountFor = (state: CardState): number | null => {
    if (state.otherActive) {
      const n = Number(state.other)
      return Number.isFinite(n) && n > 0 ? n : null
    }
    return state.amount
  }

  const missing = (p: CoachProposal, state: CardState): string | null => {
    if (!state.include || state.status !== 'pending') return null
    if ((p.kind === 'growth' || p.kind === 'new_growth') && !amountFor(state)) return 'Pick an amount'
    if (p.kind === 'courage' && !state.anxiety) return 'Say how it felt'
    return null
  }

  const apply = async (p: CoachProposal, state: CardState, plausibilityConfirmed = false, amountOverride?: number) => {
    if (!sessionId) return
    const amount = amountOverride ?? amountFor(state) ?? 0
    const common = { understood: p.understood, source: 'coach' as const }
    try {
      let result: RevampStateResponse | RevampNeedsConfirmation
      if (p.kind === 'growth' && p.refId) {
        result = await revampService.log(sessionId, {
          goalId: p.refId, amount, plausibilityConfirmed, detail: p.detail,
          amountConfirmed: p.amountSource !== 'usual' || state.touched || amountOverride !== undefined, ...common,
        })
      } else if (p.kind === 'new_growth') {
        result = await revampService.newActivity(sessionId, {
          activity: p.title, emoji: p.emoji, attribute: p.attribute, unit: p.unit ?? 'min', unitKind: p.unitKind ?? 'time',
          amount, detail: p.detail, ...common,
        })
      } else if (p.kind === 'routine' && p.refId) {
        const when = availability(revamp, p, date, time)
        result = await revampService.checkIn(sessionId, p.refId, { date: when.date, answer: 'yes', source: 'coach' })
      } else if (p.kind === 'quit' && p.refId) {
        result = await revampService.quit(sessionId, {
          goalId: p.refId, type: state.quitType, trigger: state.quitType === 'slip' ? state.trigger ?? undefined : undefined, source: 'coach',
        })
      } else if (p.kind === 'courage' && p.refId && p.stepId && state.anxiety) {
        result = await revampService.courage(sessionId, { goalId: p.refId, stepId: p.stepId, anxiety: state.anxiety, ...common })
      } else {
        return
      }
      if (isConfirmation(result)) {
        update(p.id, { status: 'confirm', confirm: result })
        return
      }
      onChanged(result)
      setEarned(total => total + (result.event?.xp ?? 0))
      update(p.id, { status: 'done', message: result.event ? `+${result.event.xp} XP · ${result.event.headline}` : 'Saved' })
    } catch (e) {
      update(p.id, { status: 'error', message: e instanceof Error ? e.message : 'Could not save' })
    }
  }

  const applyAll = async () => {
    setBusy(true)
    for (const p of proposals) {
      const state = cards[p.id]
      if (state?.include && (state.status === 'pending' || state.status === 'error') && !missing(p, state)) {
        await apply(p, state)
      }
    }
    setBusy(false)
  }

  const pendingCount = proposals.filter(p => cards[p.id]?.include && ['pending', 'error'].includes(cards[p.id].status)).length
  const blocked = proposals.some(p => cards[p.id] && missing(p, cards[p.id]))
  const finished = pendingCount === 0 && !proposals.some(p => cards[p.id]?.status === 'confirm')

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      wide
      title="Here's what I understood"
      subtitle={<>“{message}”{!usedAI && <><br /><small>The AI is unavailable, so this is a simple reading. Check it before adding.</small></>}</>}
      footer={(
        <>
          {earned > 0 && <span className="rv-preview"><b>+{earned} XP</b> added to Unclaimed Rewards</span>}
          <span className="rv-grow" />
          {finished ? (
            <button type="button" className="rv-btn rv-btn--primary" onClick={onClose}>Done</button>
          ) : (
            <button type="button" className="rv-btn rv-btn--primary" disabled={busy || pendingCount === 0 || blocked} onClick={applyAll}>
              {busy ? <Spinner /> : `Add ${pendingCount} ${pendingCount === 1 ? 'item' : 'items'}`}
            </button>
          )}
        </>
      )}
    >
      <div className="rv-coach-cards">
        {proposals.length === 0 && <p className="rv-muted">I couldn't find an activity in that. Try something like "30 min run and read 20 pages".</p>}
        {proposals.map(p => {
          const state = cards[p.id]
          if (!state) return null
          const when = availability(revamp, p, date, time)
          const amount = amountFor(state)
          const goal = p.kind === 'growth' ? revamp.goals.find(g => g.id === p.refId && g.kind === 'grow') : undefined
          const preview = goal && goal.kind === 'grow' && amount
            ? E.scoreGrowth(revamp, goal, { amount, amountConfirmed: p.amountSource !== 'usual' || state.touched, date })
            : null
          const done = state.status === 'done'
          return (
            <article key={p.id} className={`rv-coach-card rv-coach-card--${p.kind} ${done ? 'is-done' : ''}`}>
              <header>
                {when.ok && !done && (
                  <input
                    type="checkbox"
                    checked={state.include}
                    aria-label={`Include ${p.title}`}
                    onChange={event => update(p.id, { include: event.target.checked })}
                  />
                )}
                <span className="rv-coach-card__emoji">{p.emoji}</span>
                <div className="rv-grow">
                  <b>{p.kind === 'new_growth' ? `New activity: ${p.title}` : p.kind === 'routine' ? `Routine: ${p.title}` : p.title}</b>
                  <small>{p.understood}{p.detail ? ` · ${p.detail}` : ''}</small>
                </div>
                {p.kind !== 'harmful' && p.kind !== 'unknown' && <AttributeBadge attribute={p.attribute} />}
              </header>

              {done && <p className="rv-ok">✓ {state.message}</p>}
              {state.status === 'error' && <p className="rv-error" role="alert">{state.message}</p>}
              {missing(p, state) && <p className="rv-hint">👉 {missing(p, state)} to add this one.</p>}
              {!when.ok && when.reason && <p className="rv-hint">{when.reason}</p>}

              {p.kind === 'harmful' && <p className="rv-care">💛 {p.note}</p>}
              {p.kind === 'unknown' && (
                <p className="rv-hint">
                  I couldn't match this to a goal or routine.{' '}
                  <button type="button" className="rv-link" onClick={() => onAddGoal(p.understood)}>Track it as a new goal</button>
                </p>
              )}

              {state.status === 'confirm' && state.confirm && (
                <div className="rv-confirm">
                  <p>🤔 {state.confirm.message}</p>
                  <div className="rv-chips">
                    <button type="button" className="rv-chip" onClick={() => apply(p, state, true)}>Yes, really</button>
                    {state.confirm.suggestions.map(s => (
                      <button key={s} type="button" className="rv-chip" onClick={() => apply(p, state, false, s)}>I meant {s} {p.unit}</button>
                    ))}
                  </div>
                </div>
              )}

              {!done && state.status !== 'confirm' && when.ok && state.include && (
                <>
                  {(p.kind === 'growth' || p.kind === 'new_growth') && (
                    <>
                      {p.amountSource === 'usual' && !state.touched && (
                        <p className="rv-hint">You didn't say how much, so I used your usual. Tap to confirm or change it.</p>
                      )}
                      {p.kind === 'new_growth' && <p className="rv-hint">✨ First log earns ×1.5 and starts tracking this activity.</p>}
                      <ChoiceChips<number>
                        label={p.question ?? 'How much?'}
                        value={state.amount}
                        onChange={value => update(p.id, { amount: value, touched: true, otherActive: false })}
                        options={[...new Set([...(p.options ?? []), ...(state.amount ? [state.amount] : [])])].sort((a, b) => a - b).map(o => ({ value: o, label: `${o} ${p.unit ?? ''}` }))}
                        other={{
                          kind: 'number',
                          unit: p.unit,
                          placeholder: 'Any amount',
                          value: state.other,
                          onChange: other => update(p.id, { other, touched: true }),
                          active: state.otherActive,
                          onActivate: () => update(p.id, { otherActive: true, touched: true }),
                        }}
                      />
                      {preview && <p className="rv-preview">+{preview.xp} XP · {preview.headline}</p>}
                    </>
                  )}

                  {p.kind === 'quit' && (
                    <>
                      <ChoiceChips<QuitEventType>
                        value={state.quitType}
                        onChange={quitType => update(p.id, { quitType })}
                        options={(Object.keys(QUIT_LABELS) as QuitEventType[]).map(t => ({ value: t, label: QUIT_LABELS[t] }))}
                      />
                      {state.quitType === 'slip' && (
                        <ChoiceChips<string>
                          label="What set it off?"
                          value={state.trigger}
                          onChange={trigger => update(p.id, { trigger })}
                          options={[...new Set([...(state.trigger ? [state.trigger] : []), ...(revamp.goals.find(g => g.id === p.refId && g.kind === 'quit') as { triggers?: string[] } | undefined)?.triggers ?? [], '😫 Stress', '🥱 Boredom'])].slice(0, 6).map(t => ({ value: t, label: t }))}
                        />
                      )}
                    </>
                  )}

                  {p.kind === 'courage' && (
                    <div className="rv-field">
                      <div className="rv-label">
                        How uncomfortable was it?{' '}
                        {(revamp.goals.find(g => g.id === p.refId) as CourageGoal | undefined)?.ladder.find(s => s.id === p.stepId)?.title}
                      </div>
                      <div className="rv-slider">
                        <input
                          type="range"
                          min={1}
                          max={10}
                          value={state.anxiety ?? 5}
                          onChange={event => update(p.id, { anxiety: Number(event.target.value) })}
                        />
                        <span className="rv-slider__value">{state.anxiety ? `${state.anxiety}/10` : 'Slide to answer'}</span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </article>
          )
        })}
      </div>
    </Sheet>
  )
}
