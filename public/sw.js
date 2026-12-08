/* تسنيما — service worker لإشعارات الطلبات */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'طلب جديد من تسنيما';
  const options = {
    body: data.body || '',
    icon: '/assets/icon-192.png',
    badge: '/assets/icon-192.png',
    dir: 'rtl',
    lang: 'ar',
    tag: data.tag || 'tasnima-order',
    renotify: true,
    data: { url: data.url || '/admin.html' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/admin.html';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.indexOf('/admin') >= 0) { try { await c.navigate(url); } catch (e) { /* متجاهل */ } return c.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});
