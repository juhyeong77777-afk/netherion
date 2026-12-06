// Netherion 오프라인 캐시
// - 게임 데이터(data/, 아이콘): 처음 받은 뒤 캐시에서 (용량이 커서)
// - 나머지(index.html, online.js, config.js 등): 항상 네트워크 먼저, 안 되면 캐시 → 업데이트가 바로 반영된다
const VERSION = 'netherion-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('.apk') || url.pathname.endsWith('/download.html') || url.pathname.endsWith('/privacy.html')) return;
  const heavy = /\/data\/|\/icons\/|\.png$/.test(url.pathname);
  e.respondWith(caches.open(VERSION).then(async cache => {
    if (heavy) {
      const hit = await cache.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) cache.put(e.request, res.clone()).catch(() => {});
      return res;
    }
    try {
      const res = await fetch(e.request, { cache: 'no-cache' });
      if (res.ok) cache.put(e.request, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const hit = await cache.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  }));
});
