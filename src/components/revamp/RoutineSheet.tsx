import { useEffect, useState } from 'react'
import type { CheckType, Routine } from '../../shared/types'
import { CHECK_TYPE_INFO, ROUTINE_TEMPLATES, fillTime, fmtTime, type RoutineTemplate } from '../../shared/revamp/engine'
import { EVERY_DAY, routineDraftError, routineDraftFrom, routineDraftToInput, type RoutineDraft } from './routineDraft'
import type { RoutineInput } from '../../client/services/revampService'
import { AttributePicker, EmojiField, Sheet, Spinner } from './RevampUI'
import { useTeachingBubbles } from './bubbleContext'

const DAYS = [
  { value: 1, label: 'M' }, { value: 2, label: 'T' }, { value: 3, label: 'W' }, { value: 4, label: 'T' },
  { value: 5, label: 'F' }, { value: 6, label: 'S' }, { value: 0, label: 'S' },
]
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export function RoutineFields({ draft, onChange, autoFocusTitle }: {
  draft: RoutineDraft
  onChange: (draft: RoutineDraft) => void
  autoFocusTitle?: boolean
}) {
  const set = (patch: Partial<RoutineDraft>) => onChange({ ...draft, ...patch })
  const shownTitle = draft.title.includes('{time}') ? fillTime(draft.title, draft.time) : draft.title
  const toggleDay = (day: number) =>
    set({ days: draft.days.includes(day) ? draft.days.filter(d => d !== day) : [...draft.days, day] })

  return (
    <div className="rv-form">
      <div className="rv-row">
        <EmojiField value={draft.emoji} onChange={emoji => set({ emoji })} />
        <label className="rv-field rv-grow">
          <span className="rv-label">Routine</span>
          <input
            value={shownTitle}
            maxLength={80}
            placeholder="e.g. Lights out by 12:30 am, Stretch after work"
            onChange={event => set({ title: event.target.value })}
            autoFocus={autoFocusTitle}
          />
        </label>
      </div>

      <div className="rv-field" data-bubble="routine-checktype">
        <div className="rv-label">How is it checked off?</div>
        <div className="rv-checktypes" role="radiogroup" aria-label="How is it checked off?">
          {(Object.keys(CHECK_TYPE_INFO) as CheckType[]).map(type => (
            <button
              key={type}
              type="button"
              role="radio"
              aria-checked={draft.checkType === type}
              className={`rv-checktype ${draft.checkType === type ? 'is-on' : ''}`}
              onClick={() => set({ checkType: type })}
            >
              <span className="rv-checktype__icon">{CHECK_TYPE_INFO[type].icon}</span>
              <b>{CHECK_TYPE_INFO[type].title}</b>
              <small>{CHECK_TYPE_INFO[type].description}</small>
            </button>
          ))}
        </div>
      </div>

      {draft.checkType !== 'anytime' && (
        <label className="rv-field">
          <span className="rv-label">{draft.checkType === 'by_time' ? 'Done by' : 'By what time? (optional)'}</span>
          <input type="time" value={draft.time} onChange={event => set({ time: event.target.value })} />
          {draft.time && (
            <small className="rv-hint">
              Shown as {fmtTime(draft.time)}{draft.checkType === 'by_time' ? '. Ticking after this earns half.' : ''}
            </small>
          )}
        </label>
      )}

      {draft.checkType === 'next_morning' && (
        <label className="rv-field">
          <span className="rv-label">Morning question</span>
          <input
            value={draft.question.includes('{time}') ? fillTime(draft.question, draft.time) : draft.question}
            maxLength={140}
            placeholder={`How did "${shownTitle || 'it'}" go last night?`}
            onChange={event => set({ question: event.target.value })}
          />
        </label>
      )}

      <div className="rv-field">
        <div className="rv-label">Which days?</div>
        <div className="rv-days">
          {DAYS.map(day => (
            <button
              key={day.value}
              type="button"
              className={`rv-day ${draft.days.includes(day.value) ? 'is-on' : ''}`}
              aria-pressed={draft.days.includes(day.value)}
              aria-label={DAY_NAMES[day.value]}
              onClick={() => toggleDay(day.value)}
            >
              {day.label}
            </button>
          ))}
          <span className="rv-days__presets">
            <button type="button" className="rv-link" onClick={() => set({ days: EVERY_DAY })}>Every day</button>
            <button type="button" className="rv-link" onClick={() => set({ days: [1, 2, 3, 4, 5] })}>Weekdays</button>
            <button type="button" className="rv-link" onClick={() => set({ days: [0, 6] })}>Weekends</button>
          </span>
        </div>
      </div>

      <AttributePicker value={draft.attribute} onChange={attribute => set({ attribute })} />
    </div>
  )
}

interface RoutineSheetProps {
  isOpen: boolean
  routine?: Routine | null
  onClose: () => void
  onSave: (input: RoutineInput) => Promise<void>
  onDelete?: (routineId: string) => Promise<void>
}

export default function RoutineSheet({ isOpen, routine, onClose, onSave, onDelete }: RoutineSheetProps) {
  const { request } = useTeachingBubbles()
  const [picking, setPicking] = useState(!routine)
  const [draft, setDraft] = useState<RoutineDraft>(() => routineDraftFrom(routine))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen) return
    setPicking(!routine)
    setDraft(routineDraftFrom(routine))
    setError('')
  }, [isOpen, routine])

  useEffect(() => {
    if (isOpen && !picking) request('routine-checktype')
  }, [isOpen, picking, request])

  const applyTemplate = (template: RoutineTemplate | null) => {
    setDraft(routineDraftFrom(template))
    setPicking(false)
  }

  const save = async () => {
    const problem = routineDraftError(draft)
    if (problem) return setError(problem)
    setError('')
    setBusy(true)
    try {
      await onSave(routineDraftToInput(draft, routine?.id))
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the routine')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!routine || !onDelete) return
    setBusy(true)
    try {
      await onDelete(routine.id)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove the routine')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={routine ? 'Edit routine' : 'Add a routine'}
      subtitle={picking ? 'Pick an example and adjust it, or write your own. Any time, any days.' : 'Your routine, your time, your days.'}
      footer={picking ? undefined : (
        <>
          {routine && onDelete && <button type="button" className="rv-btn rv-btn--danger" onClick={remove} disabled={busy}>Remove</button>}
          {!routine && <button type="button" className="rv-btn" onClick={() => setPicking(true)} disabled={busy}>← Examples</button>}
          <span className="rv-grow" />
          {error && <span className="rv-error" role="alert">{error}</span>}
          <button type="button" className="rv-btn rv-btn--primary" onClick={save} disabled={busy}>
            {busy ? <Spinner /> : routine ? 'Save' : 'Add routine'}
          </button>
        </>
      )}
    >
      {picking ? (
        <div className="rv-templates">
          {ROUTINE_TEMPLATES.map(group => (
            <div key={group.group} className="rv-template-group">
              <div className="rv-label">{group.group}</div>
              <div className="rv-chips">
                {group.items.map(item => (
                  <button key={item.title} type="button" className="rv-chip" onClick={() => applyTemplate(item)}>
                    {item.emoji} {fillTime(item.title, item.time)}
                    <small className="rv-chip__meta">{CHECK_TYPE_INFO[item.checkType].icon}</small>
                  </button>
                ))}
              </div>
            </div>
          ))}
          <button type="button" className="rv-btn rv-btn--primary rv-btn--block" onClick={() => applyTemplate(null)}>
            ✏️ Write your own
          </button>
        </div>
      ) : (
        <RoutineFields draft={draft} onChange={setDraft} autoFocusTitle={!routine} />
      )}
    </Sheet>
  )
}
