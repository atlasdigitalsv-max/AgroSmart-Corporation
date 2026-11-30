/**
 * AgroSmart PWA Service Worker — Offline-First Field Resilience
 * Caches same-origin app shell assets with Network-First + Cache-Fallback strategy.
 */
const CACHE_NAME = 'agrosmart-v2-shell';

const APP_SHELL = [
    './',
    './index.html',
    './dashboard.html',
    './crop_detail.html',
    './crop_create.html',
    './catalog.html',
    './about.html',
    './drones.html',
    './ai_chat.html',
    './agrored.html',
    './moon_calendar.html',
    './services.html',
    './css/modern_agro.css',
    './js/config.js',
    './js/crop_catalog.js',
    './js/database.js',
    './js/layout.js',
    './js/agronomy-engine.js',
    './js/drone-mission.js',
    './js/edge-vision.js',
    './js/offline-map.js',
    './js/traceability.js',
    './js/jarvis.js',
    './js/ai_chat.js'
];

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) =>
            Promise.all(
                APP_SHELL.map((url) =>
                    cache.add(url).catch(() => Promise.resolve())
                )
            )
        )
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys
                    .filter((key) => key !== CACHE_NAME)
                    .map((oldKey) => caches.delete(oldKey))
            )
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;

    const reqUrl = new URL(event.request.url);
    if (reqUrl.origin !== self.location.origin) return;

    event.respondWith(
        fetch(event.request)
            .then((networkRes) => {
                if (networkRes && networkRes.ok && networkRes.type === 'basic') {
                    const copy = networkRes.clone();
                    caches.open(CACHE_NAME).then((cache) => {
                        cache.put(event.request, copy).catch(() => {});
                    });
                }
                return networkRes;
            })
            .catch(() =>
                caches.match(event.request).then(
                    (cached) => cached || caches.match('./dashboard.html') || new Response('Offline', { status: 503 })
                )
            )
    );
});
