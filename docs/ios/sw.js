/* Troubadour for iPhone: keeps the app itself on the phone so it opens without a connection.
 * Stories and sounds live in IndexedDB, not here. Bump VERSION to ship an update. */
const VERSION = '261209.1';
const SHELL = `troubadour-ios-${VERSION}`;
const FONTS = 'troubadour-ios-fonts';
const FILES = [
  './',
  'index.html',
  'app.js',
  'db.js',
  'cover.js',
  '../shared/install.js',
  'ios.css',
  '261014_troubadour_ios.webmanifest',
  '261014_keep_awake.mp4',
  'icons/261014_troubadour_ios_180.png',
  'icons/261014_troubadour_ios_192.png',
  'icons/261014_troubadour_ios_512.png',
  '../shared/tokens.css',
  '../shared/troubadour-settings.js',
  '../shared/components.css',
  '../shared/fonts.css',
  '../shared/fonts/grenze-troubadour-600.woff2',
  '../shared/fonts/tektur-500.woff2',
  '../shared/fonts/tektur-700.woff2',
  '../shared/fonts/atkinson-next-400.woff2',
  '../shared/fonts/atkinson-next-500.woff2',
  '../shared/fonts/atkinson-next-600.woff2',
  '../shared/fonts/atkinson-next-700.woff2',
  '../shared/fonts/fira-code-500.woff2',
  '../shared/troubadour-ui.js',
  '../shared/troubadour-engine.js',
  '../shared/troubadour-voice.js',
  '../shared/troubadour-intro.js', '../shared/troubadour-music.js',
  '../play/style.css',
  '../troupe/troupe.css',
  '../troupe/troubadour-format.js',
  '../troupe/sound-credit.js',
  '../auth/account.js',
  '../themes.js',
  '../icons/261013_troubadour_icon.svg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('troubadour-ios-') && k !== SHELL && k !== FONTS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const shellUrls = new Set(FILES.map((f) => new URL(f, self.registration.scope).href));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Google Fonts: once fetched, always from the phone.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(FONTS).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') c.put(req, res.clone());
      return res;
    }));
    return;
  }

  // The app shell: fresh from the network when online (quick timeout), from the phone otherwise.
  const href = url.origin + url.pathname;
  if (req.mode === 'navigate' || shellUrls.has(href)) {
    e.respondWith((async () => {
      const cache = await caches.open(SHELL);
      const key = req.mode === 'navigate' ? new URL('./', self.registration.scope).href : href;
      try {
        const res = await Promise.race([
          fetch(req, { cache: 'no-cache' }),
          new Promise((_, ko) => setTimeout(() => ko(new Error('slow')), 3500)),
        ]);
        if (res.ok) cache.put(key, res.clone());
        return res;
      } catch (err) {
        const hit = await cache.match(key, { ignoreSearch: true });
        if (hit) return hit;
        throw err;
      }
    })());
  }
  // Everything else (Recueil, discovery sounds) goes straight to the network: it is stored in IndexedDB once added.
});
