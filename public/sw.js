// Gamif.AI service worker: shows start- and end-of-day reminders.
// Pushes arrive without a payload; the text is fetched from the API so it reflects the user's day.

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let message = {
      title: 'Gamif.AI',
      body: 'Open Today to plan and log your day.',
      url: '/',
      tag: 'gamifai',
    }
    try {
      const subscription = await self.registration.pushManager.getSubscription()
      if (subscription) {
        const response = await fetch(`/api/reminders/message?endpoint=${encodeURIComponent(subscription.endpoint)}`, { cache: 'no-store' })
        if (response.ok) {
          const json = await response.json()
          if (json && json.data) message = { ...message, ...json.data }
        }
      }
    } catch {
      // Fall back to the generic message
    }
    await self.registration.showNotification(message.title, {
      body: message.body,
      tag: message.tag,
      icon: '/favicon.png',
      badge: '/favicon.png',
      data: { url: message.url },
    })
  })())
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil((async () => {
    const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of windows) {
      if (client.url.startsWith(self.location.origin) && 'focus' in client) {
        await client.focus()
        return
      }
    }
    await self.clients.openWindow(url)
  })())
})
