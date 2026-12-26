// @ts-check
/// <reference lib="webworker" />
/**
 * SurSangat service worker. The build (vite.config.ts) fills in PRECACHE and VERSION and emits
 * this file as sw.js next to index.html, so its scope is the site's BASE_PATH.
 *
 * - Precaches the whole app (shell, scripts, styles, icons): the instrument works offline after
 *   the first visit. All audio is synthesized on the device, so there are no audio files to fetch.
 * - Cache-first for precached files; everything else goes to the network untouched.
 * - Never handles anything under pr-preview/: the live site's scope contains the PR previews,
 *   which register their own, more specific workers.
 * - A new version waits until the page asks it to take over (SKIP_WAITING), so a running
 *   practice session is never reloaded from under the player. The page asks at the next launch,
 *   or right away when the player taps "Update".
 */

// The worker global scope (typed loosely: this file is plain JS).
const sw = /** @type {any} */ (self);

/** @type {string[]} */
const PRECACHE = ["","assets/dist-Bw93jQE0.js","assets/index-B6aWKQwf.css","assets/index-B72eHvS0.js","assets/render.worker-DEEWhNPf.js","assets/render.worker-z2bDOMNg.js","assets/ticker.worker-B8PfRCk1.js","icons/apple-touch-icon.png","icons/favicon.svg","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","manifest.webmanifest"];
/** @type {string} */
const VERSION = "48f3ec8b2af9";

const SCOPE = new URL(sw.registration.scope).pathname;
// Caches are named per scope: the live app and each preview share the origin's Cache Storage,
// and must never delete each other's caches.
const PREFIX = `sursangat:${SCOPE}:`;
const CACHE = `${PREFIX}${VERSION}`;
const PREVIEW_PATH = `${SCOPE}pr-preview/`;

sw.addEventListener('install', (/** @type {ExtendableEvent} */ event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(PRECACHE.map((path) => new Request(new URL(path, sw.registration.scope), { cache: 'reload' }))),
    ),
  );
});

sw.addEventListener('activate', (/** @type {ExtendableEvent} */ event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)));
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener('message', (/** @type {ExtendableMessageEvent} */ event) => {
  // Only the app's own pages may ask for a takeover.
  if (event.origin !== sw.location.origin) return;
  if (event.data && event.data.type === 'SKIP_WAITING') sw.skipWaiting();
});

sw.addEventListener('fetch', (/** @type {FetchEvent} */ event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== sw.location.origin) return;
  if (!url.pathname.startsWith(SCOPE) || url.pathname.startsWith(PREVIEW_PATH)) return;

  if (request.mode === 'navigate') {
    // Single-page app: every navigation inside the scope gets the cached shell.
    event.respondWith(
      caches
        .open(CACHE)
        .then((cache) => cache.match(SCOPE, { ignoreVary: true }))
        .then((shell) => shell || fetch(request)),
    );
    return;
  }

  // ignoreVary: a host that sends `Vary: Origin` would otherwise make every script loaded with
  // `crossorigin` (it carries an Origin header; the precache request didn't) miss the cache, and
  // fail offline. Precached files are content-hashed, so any stored copy is the right one.
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(request, { ignoreSearch: true, ignoreVary: true }))
      .then((hit) => hit || fetch(request)),
  );
});
