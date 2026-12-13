import { useEffect, useMemo, useState } from 'react'
import type {
  CourageGoal,
  GrowthGoal,
  LifeModeKind,
  ModeRules,
  QuitGoal,
  RevampData,
  RevampEvent,
  RevampNeedsConfirmation,
  ScoreVerdict,
} from '../../shared/types'
import * as E from '../../shared/revamp/engine'
import { ChoiceChips, Sheet, Spinner } from './RevampUI'
import { useTeachingBubbles } from './bubbleContext'

const errorText = (e: unknown, fallback: string): string => (e instanceof Error ? e.message : fallback)

// ─── Growth log ────────────────────────────────────────────────────────────

export interface LogSubmit {
  amount: number
  plausibilityConfirmed?: boolean
  detail?: string
  note?: string
}

interface LogSheetProps {
  isOpen: boolean
  goal: GrowthGoal | null
  revamp: RevampData
  date: string
  onClose: () => void
  /** Resolves with a confirmation request for unlikely amounts, otherwise null */
  onSubmit: (payload: LogSubmit) => Promise<RevampNeedsConfirmation | null>
}

export function LogSheet({ isOpen, goal, revamp, date, onClose, onSubmit }: LogSheetProps) {
  const { request } = useTeachingBubbles()
  const profile = useMemo(() => (goal ? E.growthProfile(revamp, goal, date) : null), [goal, revamp, date])
  const [amount, setAmount] = useState<number | null>(null)
  const [otherActive, setOtherActive] = useState(false)
  const [other, setOther] = useState('')
  const [detail, setDetail] = useState('')
  const [note, setNote] = useState('')
  const [confirm, setConfirm] = useState<RevampNeedsConfirmation | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen || !profile) return
    setAmount(profile.usual)
    setOtherActive(false)
    setOther('')
    setDetail('')
    setNote('')
    setConfirm(null)
    setError('')
    request('log-options')
  }, [isOpen, goal?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!goal || !profile) return null

  const options = [...new Set([...E.amountOptions(profile.usual, goal.unitKind), profile.stretchHigh])].sort((a, b) => a - b)
  const chosen = otherActive ? Number(other) : amount
  const valid = typeof chosen === 'number' && Number.isFinite(chosen) && chosen > 0
  const preview = valid ? E.scoreGrowth(revamp, goal, { amount: chosen as number, amountConfirmed: true, date }) : null

  const submit = async (value: number, plausibilityConfirmed = false) => {
    setBusy(true)
    setError('')
    try {
      const result = await onSubmit({ amount: value, plausibilityConfirmed, detail: detail || undefined, note: note || undefined })
      if (result) setConfirm(result)
      else onClose()
    } catch (e) {
      setError(errorText(e, 'Could not log it'))
    } finally {
      setBusy(false)
    }
  }

  const unitLabel = (n: number): string => {
    const tag = n === profile.usual ? ' · usual' : n >= profile.stretchLow ? ' 🔥' : ''
    return `${E.formatAmount(n, goal.unit, goal.unitKind)}${tag}`
  }

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={`${goal.emoji} Log ${goal.activity.toLowerCase()}`}
      subtitle={`Your usual: ${E.formatAmount(profile.usual, goal.unit, goal.unitKind)} · stretch zone ${E.formatRange(profile.stretchLow, profile.stretchHigh, goal.unit, goal.unitKind)}`}
      footer={confirm ? undefined : (
        <>
          {preview && (
            <span className="rv-preview">
              <b>+{preview.xp} XP</b> · {preview.shards} 💎 · {preview.headline}
            </span>
          )}
          <span className="rv-grow" />
          {error && <span className="rv-error" role="alert">{error}</span>}
          <button type="button" className="rv-btn rv-btn--primary" disabled={!valid || busy} onClick={() => submit(chosen as number)}>
            {busy ? <Spinner /> : 'Log it'}
          </button>
        </>
      )}
    >
      {confirm ? (
        <div className="rv-confirm" role="alert">
          <p>🤔 {confirm.message}</p>
          <div className="rv-chips">
            <button type="button" className="rv-chip" disabled={busy} onClick={() => submit(chosen as number, true)}>
              Yes, really {E.formatAmount(chosen as number, goal.unit, goal.unitKind)}
            </button>
            {confirm.suggestions.map(s => (
              <button key={s} type="button" className="rv-chip" disabled={busy} onClick={() => submit(s)}>
                I meant {E.formatAmount(s, goal.unit, goal.unitKind)}
              </button>
            ))}
            <button type="button" className="rv-chip rv-chip--other" onClick={() => { setConfirm(null); setOtherActive(true) }}>
              ✏️ Other…
            </button>
          </div>
          <p className="rv-hint">If it's real, you get up to your stretch limit now; the rest is held until it's verified.</p>
          {error && <p className="rv-error" role="alert">{error}</p>}
        </div>
      ) : (
        <div className="rv-form">
          <ChoiceChips<number>
            bubble="log-options"
            label={E.amountQuestion(goal)}
            value={amount}
            onChange={value => { setAmount(value); setOtherActive(false) }}
            options={options.map(o => ({ value: o, label: unitLabel(o) }))}
            other={{
              kind: 'number',
              unit: goal.unit,
              placeholder: 'Any amount',
              value: other,
              onChange: setOther,
              active: otherActive,
              onActivate: () => setOtherActive(true),
            }}
          />
          <label className="rv-field">
            <span className="rv-label">Details (optional)</span>
            <input value={detail} maxLength={300} placeholder="e.g. 4 sets, decline, 10 kg vest, hilly route" onChange={event => setDetail(event.target.value)} />
          </label>
          <label className="rv-field">
            <span className="rv-label">How did it feel? (optional)</span>
            <input value={note} maxLength={500} placeholder="In your own words, e.g. my arms were shaking by the end" onChange={event => setNote(event.target.value)} />
          </label>
          {preview && (
            <details className="rv-why-inline">
              <summary>How this would be scored</summary>
              <ul>{preview.explanation.map(line => <li key={line.label}><span>{line.label}</span><b>{line.value}</b></li>)}</ul>
            </details>
          )}
        </div>
      )}
    </Sheet>
  )
}

// ─── Quit: slip ────────────────────────────────────────────────────────────

const DEFAULT_TRIGGERS = ['😫 Stress', '🥱 Boredom', '🎉 Social plans', '🌙 Late night']

export function SlipSheet({ isOpen, goal, paused, onClose, onSubmit }: {
  isOpen: boolean
  goal: QuitGoal | null
  paused: boolean
  onClose: () => void
  onSubmit: (payload: { trigger?: string; note?: string }) => Promise<void>
}) {
  const [trigger, setTrigger] = useState<string | null>(null)
  const [otherActive, setOtherActive] = useState(false)
  const [other, setOther] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen) return
    setTrigger(null)
    setOtherActive(false)
    setOther('')
    setNote('')
    setError('')
  }, [isOpen])

  if (!goal) return null
  const triggers = [...new Set([...goal.triggers, ...DEFAULT_TRIGGERS])].slice(0, 6)
  const newStreak = paused ? goal.streak : Math.floor(goal.streak * E.STREAK_DECAY)

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      await onSubmit({ trigger: otherActive ? other.trim() || undefined : trigger ?? undefined, note: note || undefined })
      onClose()
    } catch (e) {
      setError(errorText(e, 'Could not log it'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={`${goal.emoji} Slipped on ${goal.title.toLowerCase()}`}
      subtitle="Thanks for being honest. One bad moment doesn't erase the work."
      footer={(
        <>
          <span className="rv-preview"><b>+2 XP</b> for honesty · streak {goal.streak} → {newStreak}{paused ? ' (protected)' : ' (not reset)'}</span>
          <span className="rv-grow" />
          {error && <span className="rv-error" role="alert">{error}</span>}
          <button type="button" className="rv-btn rv-btn--primary" disabled={busy} onClick={submit}>{busy ? <Spinner /> : 'Log the slip'}</button>
        </>
      )}
    >
      <div className="rv-form">
        <ChoiceChips<string>
          label="What set it off? (optional, it helps spot patterns)"
          value={trigger}
          onChange={value => { setTrigger(value); setOtherActive(false) }}
          options={triggers.map(t => ({ value: t, label: t }))}
          other={{
            kind: 'text',
            placeholder: 'In your own words',
            value: other,
            onChange: setOther,
            active: otherActive,
            onActivate: () => setOtherActive(true),
          }}
        />
        <label className="rv-field">
          <span className="rv-label">Anything else? (optional)</span>
          <input value={note} maxLength={500} onChange={event => setNote(event.target.value)} placeholder="What might help next time?" />
        </label>
      </div>
    </Sheet>
  )
}

// ─── Courage ───────────────────────────────────────────────────────────────

const ANXIETY_LABELS = ['', 'Easy', 'Barely', 'A bit awkward', 'Uneasy', 'Nervous', 'Quite nervous', 'Scary', 'Very scary', 'Terrifying', 'Hardest ever']

export function CourageSheet({ isOpen, goal, revamp, onClose, onSubmit }: {
  isOpen: boolean
  goal: CourageGoal | null
  revamp: RevampData
  onClose: () => void
  onSubmit: (payload: { stepId: string; anxiety: number; note?: string }) => Promise<void>
}) {
  const progress = useMemo(() => (goal ? E.courageProgress(revamp, goal) : null), [goal, revamp])
  const [stepId, setStepId] = useState<string | null>(null)
  const [anxiety, setAnxiety] = useState(5)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen || !goal) return
    const current = progress?.currentStep ?? goal.ladder.at(-1)
    setStepId(current?.id ?? null)
    setAnxiety(current?.expectedAnxiety ?? 5)
    setNote('')
    setError('')
  }, [isOpen, goal?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!goal) return null
  const step = goal.ladder.find(s => s.id === stepId) ?? goal.ladder[0]
  const preview = step ? E.scoreCourage(revamp, goal, step, anxiety) : null

  const submit = async () => {
    if (!step) return
    setBusy(true)
    setError('')
    try {
      await onSubmit({ stepId: step.id, anxiety, note: note || undefined })
      onClose()
    } catch (e) {
      setError(errorText(e, 'Could not log it'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={`${goal.emoji} You did it!`}
      subtitle={goal.title}
      footer={(
        <>
          {preview && <span className="rv-preview"><b>+{preview.xp} XP</b> · {preview.shards} 💎 · {preview.headline}</span>}
          <span className="rv-grow" />
          {error && <span className="rv-error" role="alert">{error}</span>}
          <button type="button" className="rv-btn rv-btn--primary" disabled={busy || !step} onClick={submit}>{busy ? <Spinner /> : 'Save'}</button>
        </>
      )}
    >
      <div className="rv-form">
        <ChoiceChips<string>
          label="Which step?"
          value={step?.id ?? null}
          onChange={setStepId}
          options={goal.ladder.map((s, i) => ({ value: s.id, label: `${i + 1}. ${s.title}` }))}
        />
        <div className="rv-field">
          <div className="rv-label">How uncomfortable did it feel?</div>
          <div className="rv-slider">
            <input
              type="range"
              min={1}
              max={10}
              value={anxiety}
              aria-valuetext={`${anxiety} out of 10, ${ANXIETY_LABELS[anxiety]}`}
              onChange={event => setAnxiety(Number(event.target.value))}
            />
            <span className="rv-slider__value">{anxiety}/10 · {ANXIETY_LABELS[anxiety]}</span>
          </div>
          <small className="rv-hint">Scarier means more XP. As a step gets easier, its reward falls and the next step is suggested.</small>
        </div>
        <label className="rv-field">
          <span className="rv-label">What happened? (optional)</span>
          <input value={note} maxLength={500} onChange={event => setNote(event.target.value)} placeholder="e.g. my voice shook but I finished" />
        </label>
      </div>
    </Sheet>
  )
}

// ─── Life mode ─────────────────────────────────────────────────────────────

export interface ModeSubmit {
  kind: LifeModeKind
  label?: string
  emoji?: string
  days?: number
  rules?: Partial<ModeRules>
}

export function ModeSheet({ isOpen, revamp, date, onClose, onSubmit }: {
  isOpen: boolean
  revamp: RevampData
  date: string
  onClose: () => void
  onSubmit: (payload: ModeSubmit) => Promise<void>
}) {
  const current = E.modeOn(revamp, date)
  const [kind, setKind] = useState<LifeModeKind>('sick')
  const [days, setDays] = useState(3)
  const [label, setLabel] = useState('')
  const [emoji, setEmoji] = useState('✏️')
  const [rules, setRules] = useState<ModeRules>(E.CUSTOM_MODE_RULES)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen) return
    const start = current.kind === 'normal' ? 'sick' : current.kind
    setKind(start)
    setDays(E.MODE_PRESETS.find(p => p.kind === start)?.days ?? 5)
    setLabel(current.kind === 'custom' ? current.label : '')
    setEmoji(current.kind === 'custom' ? current.emoji : '✏️')
    setRules(E.CUSTOM_MODE_RULES)
    setError('')
  }, [isOpen]) // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (next: LifeModeKind) => {
    setKind(next)
    const preset = E.MODE_PRESETS.find(p => p.kind === next)
    if (preset) setDays(Math.max(1, preset.days))
  }

  const submit = async (payload: ModeSubmit) => {
    setBusy(true)
    setError('')
    try {
      await onSubmit(payload)
      onClose()
    } catch (e) {
      setError(errorText(e, 'Could not change the mode'))
    } finally {
      setBusy(false)
    }
  }

  const daysLeft = current.until ? E.daysBetween(date, current.until) + 1 : 0

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title="How's today?"
      subtitle="Tell the app why today is different. Rules change for a few days, then go back to normal on their own."
      footer={(
        <>
          {current.kind !== 'normal' && (
            <button type="button" className="rv-btn" disabled={busy} onClick={() => submit({ kind: 'normal' })}>End {current.label.toLowerCase()} mode</button>
          )}
          <span className="rv-grow" />
          {error && <span className="rv-error" role="alert">{error}</span>}
          <button
            type="button"
            className="rv-btn rv-btn--primary"
            disabled={busy || (kind === 'custom' && !label.trim())}
            onClick={() => submit(kind === 'custom' ? { kind, label: label.trim(), emoji, days, rules } : { kind, days })}
          >
            {busy ? <Spinner /> : `Start for ${days} day${days === 1 ? '' : 's'}`}
          </button>
        </>
      )}
    >
      <div className="rv-form">
        {current.kind !== 'normal' && (
          <p className="rv-reason">Now: {current.emoji} <b>{current.label}</b> · {daysLeft} day{daysLeft === 1 ? '' : 's'} left · {E.describeRules(current.rules)}</p>
        )}
        <div className="rv-modes" role="radiogroup" aria-label="Mode">
          {E.MODE_PRESETS.filter(p => p.kind !== 'normal').map(preset => (
            <button
              key={preset.kind}
              type="button"
              role="radio"
              aria-checked={kind === preset.kind}
              className={`rv-mode ${kind === preset.kind ? 'is-on' : ''}`}
              onClick={() => choose(preset.kind)}
            >
              <span className="rv-mode__emoji">{preset.emoji}</span>
              <b>{preset.label}</b>
              <small>{preset.description}</small>
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={kind === 'custom'}
            className={`rv-mode ${kind === 'custom' ? 'is-on' : ''}`}
            onClick={() => choose('custom')}
          >
            <span className="rv-mode__emoji">✏️</span>
            <b>Other…</b>
            <small>Wedding week, night shifts, new baby… your rules</small>
          </button>
        </div>

        {kind === 'custom' && (
          <div className="rv-custom-mode">
            <div className="rv-row">
              <label className="rv-field rv-field--emoji">
                <span className="rv-label">Icon</span>
                <input value={emoji} maxLength={4} onChange={event => setEmoji(event.target.value)} />
              </label>
              <label className="rv-field rv-grow">
                <span className="rv-label">What's going on?</span>
                <input value={label} maxLength={40} placeholder='e.g. "Wedding week", "Night shifts"' onChange={event => setLabel(event.target.value)} autoFocus />
              </label>
            </div>
            <div className="rv-toggles">
              <label><input type="checkbox" checked={rules.pauseStreaks} onChange={event => setRules({ ...rules, pauseStreaks: event.target.checked })} /> Protect my streaks</label>
              <label><input type="checkbox" checked={rules.routinesOptional} onChange={event => setRules({ ...rules, routinesOptional: event.target.checked })} /> Routines are optional</label>
              <label><input type="checkbox" checked={!rules.stretchTargets} onChange={event => setRules({ ...rules, stretchTargets: !event.target.checked })} /> No stretch targets</label>
              <label><input type="checkbox" checked={rules.gentleMultiplier > 1} onChange={event => setRules({ ...rules, gentleMultiplier: event.target.checked ? 1.2 : 1 })} /> Gentle effort counts more (×1.2)</label>
            </div>
          </div>
        )}

        <div className="rv-field">
          <div className="rv-label">For how long?</div>
          <div className="rv-stepper">
            <button type="button" className="rv-icon-btn" aria-label="Fewer days" onClick={() => setDays(d => Math.max(1, d - 1))}>−</button>
            <span>{days} day{days === 1 ? '' : 's'}</span>
            <button type="button" className="rv-icon-btn" aria-label="More days" onClick={() => setDays(d => Math.min(30, d + 1))}>＋</button>
          </div>
          <small className="rv-hint">Coming back after 3+ days earns a comeback bonus on your next growth log.</small>
        </div>
      </div>
    </Sheet>
  )
}

// ─── Why this score? ───────────────────────────────────────────────────────

const VERDICTS: Array<{ value: ScoreVerdict; label: string }> = [
  { value: 'easier', label: '😌 It was easier than that' },
  { value: 'right', label: '👍 About right' },
  { value: 'harder', label: '😤 It was harder than that' },
]

export function RewardSheet({ isOpen, event, canUndo, onClose, onVerdict, onUndo }: {
  isOpen: boolean
  event: RevampEvent | null
  canUndo: boolean
  onClose: () => void
  onVerdict: (verdict: ScoreVerdict, note?: string) => Promise<void>
  onUndo: () => Promise<void>
}) {
  const [verdict, setVerdict] = useState<ScoreVerdict | null>(null)
  const [noteActive, setNoteActive] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    setVerdict(event?.verdict ?? null)
    setNote(event?.verdictNote ?? '')
    setNoteActive(!!event?.verdictNote)
    setSaved(false)
    setError('')
  }, [isOpen, event?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!event) return null

  const run = async (task: () => Promise<void>, close: boolean) => {
    setBusy(true)
    setError('')
    try {
      await task()
      if (close) onClose()
      else setSaved(true)
    } catch (e) {
      setError(errorText(e, 'Could not save'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title="Why this score?"
      subtitle={`${event.emoji} ${event.title}`}
      footer={(
        <>
          {canUndo && <button type="button" className="rv-btn rv-btn--danger" disabled={busy} onClick={() => run(onUndo, true)}>Undo this</button>}
          <span className="rv-grow" />
          {error && <span className="rv-error" role="alert">{error}</span>}
          {saved && <span className="rv-ok">✓ Thanks, noted</span>}
          <button
            type="button"
            className="rv-btn rv-btn--primary"
            disabled={busy || (!verdict && !note.trim())}
            onClick={() => run(() => onVerdict(verdict ?? 'right', note.trim() || undefined), false)}
          >
            {busy ? <Spinner /> : 'Send feedback'}
          </button>
        </>
      )}
    >
      <div className="rv-form">
        <div className="rv-score">
          <b>+{event.xp} XP</b>
          <span>{event.shards} 💎</span>
          <span className="rv-score__headline">{event.headline}</span>
        </div>
        {event.understood && (
          <div className="rv-field">
            <div className="rv-label">What I understood</div>
            <p className="rv-understood">“{event.understood}”</p>
          </div>
        )}
        {event.note && <p className="rv-hint">Your note: {event.note}</p>}
        <div className="rv-field">
          <div className="rv-label">How XP was calculated (fixed rules, not the AI)</div>
          <ul className="rv-explain">
            {event.explanation.map(line => (
              <li key={line.label}><span>{line.label}</span><b>{line.value}</b></li>
            ))}
          </ul>
        </div>
        <ChoiceChips<ScoreVerdict>
          label="Did this score feel right?"
          value={verdict}
          onChange={setVerdict}
          options={VERDICTS}
          other={{
            kind: 'text',
            placeholder: 'In your own words: what did the score miss?',
            value: note,
            onChange: setNote,
            active: noteActive,
            onActivate: () => setNoteActive(true),
          }}
        />
        {event.type === 'growth' && (
          <small className="rv-hint">Easier or harder nudges future scores for this activity by 5%, within limits.</small>
        )}
      </div>
    </Sheet>
  )
}

// ─── Activity profile ──────────────────────────────────────────────────────

export function ProfileSheet({ isOpen, goal, revamp, date, onClose, onEdit, onHarder }: {
  isOpen: boolean
  goal: GrowthGoal | null
  revamp: RevampData
  date: string
  onClose: () => void
  onEdit: (goal: GrowthGoal) => void
  onHarder: (goal: GrowthGoal) => void
}) {
  if (!goal) return null
  const profile = E.growthProfile(revamp, goal, date)
  const logs = E.growthLogs(revamp, goal.id).slice(-12)
  const max = Math.max(profile.usual * 1.4, ...logs.map(l => l.amount ?? 0), 1)
  const fmt = (n: number) => E.formatAmount(n, goal.unit, goal.unitKind)

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={`${goal.emoji} ${goal.activity}`}
      subtitle={goal.title}
      footer={(
        <>
          <button type="button" className="rv-btn" onClick={() => onEdit(goal)}>Edit goal</button>
          <span className="rv-grow" />
          <button type="button" className="rv-btn rv-btn--primary" onClick={onClose}>Close</button>
        </>
      )}
    >
      <div className="rv-form">
        <div className="rv-stats">
          <div><b>{fmt(profile.usual)}</b><span>Usual</span></div>
          <div><b>{profile.best ? fmt(profile.best) : '–'}</b><span>Best</span></div>
          <div><b>{profile.trend === null ? '–' : `${profile.trend > 0 ? '↑' : profile.trend < 0 ? '↓' : '→'} ${Math.abs(profile.trend)}%`}</b><span>Trend</span></div>
          <div><b>{profile.logCount}</b><span>Logs</span></div>
        </div>
        {logs.length > 0 ? (
          <div className="rv-bars" aria-label="Recent logs">
            <span className="rv-bars__usual" style={{ bottom: `${(profile.usual / max) * 100}%` }} title={`Usual ${fmt(profile.usual)}`} />
            {logs.map(log => (
              <span
                key={log.id}
                className={`rv-bars__bar ${(log.ratio ?? 0) >= 1.1 ? 'is-stretch' : ''}`}
                style={{ height: `${((log.amount ?? 0) / max) * 100}%` }}
                title={`${log.date}: ${fmt(log.amount ?? 0)}`}
              />
            ))}
          </div>
        ) : (
          <p className="rv-muted">No logs yet. Your first log earns ×1.5 and starts your history.</p>
        )}
        <p className="rv-hint">The coach reads this summary, not every raw log. Your usual moves up as you improve, so the stretch zone moves with you.</p>
        {goal.facts.length > 0 && (
          <div className="rv-field">
            <div className="rv-label">What you've told the coach</div>
            <ul className="rv-facts">{goal.facts.map(fact => <li key={fact}>{fact}</li>)}</ul>
          </div>
        )}
        {profile.nextStep && (
          <div className="rv-next-step">
            <p>✨ {profile.nextStep}</p>
            <button type="button" className="rv-btn rv-btn--small" onClick={() => onHarder(goal)}>Add a harder variation</button>
          </div>
        )}
        {goal.scale !== 1 && <p className="rv-hint">Your feedback has adjusted this activity's scores by ×{goal.scale}.</p>}
      </div>
    </Sheet>
  )
}
