const CACHE_NAME = 'voice-fit-coach-v3';
const APP_SHELL = [
  './',
  './index.html',
  './css/style.css',
  './js/app.js',
  './js/workout.js',
  './js/exercises.js',
  './js/voice.js',
  './js/bgm.js',
  './manifest.json',
  './icons/icon.svg',
  './icons/poses/plank.svg',
  './icons/poses/squat.svg',
  './icons/poses/pushup.svg',
  './icons/poses/jumping_jack.svg',
  './icons/poses/high_knees.svg',
  './icons/poses/burpee.svg',
  './icons/poses/side_plank.svg',
  './icons/poses/lunge.svg',
  './icons/poses/crunch.svg',
  './icons/poses/mountain_climber.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  // ネットワーク優先: オンライン時は常に最新を取得し、オフライン時のみキャッシュにフォールバックする
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
