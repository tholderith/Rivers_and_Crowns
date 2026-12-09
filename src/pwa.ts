// The installable web app, seen from the page: registers the service worker (pwa/sw.js),
// offers the browser's install prompt, and shows on the title screen how the offline
// download is going and when an update is ready. Only in a production build opened as
// a page of its own: not in the dev server, and not inside another page's frame (the
// claude.ai artifact), where a service worker can't be installed.

interface InstallPrompt extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let installer: InstallPrompt | null = null;
let reg: ServiceWorkerRegistration | null = null;
let progress: { done: number; total: number } | null = null;
let offline = false;
let restarting = false;

const ELEMENT = 'pwa';

const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** The title screen's app line: install, download progress, offline ready, update ready. */
function render() {
  const el = document.getElementById(ELEMENT);
  if (!el) return;
  const parts: string[] = [];
  if (reg?.waiting && navigator.serviceWorker.controller) {
    parts.push('<button class="btn" id="pwaUpdate">Restart to update</button><span>A new version is ready.</span>');
  } else if (installer) {
    parts.push('<button class="btn" id="pwaInstall">Install as an app</button><span>Its own window, plays offline.</span>');
  }
  if (progress && progress.done < progress.total) parts.push(`<span>Saving for offline play: ${Math.floor(100 * progress.done / progress.total)}%</span>`);
  else if (offline && !parts.length) parts.push('<span>Ready to play offline.</span>');
  el.innerHTML = parts.join(' ');
  el.hidden = !parts.length;
  const update = document.getElementById('pwaUpdate');
  if (update) update.onclick = () => { restarting = true; reg?.waiting?.postMessage('rc-skip-waiting'); };
  const install = document.getElementById('pwaInstall');
  if (install && installer) install.onclick = async () => {
    const p = installer!;
    installer = null;
    render();
    await p.prompt();
    if ((await p.userChoice).outcome === 'accepted') void navigator.storage?.persist?.();
  };
}

/** The empty element the title screen puts the app line in; filled once mounted. */
export const pwaSlot = () => `<div class="pwa" id="${ELEMENT}" hidden></div>`;
export const mountPwa = render;

export function initPwa() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || window.top !== window) return;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e as InstallPrompt; render(); });
  addEventListener('appinstalled', () => { installer = null; render(); });
  const sw = navigator.serviceWorker;
  sw.addEventListener('message', e => {
    const m = e.data as { type?: string; done?: number; total?: number };
    if (m?.type === 'rc-progress') progress = { done: m.done!, total: m.total! };
    else if (m?.type === 'rc-ready') { offline = true; progress = null; }
    render();
  });
  sw.addEventListener('controllerchange', () => { if (restarting) location.reload(); });
  sw.register(`${import.meta.env.BASE_URL}sw.js`).then(r => {
    reg = r;
    offline = !!r.active && !r.installing;
    const watch = (w: ServiceWorker | null) => w?.addEventListener('statechange', render);
    watch(r.installing);
    r.addEventListener('updatefound', () => watch(r.installing));
    if (standalone()) void navigator.storage?.persist?.(); // keep the saves and the download
    render();
  }).catch(() => { /* no service worker here (private window, blocked): the game still plays online */ });
}
