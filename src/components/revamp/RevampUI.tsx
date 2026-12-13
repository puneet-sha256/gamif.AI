import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useModalFocus } from '../useModalFocus'
import type { Attribute } from '../../shared/types'

// Shared building blocks for Today sheets. Sheets render in a portal because the
// dashboard content is made inert while a dialog is open.

interface SheetProps {
  isOpen: boolean
  title: string
  subtitle?: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  bubble?: string
}

export function Sheet({ isOpen, title, subtitle, onClose, children, footer, wide, bubble }: SheetProps) {
  const { dialogRef, initialFocusRef } = useModalFocus(isOpen, onClose)
  if (!isOpen) return null
  return createPortal(
    <div className="rv-sheet-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <section
        ref={dialogRef as React.RefObject<HTMLElement>}
        className={`rv-sheet ${wide ? 'rv-sheet--wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-bubble={bubble}
      >
        <header className="rv-sheet__head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button ref={initialFocusRef} type="button" className="rv-icon-btn" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="rv-sheet__body">{children}</div>
        {footer && <footer className="rv-sheet__foot">{footer}</footer>}
      </section>
    </div>,
    document.body
  )
}

export interface ChoiceOption<T extends string | number> {
  value: T
  label: ReactNode
  hint?: string
}

interface ChoiceChipsProps<T extends string | number> {
  label?: string
  options: ChoiceOption<T>[]
  value: T | null
  onChange: (value: T) => void
  /** Adds "✏️ Other…" that reveals a free input */
  other?: {
    kind: 'number' | 'text'
    placeholder?: string
    unit?: string
    value: string
    onChange: (value: string) => void
    active: boolean
    onActivate: () => void
  }
  bubble?: string
}

export function ChoiceChips<T extends string | number>({ label, options, value, onChange, other, bubble }: ChoiceChipsProps<T>) {
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (other?.active) inputRef.current?.focus()
  }, [other?.active])
  return (
    <div className="rv-field" data-bubble={bubble}>
      {label && <div className="rv-label">{label}</div>}
      <div className="rv-chips" role="group" aria-label={label}>
        {options.map(option => (
          <button
            key={String(option.value)}
            type="button"
            className={`rv-chip ${!other?.active && value === option.value ? 'is-on' : ''}`}
            aria-pressed={!other?.active && value === option.value}
            onClick={() => onChange(option.value)}
            title={option.hint}
          >
            {option.label}
          </button>
        ))}
        {other && (
          <button
            type="button"
            className={`rv-chip rv-chip--other ${other.active ? 'is-on' : ''}`}
            aria-pressed={other.active}
            onClick={other.onActivate}
          >
            ✏️ Other…
          </button>
        )}
      </div>
      {other?.active && (
        <div className="rv-other">
          <input
            ref={inputRef}
            type={other.kind === 'number' ? 'number' : 'text'}
            inputMode={other.kind === 'number' ? 'decimal' : undefined}
            min={other.kind === 'number' ? 0 : undefined}
            step="any"
            placeholder={other.placeholder}
            value={other.value}
            onChange={event => other.onChange(event.target.value)}
            aria-label={label ? `${label}: other` : 'Other'}
          />
          {other.unit && <span className="rv-other__unit">{other.unit}</span>}
        </div>
      )}
    </div>
  )
}

const ATTRIBUTE_META: Record<Attribute, { emoji: string; cls: string }> = {
  Strength: { emoji: '💪', cls: 'str' },
  Intelligence: { emoji: '🧠', cls: 'int' },
  Charisma: { emoji: '✨', cls: 'cha' },
  Discipline: { emoji: '🎯', cls: 'dis' },
}

export function AttributeBadge({ attribute, children }: { attribute: Attribute; children?: ReactNode }) {
  return <span className={`rv-badge rv-badge--${ATTRIBUTE_META[attribute].cls}`}>{children ?? attribute}</span>
}

interface AttributePickerProps {
  value: Attribute
  onChange: (value: Attribute) => void
  /** Discipline is for fixed-per-day items (routines and quit goals) */
  allowDiscipline?: boolean
}

export function AttributePicker({ value, onChange, allowDiscipline = true }: AttributePickerProps) {
  const attributes: Attribute[] = allowDiscipline
    ? ['Strength', 'Intelligence', 'Charisma', 'Discipline']
    : ['Strength', 'Intelligence', 'Charisma']
  return (
    <>
      <ChoiceChips<Attribute>
        label="Which attribute grows?"
        value={value}
        onChange={onChange}
        options={attributes.map(a => ({
          value: a,
          label: `${ATTRIBUTE_META[a].emoji} ${a}`,
        }))}
      />
      {allowDiscipline && (
        <p className="rv-hint rv-attribute-hint">
          {value === 'Discipline'
            ? '🎯 Discipline grows by keeping your word to yourself. It pays the same each day you keep it, so consistency is what counts.'
            : '🎯 Pick Discipline for promises to yourself, like waking up on time, meditating or staying off your phone.'}
        </p>
      )}
    </>
  )
}

export function EmojiField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label className="rv-field rv-field--emoji">
      <span className="rv-label">Icon</span>
      <input value={value} maxLength={4} onChange={event => onChange(event.target.value)} aria-label="Icon emoji" />
    </label>
  )
}

export function Spinner() {
  return <span className="rv-spinner" aria-hidden="true" />
}
