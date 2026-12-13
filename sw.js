/*
  TrimReel – sw.js: praca offline (także po dodaniu do ekranu głównego).
  - Aplikacja, silnik i Mediabunny trafiają do pamięci przy instalacji.
  - ffmpeg.wasm (~32 MB) i zapasowy koder AAC nie są pobierane z góry – trafiają do pamięci dopiero, gdy raz będą potrzebne.
  - Strony i pliki aplikacji: najpierw sieć (świeża wersja), bez sieci – z pamięci. Biblioteki (przypięte wersje) – z pamięci.
  Filmy użytkownika nigdy tu nie trafiają – Service Worker obsługuje wyłącznie pliki samej aplikacji.
  TrimReel nie używa coi-serviceworker (ffmpeg.wasm jest jednowątkowy), więc nie ma tu żadnej podmiany nagłówków COOP/COEP.
*/
'use strict';
const VERSION = '1.0.0';
const APP = 'trimreel-app-' + VERSION;
const LIB = 'trimreel-lib'; // biblioteki ładowane na żądanie – nie znikają przy aktualizacji aplikacji

const CORE = [
  './', 'index.html', 'manifest.webmanifest', 'logo.svg',
  'css/style.css',
  'js/app.js', 'js/i18n.js', 'js/util.js', 'js/timeline.js', 'js/player.js',
  'js/engine/index.js', 'js/engine/worker.js', 'js/engine/planner.js', 'js/engine/target.js',
  'js/engine/limiter.js', 'js/engine/aac.js', 'js/engine/ffmpeg.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'vendor/mediabunny/mediabunny.min.mjs', 'vendor/mediabunny/mediabunny.worker.js'
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(APP);
    await c.addAll(CORE);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('trimreel-') && k !== APP && k !== LIB) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.headers.has('range')) return; // zakresy (np. <video>) – zawsze prosto z sieci/przeglądarki
  const scope = new URL(self.registration.scope).pathname;
  const rel = url.pathname.startsWith(scope) ? url.pathname.slice(scope.length) : url.pathname;

  e.respondWith((async () => {
    // FFmpeg i koder AAC: osobna pamięć, tylko po pierwszym użyciu
    if (rel.startsWith('vendor/ffmpeg/') || rel.startsWith('vendor/mediabunny-aac/')) {
      const c = await caches.open(LIB);
      const hit = await c.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') c.put(req, res.clone());
      return res;
    }
    const c = await caches.open(APP);
    if (req.mode === 'navigate') {
      const key = url.origin + url.pathname;
      try {
        const res = await fetch(req);
        if (res.ok) c.put(key, res.clone());
        return res;
      } catch (err) {
        return (await c.match(key)) || (await c.match(scope + 'index.html')) || (await c.match(scope)) || new Response('Offline', { status: 503 });
      }
    }
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit && rel.startsWith('vendor/')) return hit;
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok && res.type === 'basic') c.put(req, res.clone());
      return res;
    } catch (err) {
      return hit || new Response('Offline', { status: 503 });
    }
  })());
});
