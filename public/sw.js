// Hermes Service Worker
const CACHE_NAME = 'hermes-v1';
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));

self.addEventListener('push', e => {
    if (!e.data) return;
    let data;
    try { data = e.data.json(); } catch { data = { title: 'Hermes', body: e.data.text() }; }
    const options = {
        body: data.body, icon: '/icon-192.png', badge: '/icon-192.png',
        tag: data.type || 'hermes-notif', vibrate: [200, 50, 200],
        data: { url: data.url || '/', type: data.type }
    };
    e.waitUntil(self.registration.showNotification(data.title, options));
});

self.addEventListener('notificationclick', e => {
    e.notification.close();
    e.waitUntil(clients.openWindow(e.notification.data?.url || '/'));
});
