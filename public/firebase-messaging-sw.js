/*
 * Firebase Cloud Messaging (FCM) Service Worker
 * Replace the firebaseConfig placeholder values below with your project's public web config
 * and generate a Web Push VAPID key in Firebase Console -> Project Settings -> Cloud Messaging.
 */
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.includes('/') && 'focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow('/');
    })
  );
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { notification: { title: 'E_ LIVE TV', body: event.data.text() } };
  }
  const title = payload.notification?.title || 'E_ LIVE TV';
  const options = {
    body: payload.notification?.body || 'New live update available.',
    icon: '/icon.svg',
    badge: '/icon.svg',
    tag: 'e-live-tv-push',
  };
  event.waitUntil(self.registration.showNotification(title, options));
});
