import { useEffect, useState } from 'react'
import type { ReminderSlot, RemindersState } from '../../shared/types'
import { fmtTime } from '../../shared/revamp/engine'
import { currentSubscription, pushSupport, reminderService, timeZone } from '../../client/services/reminderService'
import { Sheet, Spinner } from './RevampUI'

interface RemindersSheetProps {
  isOpen: boolean
  sessionId: string
  onClose: () => void
  onChanged: (state: RemindersState) => void
}

type DeviceStatus = 'on' | 'off' | 'blocked'

const SUPPORT_HELP: Record<string, string> = {
  insecure: 'Notifications need a secure (https) address. Open the app through its https link to turn them on.',
  unsupported: "This browser doesn't support notifications. The morning and evening cards on Today still work.",
  'ios-needs-install': 'On iPhone, add Gamif.AI to your Home Screen (Share → Add to Home Screen) and open it from there to get notifications.',
}

export default function RemindersSheet({ isOpen, sessionId, onClose, onChanged }: RemindersSheetProps) {
  const [state, setState] = useState<RemindersState | null>(null)
  const [morning, setMorning] = useState<ReminderSlot>({ enabled: true, time: '07:30' })
  const [evening, setEvening] = useState<ReminderSlot>({ enabled: true, time: '21:30' })
  const [device, setDevice] = useState<DeviceStatus>('off')
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null)
  const support = pushSupport()

  const apply = (next: RemindersState) => {
    setState(next)
    setMorning(next.settings.morning)
    setEvening(next.settings.evening)
    onChanged(next)
  }

  useEffect(() => {
    if (!isOpen) return
    setMessage(null)
    reminderService.get(sessionId).then(apply).catch(e => setMessage({ text: e.message, tone: 'error' }))
    const permission = support === 'supported' ? Notification.permission : 'default'
    if (permission === 'denied') setDevice('blocked')
    else currentSubscription().then(sub => setDevice(sub && permission === 'granted' ? 'on' : 'off')).catch(() => setDevice('off'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, sessionId])

  const run = async (key: string, task: () => Promise<string | void>) => {
    setBusy(key)
    setMessage(null)
    try {
      const text = await task()
      if (text) setMessage({ text, tone: 'ok' })
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : 'Something went wrong', tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const enable = () => run('enable', async () => {
    if (!state) return
    await reminderService.save(sessionId, morning, evening)
    apply(await reminderService.enableOnThisDevice(sessionId, state.publicKey))
    setDevice('on')
    return 'Notifications are on for this device. Send a test to check.'
  })

  const disable = () => run('disable', async () => {
    apply(await reminderService.disableOnThisDevice(sessionId))
    setDevice('off')
    return 'Notifications are off for this device.'
  })

  const save = () => run('save', async () => {
    apply(await reminderService.save(sessionId, morning, evening))
    return 'Saved.'
  })

  const slotRow = (label: string, hint: string, slot: ReminderSlot, set: (slot: ReminderSlot) => void) => (
    <div className="rv-reminder-row">
      <label className="rv-switch">
        <input type="checkbox" checked={slot.enabled} onChange={event => set({ ...slot, enabled: event.target.checked })} />
        <span>
          <b>{label}</b>
          <small>{hint}</small>
        </span>
      </label>
      <input
        type="time"
        value={slot.time}
        disabled={!slot.enabled}
        aria-label={`${label} time`}
        onChange={event => set({ ...slot, time: event.target.value || slot.time })}
      />
    </div>
  )

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title="🔔 Reminders"
      subtitle="A nudge to start your day well, and one to wrap it up and record everything you did."
      footer={(
        <>
          {message && <span className={message.tone === 'ok' ? 'rv-ok' : 'rv-error'} role="status">{message.text}</span>}
          <span className="rv-grow" />
          {device === 'on' && (
            <button type="button" className="rv-btn" disabled={!!busy} onClick={() => run('test', () => reminderService.test(sessionId))}>
              {busy === 'test' ? <Spinner /> : 'Send a test'}
            </button>
          )}
          <button type="button" className="rv-btn rv-btn--primary" disabled={!!busy || !state} onClick={save}>
            {busy === 'save' ? <Spinner /> : 'Save times'}
          </button>
        </>
      )}
    >
      <div className="rv-form">
        {slotRow('☀️ Morning kickoff', "Today's routines and what to stretch on", morning, setMorning)}
        {slotRow('🌙 Evening wrap-up', 'Log what you did before bed', evening, setEvening)}
        <p className="rv-hint">Times follow this device's time zone ({timeZone()}). Morning {fmtTime(morning.time)}, evening {fmtTime(evening.time)}.</p>

        <div className="rv-device-card">
          <div className="rv-grow">
            <b>This device</b>
            <small>
              {support !== 'supported' ? SUPPORT_HELP[support]
                : device === 'on' ? '✓ Notifications are on. They arrive even when Gamif.AI is closed, as long as your browser is running.'
                : device === 'blocked' ? 'Blocked in the browser. Allow notifications in the site settings (the lock icon next to the address), then reload.'
                : 'Off. Turn on to get the reminders as notifications.'}
            </small>
          </div>
          {support === 'supported' && device !== 'blocked' && (
            device === 'on' ? (
              <button type="button" className="rv-btn" disabled={!!busy} onClick={disable}>{busy === 'disable' ? <Spinner /> : 'Turn off'}</button>
            ) : (
              <button type="button" className="rv-btn rv-btn--primary" disabled={!!busy || !state} onClick={enable}>
                {busy === 'enable' ? <Spinner /> : 'Turn on for this device'}
              </button>
            )
          )}
        </div>

        {state && state.devices.length > 0 && (
          <div className="rv-field">
            <div className="rv-label">Devices getting reminders</div>
            <ul className="rv-devices">
              {state.devices.map(d => (
                <li key={d.id}>
                  <span className="rv-grow">{d.label}<small> · added {new Date(d.createdAt).toLocaleDateString()}{d.lastSentAt ? ` · last sent ${new Date(d.lastSentAt).toLocaleString()}` : ''}</small></span>
                  <button
                    type="button"
                    className="rv-icon-btn"
                    aria-label={`Stop reminders on ${d.label}`}
                    onClick={() => run('remove', async () => { apply(await reminderService.removeDevice(sessionId, d.id)); return 'Device removed.' })}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="rv-hint">No notifications? Today also shows a morning card and an evening wrap-up card at these times.</p>
      </div>
    </Sheet>
  )
}
