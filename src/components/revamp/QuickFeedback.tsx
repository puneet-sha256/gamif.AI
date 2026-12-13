import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { designFeedbackService, type DesignFeedbackEntry } from '../../client/services/revampService'
import { Spinner } from './RevampUI'
import './Today.css'

const TYPES = [
  { value: 'idea', label: '💡 Idea' },
  { value: 'bug', label: '🐞 Something broke' },
  { value: 'confusing', label: '😕 Confusing' },
  { value: 'reward', label: '⚖️ Reward felt off' },
  { value: 'like', label: '❤️ I like this' },
  { value: 'other', label: '✏️ Other' },
]

const STATUS_LABELS: Record<DesignFeedbackEntry['status'], string> = {
  new: 'New',
  discussing: 'Discussing',
  fixed: '✓ Fixed',
  later: 'Later',
  wontfix: "Won't change",
}

/** A short, human description of the element the user pointed at */
function describeTarget(element: Element): string {
  const anchor = element.closest('[data-bubble], [data-tour], [aria-label], button, h2, h3, label, a') ?? element
  const key = anchor.getAttribute('data-bubble') || anchor.getAttribute('data-tour')
  const label = anchor.getAttribute('aria-label')
  const text = (anchor.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90)
  return [key && `[${key}]`, label, text].filter(Boolean).join(' · ').slice(0, 280) || anchor.tagName.toLowerCase()
}

interface QuickFeedbackProps {
  userId: string
  sessionId: string | null
  /** Name of the screen the user is on, e.g. "Today" */
  screen: string
}

export default function QuickFeedback({ userId, sessionId, screen }: QuickFeedbackProps) {
  const draftKey = `gamifai_feedback_draft_v1_${userId}`
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'give' | 'list'>('give')
  const [type, setType] = useState('idea')
  const [message, setMessage] = useState(() => {
    try { return window.localStorage.getItem(draftKey) ?? '' } catch { return '' }
  })
  const [target, setTarget] = useState('')
  const [pointing, setPointing] = useState(false)
  const [entries, setEntries] = useState<DesignFeedbackEntry[]>([])
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')

  useEffect(() => {
    try { window.localStorage.setItem(draftKey, message) } catch { /* storage blocked */ }
  }, [draftKey, message])

  const loadEntries = useCallback(async () => {
    try {
      setEntries(await designFeedbackService.list(sessionId))
    } catch {
      /* the list is optional */
    }
  }, [sessionId])

  useEffect(() => {
    if (open) void loadEntries()
  }, [open, loadEntries])

  useEffect(() => {
    if (!pointing) return
    const onClick = (event: MouseEvent) => {
      const element = event.target as Element | null
      if (!element || element.closest('.rv-fb-pointing-banner')) return
      event.preventDefault()
      event.stopPropagation()
      setTarget(describeTarget(element))
      setPointing(false)
      setOpen(true)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPointing(false)
        setOpen(true)
      }
    }
    document.addEventListener('click', onClick, true)
    window.addEventListener('keydown', onKey)
    document.body.classList.add('rv-fb-pointing')
    return () => {
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('keydown', onKey)
      document.body.classList.remove('rv-fb-pointing')
    }
  }, [pointing])

  const send = async () => {
    if (!message.trim()) return
    setBusy(true)
    setStatus('')
    try {
      await designFeedbackService.submit(sessionId, type, message.trim(), {
        source: 'app',
        screen,
        target,
        url: window.location.pathname,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        theme: document.documentElement.getAttribute('data-theme') || 'light',
      })
      setMessage('')
      setTarget('')
      setStatus('✓ Thanks! Saved for review.')
      await loadEntries()
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Could not save your feedback')
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <>
      {!open && !pointing && (
        <button type="button" className="rv-fb-button" data-bubble="rv-feedback" onClick={() => setOpen(true)} aria-label="Give feedback on this version">
          💬 Feedback
        </button>
      )}

      {pointing && (
        <div className="rv-fb-pointing-banner" role="status">
          🎯 Click the thing you mean · <button type="button" className="rv-link" onClick={() => { setPointing(false); setOpen(true) }}>Cancel</button>
        </div>
      )}

      {open && (
        <aside className="rv-fb-panel" role="dialog" aria-label="Feedback">
          <header className="rv-fb-panel__head">
            <b>💬 Feedback</b>
            <small>on the Today revamp · saved for review</small>
            <button type="button" className="rv-icon-btn" onClick={() => setOpen(false)} aria-label="Close feedback">×</button>
          </header>
          <div className="rv-fb-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'give'} className={tab === 'give' ? 'is-on' : ''} onClick={() => setTab('give')}>Give feedback</button>
            <button type="button" role="tab" aria-selected={tab === 'list'} className={tab === 'list' ? 'is-on' : ''} onClick={() => setTab('list')}>
              Your feedback{entries.length ? ` (${entries.length})` : ''}
            </button>
          </div>

          {tab === 'give' ? (
            <div className="rv-fb-body">
              <p className="rv-hint">On: <b>{screen}</b></p>
              {target ? (
                <div className="rv-fb-target">🎯 <span className="rv-grow">{target}</span><button type="button" className="rv-icon-btn" aria-label="Remove target" onClick={() => setTarget('')}>×</button></div>
              ) : (
                <button type="button" className="rv-btn rv-btn--small" onClick={() => { setOpen(false); setPointing(true) }}>🎯 Point at something on the page</button>
              )}
              <div className="rv-chips" role="group" aria-label="Kind of feedback">
                {TYPES.map(t => (
                  <button key={t.value} type="button" className={`rv-chip ${type === t.value ? 'is-on' : ''}`} aria-pressed={type === t.value} onClick={() => setType(t.value)}>{t.label}</button>
                ))}
              </div>
              <textarea
                rows={5}
                maxLength={4000}
                value={message}
                placeholder="What did you notice? What would you change? Real examples from your day help a lot."
                onChange={event => setMessage(event.target.value)}
              />
              <div className="rv-fb-actions">
                <small>{message.length}/4000</small>
                <span className="rv-grow" />
                {status && <span className={status.startsWith('✓') ? 'rv-ok' : 'rv-error'} role="status">{status}</span>}
                <button type="button" className="rv-btn rv-btn--primary" disabled={busy || !message.trim()} onClick={send}>{busy ? <Spinner /> : 'Send'}</button>
              </div>
            </div>
          ) : (
            <div className="rv-fb-body rv-fb-list">
              {entries.length === 0 && <p className="rv-muted">Nothing yet. Your feedback and replies will show here.</p>}
              {entries.map(entry => (
                <article key={entry.id} className="rv-fb-entry">
                  <header>
                    <span className={`rv-fb-status rv-fb-status--${entry.status}`}>{STATUS_LABELS[entry.status]}</span>
                    <small>{TYPES.find(t => t.value === entry.type)?.label ?? entry.type} · {new Date(entry.createdAt).toLocaleDateString()}</small>
                  </header>
                  <p>{entry.message}</p>
                  {entry.context.target && <small className="rv-hint">🎯 {entry.context.target}</small>}
                  {entry.reply && <p className="rv-fb-reply">💬 {entry.reply}</p>}
                </article>
              ))}
            </div>
          )}
        </aside>
      )}
    </>,
    document.body
  )
}
