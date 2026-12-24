// Service worker: lets TabLab open without an internet connection after the first visit.
// Network first, so a new version shows up straight away; the saved copy is used when offline.

// The version of TabLab. The pages have it in the address of every script and style sheet (js/main.js?v=7), so that
// they never start with files of two versions. `node tools/version.mjs` changes it everywhere.
const VERSION = 8;
const CACHE = `tablab-v${VERSION}`;

// Everything the app needs to start. Keep in sync with the files in the repository
// (tests/unit/files.test.mjs checks that each one exists).
const CORE = [
  './',
  'index.html',
  'about.html',
  'slides.html',
  'css/theme.css',
  'css/styles.css',
  'css/looks.css',
  'css/stage.css',
  'css/retro.css',
  'css/tour.css',
  'css/tour-looks.css',
  'manifest.webmanifest',
  'js/main.js',
  'js/core/bends.js',
  'js/core/constants.js',
  'js/core/guitarPro.js',
  'js/core/model.js',
  'js/core/timing.js',
  'js/core/textTab.js',
  'js/ui/editor.js',
  'js/ui/render.js',
  'js/ui/notation.js',
  'js/ui/glyphs.js',
  'js/ui/storage.js',
  'js/ui/guitarPro.js',
  'js/ui/syncPanel.js',
  'js/ui/icons.js',
  'js/ui/shortcuts.js',
  'js/ui/about.js',
  'js/looks/looks.js',
  'js/looks/pages.js',
  'js/looks/palettes.js',
  'js/looks/retro-dots.js',
  'js/looks/retro-lcd.js',
  'js/looks/retro-pedals.js',
  'js/looks/retro-pick.js',
  'js/looks/retro-rug.js',
  'js/looks/retro-signs.js',
  'js/looks/retro.js',
  'js/looks/scenery.js',
  'js/looks/score.js',
  'js/looks/stage-crowd.js',
  'js/looks/stage-fx.js',
  'js/looks/stage-lights.js',
  'js/looks/stage-signs.js',
  'js/looks/stage-strings.js',
  'js/looks/stage-strip.js',
  'js/looks/stage.js',
  'js/looks/transport.js',
  'js/audio/engine.js',
  'js/audio/pluck.js',
  'js/audio/sounds.js',
  'js/audio/soundmap.js',
  'js/audio/analysis.js',
  'js/audio/ears.js',
  'js/audio/listen.js',
  'js/audio/listenWorker.js',
  'js/tour.js',
  'vendor/alphatab/alphaTab.min.js',
  'vendor/signalsmith/SignalsmithStretch.mjs',
  'assets/fonts/BarlowCondensed-Bold.woff2',
  'assets/fonts/BarlowCondensed-SemiBold.woff2',
  'assets/fonts/PermanentMarker-Regular.woff2',
  'assets/fonts/Shrikhand-Regular.woff2',
  'assets/themes/classic.webp',
  'assets/themes/retro.webp',
  'assets/themes/stage.webp',
  'assets/logo-mark.svg',
  'assets/icons/icon.svg',
  'assets/icons/favicon.svg',
  'assets/icons/apple-touch-icon.png',
  'assets/icons/favicon-32.png',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
  'examples/first-steps.tablab',
  'examples/campfire-strum.tablab',
  'examples/power-chord-riff.tablab',
];

/** The address that the pages use for a file. */
const address = (file) => (/^(css|js)\/|\.mjs$/.test(file) ? `${file}?v=${VERSION}` : file);

/**
 * The same request, but always checked with the server. GitHub Pages lets browsers use a file for ten minutes
 * without asking, and just after an update that would mix old files with new ones.
 */
function fresh(req) {
  try {
    return new Request(req, { cache: 'no-cache' });
  } catch {
    return req; // a browser that does not allow this for opening a page
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(CORE.map((file) => fresh(address(file)))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tablab-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(fresh(req))
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(req, copy)));
        }
        return res;
      })
      .catch(() =>
        caches.match(req, { ignoreSearch: true }).then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())),
      ),
  );
});
