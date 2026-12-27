// Service worker: shows push notifications and opens the app when one is tapped. A
// notification from an encrypted household carries a sealed one, opened here.
// No offline caching: the app needs the server for its data anyway.
// For the test notification's key check. Kept apart, so a problem there can't stop notifications.
try { importScripts('keys.js', 'vault.js', 'keycheck.js'); } catch (e) { }
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  const show = (body, o = {}) => self.registration.showNotification(o.title || d.title || 'Vesta', {
    body, tag: o.tag || d.tag || undefined, icon: 'icon-192.png', badge: 'badge-96.png', data: { url: o.url || d.url || '/' },
  });
  if (d.tag === 'test') e.waitUntil(testBody(d).then(show, () => show(d.body || '')));
  else if (d.sealed && typeof KeyCheck !== 'undefined') e.waitUntil(KeyCheck.openNotice(d.sealed).then(m => m ? show(m.body || '', opened(d.sealed.h, m)) : show(d.body || ''), () => show(d.body || '')));
  else e.waitUntil(show(d.body || ''));
});
// Tags and links of an opened notice, for its own household.
const opened = (h, m) => ({ title: m.title || 'Vesta', tag: h + ':' + (m.tag || ''), url: '/?h=' + encodeURIComponent(h) + String(m.url || '/').replace(/^\//, '') });
// The test also says whether this device could open encrypted notifications, and whether
// Vesta was open when it arrived, since closed is how real ones arrive.
// It may also bring the next reminder prepared for this device, sealed: say whether it opens.
async function testBody(d) {
  const check = typeof KeyCheck === 'undefined' ? { text: 'Key check didn’t load.' } : await KeyCheck.run();
  const ws = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }).catch(() => []);
  const app = !ws.length ? 'Vesta was closed.' : ws.some(w => w.visibilityState === 'visible') ? 'Vesta was open.' : 'Vesta was in the background.';
  let next = '';
  if (d.sealed && typeof KeyCheck !== 'undefined') {
    const m = await KeyCheck.openNotice(d.sealed);
    next = m ? '\nNext prepared reminder: ' + m.title : '\nA prepared reminder came with this, but couldn’t be opened.';
  }
  return (d.body || '') + '\n' + check.text + ' ' + app + next;
}
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    const w = ws.find(c => c.url.startsWith(self.location.origin));
    if (w) return w.focus().then(c => (c && 'navigate' in c ? c.navigate(url) : c)).catch(() => self.clients.openWindow(url));
    return self.clients.openWindow(url);
  }));
});
