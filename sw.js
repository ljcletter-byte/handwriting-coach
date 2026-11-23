// 서비스 워커 — PWA 설치 및 기본 오프라인 지원용
// 새 버전을 올릴 때 캐시 이름 숫자를 올리면 옛 저장본이 지워집니다.
const CACHE = 'handwriting-coach-v2';
const ASSETS = [
  './',
  './index.html',
  './css/style.css',
  './js/missions.js',
  './js/app-firebase.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Firebase, Google, Cloudflare Worker 등 외부 요청은 항상 네트워크로 (캐시하지 않음)
  if (url.origin !== self.location.origin) return;

  // 네트워크 우선: 서버에 새 버전이 있는지 먼저 확인하고(바뀌지 않았으면 짧은 304 응답),
  // 받은 것을 저장본으로 갱신합니다. 오프라인이면 저장본을 씁니다.
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then(res => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then(cached =>
          cached || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)
        ).then(r => r || Response.error())
      )
  );
});
