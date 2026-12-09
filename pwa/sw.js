// Service worker for the installable web app. The build (pwa/vitePlugin.ts) puts
// `const VERSION` and `const PRECACHE` (every file of the build with a content hash)
// in front of this file and writes it as dist/sw.js.
//
// Install downloads the whole game (about 65 MB) so it plays offline; files whose hash
// matches the copy from an earlier version are taken from that copy instead of the network.
// A new version waits until the player restarts (the title screen offers it), so a game in
// progress never mixes old code with new files. Google Fonts are kept as they are first used.
/* global VERSION, PRECACHE */

const CACHE = `rc-${VERSION}`;
const FONTS = 'rc-fonts';
const BASE = new URL('./', self.location).href;
const REV = 'x-rc-rev';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

async function tell(msg) {
  for (const c of await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })) c.postMessage(msg);
}

async function stamped(res, rev) {
  const headers = new Headers(res.headers);
  headers.set(REV, rev);
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers });
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // this version's cache first (a download cut short resumes), then any older version's
    const names = (await caches.keys()).filter((n) => n.startsWith('rc-') && n !== FONTS);
    const sources = await Promise.all([CACHE, ...names.filter((n) => n !== CACHE)].map((n) => caches.open(n)));
    const queue = PRECACHE.slice();
    const total = queue.length;
    let done = 0;
    const worker = async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        const url = new URL(item.url, BASE).href;
        let res = null;
        for (const src of sources) {
          const hit = await src.match(url);
          if (hit && hit.headers.get(REV) === item.rev) { res = hit; break; }
        }
        if (!res) {
          const net = await fetch(url, { cache: 'reload' });
          if (!net.ok) throw new Error(`${url}: ${net.status}`);
          res = await stamped(net, item.rev);
        }
        if (res !== null) await cache.put(url, res);
        done++;
        if (done % 25 === 0 || done === total) await tell({ type: 'rc-progress', done, total });
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const n of await caches.keys()) if (n.startsWith('rc-') && n !== CACHE && n !== FONTS) await caches.delete(n);
    await self.clients.claim();
    await tell({ type: 'rc-ready' });
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'rc-skip-waiting') self.skipWaiting();
});

async function fromCache(request, url) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(url, { ignoreSearch: true });
  return hit ?? fetch(request);
}

async function font(request) {
  const cache = await caches.open(FONTS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin && url.href.startsWith(BASE)) {
    const target = request.mode === 'navigate' ? `${BASE}index.html` : url.origin + url.pathname;
    event.respondWith(fromCache(request, target));
  } else if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(font(request));
  }
});
