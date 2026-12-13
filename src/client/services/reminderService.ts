import { apiClient } from './apiClient'
import type { ReminderSlot, RemindersState } from '../../shared/types'

// Start- and end-of-day reminders: settings API plus the browser side of Web Push.

export type PushSupport = 'supported' | 'unsupported' | 'insecure' | 'ios-needs-install'

export function pushSupport(): PushSupport {
  if (typeof window === 'undefined') return 'unsupported'
  if (!window.isSecureContext) return 'insecure'
  const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent)
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return isIos && !standalone ? 'ios-needs-install' : 'unsupported'
  }
  return 'supported'
}

export const timeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

function keyToBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64url.length % 4)) % 4)
  const binary = atob((base64url + padding).replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/')
  if (existing) return existing
  await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  return navigator.serviceWorker.ready
}

/** This browser's current push subscription, if any */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'supported') return null
  const reg = await navigator.serviceWorker.getRegistration('/')
  return reg ? reg.pushManager.getSubscription() : null
}

async function unwrap(promise: Promise<{ success: boolean; data?: RemindersState; message?: string }>): Promise<RemindersState> {
  const response = await promise
  if (!response.success || !response.data) throw new Error(response.message || 'Reminders request failed')
  return response.data
}

export const reminderService = {
  get(sessionId: string): Promise<RemindersState> {
    return unwrap(apiClient.get<RemindersState>(`/reminders/${encodeURIComponent(sessionId)}`))
  },

  save(sessionId: string, morning: ReminderSlot, evening: ReminderSlot): Promise<RemindersState> {
    return unwrap(apiClient.post<RemindersState>('/reminders/settings', { sessionId, morning, evening, timezone: timeZone() }))
  },

  /** Asks for permission, subscribes this browser and registers it with the server */
  async enableOnThisDevice(sessionId: string, publicKey: string): Promise<RemindersState> {
    const support = pushSupport()
    if (support === 'ios-needs-install') throw new Error('On iPhone, first add Gamif.AI to your Home Screen (Share → Add to Home Screen), then open it from there.')
    if (support === 'insecure') throw new Error('Notifications need a secure (https) address. Open the app through its https link.')
    if (support !== 'supported') throw new Error("This browser doesn't support notifications.")
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') {
      throw new Error(permission === 'denied'
        ? 'Notifications are blocked for this site. Allow them in the browser’s site settings, then try again.'
        : 'Notifications were not allowed.')
    }
    const reg = await registration()
    let subscription = await reg.pushManager.getSubscription()
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) })
    }
    return unwrap(apiClient.post<RemindersState>('/reminders/subscribe', {
      sessionId,
      subscription: subscription.toJSON(),
      timezone: timeZone(),
      userAgent: navigator.userAgent,
    }))
  },

  async disableOnThisDevice(sessionId: string): Promise<RemindersState> {
    const subscription = await currentSubscription()
    const endpoint = subscription?.endpoint
    await subscription?.unsubscribe().catch(() => undefined)
    return unwrap(apiClient.post<RemindersState>('/reminders/unsubscribe', { sessionId, endpoint }))
  },

  async removeDevice(sessionId: string, deviceId: string): Promise<RemindersState> {
    return unwrap(apiClient.post<RemindersState>('/reminders/unsubscribe', { sessionId, deviceId }))
  },

  async test(sessionId: string): Promise<string> {
    const response = await apiClient.post<{ results: Array<{ ok: boolean }> }>('/reminders/test', { sessionId })
    return response.message || 'Test sent'
  },
}
