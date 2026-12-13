import { useEffect, useState } from 'react'
import type { Attribute, GoalSuggestion, GoalSuggestionKind, RevampGoal, UnitKind } from '../../shared/types'
import { heuristicGoalSuggestion, round1 } from '../../shared/revamp/engine'
import { revampService, type GoalInput, type RoutineInput } from '../../client/services/revampService'
import { AttributePicker, ChoiceChips, EmojiField, Sheet, Spinner } from './RevampUI'
import { RoutineFields } from './RoutineSheet'
import { routineDraftError, routineDraftFrom, routineDraftToInput, type RoutineDraft } from './routineDraft'

const KINDS: Array<{ value: GoalSuggestionKind; label: string; hint: string }> = [
  { value: 'grow', label: '🌱 Grow', hint: 'Do more of it or get better at it' },
  { value: 'routine', label: '🔁 Routine', hint: 'A steady daily habit' },
  { value: 'quit', label: '🛡️ Quit', hint: 'Stay off something' },
  { value: 'courage', label: '🦁 Courage', hint: 'Face something uncomfortable' },
]

const EXAMPLES = [
  'Do more push-ups',
  'Read 20 pages a day',
  'Stop doom-scrolling at night',
  'Speak up in meetings',
  'In bed by 11 pm',
  'Practise guitar',
]

interface Draft {
  kind: GoalSuggestionKind
  title: string
  emoji: string
  attribute: Attribute
  reason?: string
  activity: string
  unit: string
  unitKind: UnitKind
  usualQuestion: string
  usualOptions: number[]
  usual: number | null
  usualOther: string
  usualOtherActive: boolean
  triggers: string[]
  steps: Array<{ id?: string; title: string; expectedAnxiety: number }>
  routine: RoutineDraft
}

function draftFromSuggestion(s: GoalSuggestion): Draft {
  const usualOptions = s.grow?.usualOptions ?? []
  return {
    kind: s.kind,
    title: s.title,
    emoji: s.emoji,
    attribute: s.attribute,
    reason: s.reason,
    activity: s.grow?.activity ?? s.title,
    unit: s.grow?.unit ?? 'min',
    unitKind: s.grow?.unitKind ?? 'time',
    usualQuestion: s.grow?.usualQuestion ?? 'How much is usual for you?',
    usualOptions,
    usual: usualOptions.length ? usualOptions[Math.min(1, usualOptions.length - 1)] : null,
    usualOther: '',
    usualOtherActive: false,
    triggers: s.quit?.triggerOptions ?? [],
    steps: s.courage?.steps ?? [{ title: '', expectedAnxiety: 4 }],
    routine: routineDraftFrom({
      title: s.routine?.title ?? s.title,
      emoji: s.emoji,
      attribute: s.attribute,
      checkType: s.routine?.checkType ?? 'anytime',
      time: s.routine?.time,
      days: s.routine?.days,
      question: s.routine?.question,
    }),
  }
}

function draftFromGoal(goal: RevampGoal): Draft {
  const base = draftFromSuggestion(heuristicGoalSuggestion(goal.title))
  const common = { ...base, kind: goal.kind as GoalSuggestionKind, title: goal.title, emoji: goal.emoji, attribute: goal.attribute, reason: undefined }
  if (goal.kind === 'grow') {
    return { ...common, activity: goal.activity, unit: goal.unit, unitKind: goal.unitKind, usual: goal.usual, usualOptions: [], usualOther: String(goal.usual), usualOtherActive: true }
  }
  if (goal.kind === 'quit') return { ...common, triggers: goal.triggers }
  return { ...common, steps: goal.ladder.map(s => ({ id: s.id, title: s.title, expectedAnxiety: s.expectedAnxiety })) }
}

interface GoalSheetProps {
  isOpen: boolean
  sessionId: string | null
  goal?: RevampGoal | null
  initialText?: string
  /** Opens the list of suggestions from the user's existing long-term goals */
  fromProfile?: boolean
  onClose: () => void
  onSaveGoal: (goal: GoalInput) => Promise<void>
  onSaveRoutine: (routine: RoutineInput) => Promise<void>
  onDeleteGoal?: (goalId: string) => Promise<void>
}

export default function GoalSheet({
  isOpen, sessionId, goal, initialText, fromProfile, onClose, onSaveGoal, onSaveRoutine, onDeleteGoal,
}: GoalSheetProps) {
  const [step, setStep] = useState<'describe' | 'list' | 'setup'>('describe')
  const [text, setText] = useState('')
  const [suggestions, setSuggestions] = useState<GoalSuggestion[]>([])
  const [added, setAdded] = useState<string[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [usedAI, setUsedAI] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const suggest = async (options: { text?: string; fromProfile?: boolean }) => {
    if (!sessionId) return
    setError('')
    setBusy(true)
    try {
      const result = await revampService.suggestGoal(sessionId, options)
      setUsedAI(result.usedAI)
      if (options.fromProfile) {
        setSuggestions(result.suggestions)
        setStep('list')
      } else if (result.suggestions[0]) {
        setDraft(draftFromSuggestion(result.suggestions[0]))
        setStep('setup')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not get suggestions')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!isOpen) return
    setError('')
    setAdded([])
    if (goal) {
      setDraft(draftFromGoal(goal))
      setStep('setup')
      return
    }
    setText(initialText ?? '')
    setDraft(null)
    setStep('describe')
    if (fromProfile) void suggest({ fromProfile: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, goal, initialText, fromProfile])

  const switchKind = (kind: GoalSuggestionKind) => {
    if (!draft || draft.kind === kind) return
    // Discipline only fits fixed-per-day kinds; quit goals default to it
    const attribute = kind === 'quit' ? 'Discipline'
      : (kind === 'grow' || kind === 'courage') && draft.attribute === 'Discipline' ? 'Intelligence'
        : draft.attribute
    setDraft({ ...draftForKind(draft.title, kind), title: draft.title, emoji: draft.emoji, attribute })
  }

  const set = (patch: Partial<Draft>) => setDraft(prev => (prev ? { ...prev, ...patch } : prev))

  const save = async () => {
    if (!draft) return
    setError('')
    let goalInput: GoalInput | null = null
    if (!draft.title.trim()) return setError('Give the goal a name.')
    if (draft.kind === 'routine') {
      const problem = routineDraftError(draft.routine)
      if (problem) return setError(problem)
    } else if (draft.kind === 'grow') {
      const usual = draft.usualOtherActive ? Number(draft.usualOther) : draft.usual
      if (!draft.activity.trim() || !draft.unit.trim()) return setError('Say what you log and its unit.')
      if (!usual || !(usual > 0)) return setError('Pick your usual amount, or use ✏️ Other.')
      goalInput = {
        kind: 'grow', id: goal?.id, title: draft.title, activity: draft.activity, emoji: draft.emoji,
        attribute: draft.attribute, unit: draft.unit, unitKind: draft.unitKind, usual: round1(usual),
      }
    } else if (draft.kind === 'quit') {
      goalInput = { kind: 'quit', id: goal?.id, title: draft.title, emoji: draft.emoji, attribute: draft.attribute, triggers: draft.triggers }
    } else {
      const ladder = draft.steps.filter(s => s.title.trim())
      if (ladder.length === 0) return setError('Add at least one step.')
      goalInput = { kind: 'courage', id: goal?.id, title: draft.title, emoji: draft.emoji, attribute: draft.attribute, ladder }
    }
    setBusy(true)
    try {
      if (draft.kind === 'routine') await onSaveRoutine(routineDraftToInput(draft.routine))
      else if (goalInput) await onSaveGoal(goalInput)
      if (suggestions.length && !goal) {
        setAdded(prev => [...prev, draft.title])
        setStep('list')
      } else {
        onClose()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!goal || !onDeleteGoal) return
    setBusy(true)
    try {
      await onDeleteGoal(goal.id)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove the goal')
    } finally {
      setBusy(false)
    }
  }

  const footer = step === 'setup' && draft ? (
    <>
      {goal && onDeleteGoal && <button type="button" className="rv-btn rv-btn--danger" onClick={remove} disabled={busy}>Remove</button>}
      {!goal && <button type="button" className="rv-btn" onClick={() => setStep(suggestions.length ? 'list' : 'describe')} disabled={busy}>← Back</button>}
      <span className="rv-grow" />
      {error && <span className="rv-error" role="alert">{error}</span>}
      <button type="button" className="rv-btn rv-btn--primary" onClick={save} disabled={busy}>
        {busy ? <Spinner /> : goal ? 'Save' : 'Add to Today'}
      </button>
    </>
  ) : step === 'describe' ? (
    <>
      <span className="rv-grow" />
      {error && <span className="rv-error" role="alert">{error}</span>}
      <button type="button" className="rv-btn rv-btn--primary" disabled={busy || text.trim().length < 3} onClick={() => suggest({ text })}>
        {busy ? <Spinner /> : 'Suggest how to track it'}
      </button>
    </>
  ) : (
    <>
      <span className="rv-grow" />
      {error && <span className="rv-error" role="alert">{error}</span>}
      <button type="button" className="rv-btn rv-btn--primary" onClick={onClose}>Done</button>
    </>
  )

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      wide
      title={goal ? 'Edit goal' : step === 'list' ? 'Suggestions from your goals' : 'Add a goal'}
      subtitle={goal ? undefined : step === 'list'
        ? 'Read from the goals you wrote when you signed up. Set up the ones you want.'
        : 'Any goal, in your own words. The coach suggests how to track it; you decide.'}
      footer={footer}
    >
      {step === 'describe' && (
        <div className="rv-form">
          <label className="rv-field">
            <span className="rv-label">What do you want to work on?</span>
            <textarea
              rows={3}
              maxLength={600}
              value={text}
              autoFocus
              placeholder='e.g. "stop biting my nails", "practise piano daily", "talk to new people at the gym"'
              onChange={event => setText(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && text.trim().length >= 3) void suggest({ text })
              }}
            />
          </label>
          <div className="rv-chips">
            {EXAMPLES.map(example => (
              <button key={example} type="button" className="rv-chip rv-chip--ghost" onClick={() => setText(example)}>{example}</button>
            ))}
          </div>
          <div className="rv-divider"><span>or pick the type yourself</span></div>
          <div className="rv-chips">
            {KINDS.map(kind => (
              <button
                key={kind.value}
                type="button"
                className="rv-chip"
                title={kind.hint}
                disabled={text.trim().length < 3}
                onClick={() => {
                  setDraft(draftForKind(text, kind.value))
                  setStep('setup')
                }}
              >
                {kind.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {step === 'list' && (
        <div className="rv-suggestions">
          {busy && <p className="rv-muted"><Spinner /> Reading your goals…</p>}
          {!busy && suggestions.length === 0 && <p className="rv-muted">No suggestions yet. Add a goal in your own words instead.</p>}
          {!usedAI && suggestions.length > 0 && <p className="rv-hint">The AI is unavailable, so these are simple guesses. Adjust them freely.</p>}
          {suggestions.map(s => {
            const isAdded = added.includes(s.title)
            return (
              <article key={s.title} className={`rv-suggestion ${isAdded ? 'is-added' : ''}`}>
                <span className="rv-suggestion__emoji">{s.emoji}</span>
                <div className="rv-grow">
                  <div className="rv-suggestion__kind">{KINDS.find(k => k.value === s.kind)?.label}</div>
                  <b>{s.title}</b>
                  {s.reason && <p>{s.reason}</p>}
                </div>
                <button
                  type="button"
                  className="rv-btn rv-btn--small"
                  disabled={isAdded}
                  onClick={() => { setDraft(draftFromSuggestion(s)); setStep('setup') }}
                >
                  {isAdded ? '✓ Added' : 'Set up'}
                </button>
              </article>
            )
          })}
          {suggestions.length > 0 && (
            <button type="button" className="rv-link" onClick={() => { setSuggestions([]); setStep('describe') }}>
              ＋ Write a different goal
            </button>
          )}
        </div>
      )}

      {step === 'setup' && draft && (
        <div className="rv-form">
          {!goal && (
            <ChoiceChips<GoalSuggestionKind>
              label="What kind of goal is it?"
              value={draft.kind}
              onChange={switchKind}
              options={KINDS.map(k => ({ value: k.value, label: k.label, hint: k.hint }))}
            />
          )}
          {draft.reason && <p className="rv-reason">💡 {draft.reason}{!usedAI ? ' (simple guess)' : ''}</p>}

          {draft.kind === 'routine' ? (
            <RoutineFields draft={draft.routine} onChange={routine => set({ routine, title: routine.title })} />
          ) : (
            <>
              <div className="rv-row">
                <EmojiField value={draft.emoji} onChange={emoji => set({ emoji })} />
                <label className="rv-field rv-grow">
                  <span className="rv-label">{draft.kind === 'quit' ? 'What are you staying off?' : 'Goal'}</span>
                  <input value={draft.title} maxLength={100} onChange={event => set({ title: event.target.value })} />
                </label>
              </div>

              {draft.kind === 'grow' && (
                <>
                  <div className="rv-row">
                    <label className="rv-field rv-grow">
                      <span className="rv-label">What do you log?</span>
                      <input value={draft.activity} maxLength={60} placeholder="e.g. Push-ups, Reading, Piano" onChange={event => set({ activity: event.target.value })} />
                    </label>
                    <label className="rv-field">
                      <span className="rv-label">Unit</span>
                      <input value={draft.unit} maxLength={20} placeholder="reps, min, km, pages" onChange={event => set({ unit: event.target.value })} style={{ width: 120 }} />
                    </label>
                    <label className="rv-field">
                      <span className="rv-label">Measured as</span>
                      <select value={draft.unitKind} onChange={event => set({ unitKind: event.target.value as UnitKind })}>
                        <option value="count">a count</option>
                        <option value="time">time</option>
                        <option value="distance">distance</option>
                      </select>
                    </label>
                  </div>
                  <ChoiceChips<number>
                    label={draft.usualQuestion}
                    value={draft.usual}
                    onChange={usual => set({ usual, usualOtherActive: false })}
                    options={draft.usualOptions.map(o => ({ value: o, label: `${o} ${draft.unit}` }))}
                    other={{
                      kind: 'number',
                      unit: draft.unit,
                      placeholder: 'Your usual amount',
                      value: draft.usualOther,
                      onChange: usualOther => set({ usualOther }),
                      active: draft.usualOtherActive || draft.usualOptions.length === 0,
                      onActivate: () => set({ usualOtherActive: true }),
                    }}
                  />
                  <p className="rv-hint">Your usual is today's normal, not a target. It moves up as you improve.</p>
                </>
              )}

              {draft.kind === 'quit' && (
                <div className="rv-field">
                  <div className="rv-label">Common triggers (you can add your own when you log a slip)</div>
                  <div className="rv-chips">
                    {draft.triggers.map(trigger => (
                      <button
                        key={trigger}
                        type="button"
                        className="rv-chip is-on"
                        title="Remove"
                        onClick={() => set({ triggers: draft.triggers.filter(t => t !== trigger) })}
                      >
                        {trigger} ×
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {draft.kind === 'courage' && (
                <div className="rv-field">
                  <div className="rv-label">Your ladder, from least to most uncomfortable</div>
                  <ol className="rv-ladder-edit">
                    {draft.steps.map((s, i) => (
                      <li key={s.id ?? i}>
                        <input
                          value={s.title}
                          maxLength={100}
                          placeholder={i === 0 ? 'Something small you could do this week' : 'A harder step'}
                          onChange={event => set({ steps: draft.steps.map((x, j) => (j === i ? { ...x, title: event.target.value } : x)) })}
                        />
                        <label className="rv-ladder-edit__anxiety" title="How scary it feels now (1–10)">
                          😬
                          <select
                            value={s.expectedAnxiety}
                            onChange={event => set({ steps: draft.steps.map((x, j) => (j === i ? { ...x, expectedAnxiety: Number(event.target.value) } : x)) })}
                          >
                            {Array.from({ length: 10 }, (_, n) => n + 1).map(n => <option key={n} value={n}>{n}</option>)}
                          </select>
                        </label>
                        <button
                          type="button"
                          className="rv-icon-btn"
                          aria-label="Remove step"
                          disabled={draft.steps.length === 1}
                          onClick={() => set({ steps: draft.steps.filter((_, j) => j !== i) })}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ol>
                  {draft.steps.length < 12 && (
                    <button type="button" className="rv-link" onClick={() => set({ steps: [...draft.steps, { title: '', expectedAnxiety: Math.min(10, (draft.steps.at(-1)?.expectedAnxiety ?? 4) + 1) }] })}>
                      ＋ Add a step
                    </button>
                  )}
                </div>
              )}

              <AttributePicker
                value={draft.attribute}
                onChange={attribute => set({ attribute })}
                allowDiscipline={draft.kind === 'quit'}
              />
            </>
          )}
        </div>
      )}
    </Sheet>
  )
}

/** Picking a type by hand uses the offline guess for that type, keeping the user's words as the title */
function draftForKind(text: string, kind: GoalSuggestionKind): Draft {
  const guess = heuristicGoalSuggestion(text)
  const suggestion: GoalSuggestion = guess.kind === kind ? guess : { ...guess, kind }
  if (kind === 'grow' && !suggestion.grow) {
    suggestion.grow = { activity: suggestion.title, unit: 'min', unitKind: 'time', usualQuestion: 'How long is a usual session for you?', usualOptions: [10, 20, 30, 45] }
  }
  if (kind === 'routine' && !suggestion.routine) {
    suggestion.routine = { title: suggestion.title, checkType: 'anytime', days: [0, 1, 2, 3, 4, 5, 6] }
  }
  if (kind === 'courage' && !suggestion.courage) {
    suggestion.courage = { steps: [{ title: '', expectedAnxiety: 3 }, { title: '', expectedAnxiety: 6 }] }
  }
  if (kind === 'quit' && !suggestion.quit) {
    suggestion.quit = { triggerOptions: ['😫 Stress', '🥱 Boredom', '🎉 Social plans', '🌙 Late night'] }
  }
  return { ...draftFromSuggestion(suggestion), reason: undefined }
}
