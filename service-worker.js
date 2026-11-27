/* البرلمان الطلابي — Service Worker
 *
 * غيّر VERSION عند أي تعديل على ملفات الموقع الثابتة ليصل التحديث للزوّار
 * (تغيّر محتوى هذا الملف هو ما يجعل المتصفح يكتشف إصدارًا جديدًا).
 *
 * ما يُخزَّن مؤقتًا:  هيكل الموقع (index/offline/manifest/icons)، خطوط Google، ومكتبات Firebase (إصدار ثابت).
 * ما لا يُخزَّن أبدًا: بيانات Firebase (قاعدة البيانات، تسجيل الدخول، التخزين)، الطلبات غير GET، أي مورد آخر.
 */
const VERSION = 'v1.0.9';
const PREFIX = 'parliament-';
const SHELL_CACHE = PREFIX + 'shell-' + VERSION;
const RUNTIME_CACHE = PREFIX + 'runtime-' + VERSION;
const RUNTIME_MAX_ENTRIES = 60;
const NAV_TIMEOUT_MS = 4000;

// كل المسارات نسبية لمكان الـ Service Worker، فتعمل داخل مجلد المستودع على GitHub Pages
const SCOPE = new URL('./', self.location).href;
const u = (p) => new URL(p, SCOPE).href;
const INDEX_URL = u('./index.html');
const OFFLINE_URL = u('./offline.html');

const SHELL_ASSETS = [
  u('./'),
  INDEX_URL,
  OFFLINE_URL,
  u('./manifest.webmanifest'),
  u('./pwa.css'),
  u('./pwa.js'),
  u('./favicon.ico'),
  u('./icons/icon-192.png'),
  u('./icons/icon-512.png'),
  u('./icons/maskable-192.png'),
  u('./icons/maskable-512.png'),
  u('./icons/apple-touch-icon.png'),
  u('./icons/favicon-32.png'),
  u('./icons/favicon-16.png')
];

// مضيفات خارجية مسموح بتخزينها (موارد ثابتة فقط)
function runtimeKind(url) {
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') return 'swr';
  if (url.hostname === 'cdnjs.cloudflare.com' && url.pathname.startsWith('/ajax/libs/firebase/')) return 'cache-first';
  if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/npm/firebase@')) return 'cache-first';
  return null;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      cache.addAll(SHELL_ASSETS.map((href) => new Request(href, { cache: 'reload' })))
    )
    // لا نستدعي skipWaiting هنا: التحديث يُفعَّل عندما يضغط الزائر «حدّث الآن».
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = [SHELL_CACHE, RUNTIME_CACHE];
      const names = await caches.keys();
      await Promise.all(
        names.filter((n) => n.startsWith(PREFIX) && !keep.includes(n)).map((n) => caches.delete(n))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (req.mode === 'navigate') {
    if (url.origin === self.location.origin) event.respondWith(handleNavigation(req, url));
    return;
  }

  if (url.origin === self.location.origin) {
    if (!url.href.startsWith(SCOPE)) return;
    event.respondWith(staleWhileRevalidate(req, SHELL_CACHE, false));
    return;
  }

  const kind = runtimeKind(url);
  if (kind === 'swr') event.respondWith(staleWhileRevalidate(req, RUNTIME_CACHE, true));
  else if (kind === 'cache-first') event.respondWith(cacheFirst(req, RUNTIME_CACHE));
  // أي طلب آخر (Firebase وغيره): لا نتدخل إطلاقًا ويذهب مباشرة للشبكة.
});

/* التنقل: الشبكة أولًا (محتوى حديث)، ثم النسخة المخزّنة، ثم صفحة عدم الاتصال */
async function handleNavigation(req, url) {
  const cache = await caches.open(SHELL_CACHE);
  const isRoot = url.href === SCOPE || url.href === INDEX_URL || url.pathname === new URL(SCOPE).pathname;
  try {
    // cache:'no-cache' يفرض التحقق من الخادم (ETag) فلا تُعرض نسخة قديمة من ذاكرة المتصفح المؤقتة (GitHub Pages يرسل max-age=600)
    let res = await fetchWithTimeout(req.url, { cache: 'no-cache', credentials: 'same-origin' }, NAV_TIMEOUT_MS);
    if (res && res.redirected) res = await fetchWithTimeout(req, undefined, NAV_TIMEOUT_MS); // طلب التنقّل لا يقبل استجابة معاد توجيهها
    if (res && res.ok && isRoot) cache.put(INDEX_URL, res.clone());
    return res;
  } catch (err) {
    const cached = (await cache.match(INDEX_URL)) || (await cache.match(SCOPE));
    if (cached) return cached;
    const offline = await cache.match(OFFLINE_URL);
    return offline || new Response('أنت غير متصل بالإنترنت.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

function fetchWithTimeout(req, init, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(req, init).then(
      (r) => { clearTimeout(t); resolve(r); },
      (e) => { clearTimeout(t); reject(e); }
    );
  });
}

/* طلب CORS قابل للفحص (مضيفات CDN المسموحة ترسل ترويسات CORS) مع رجوع للطلب الأصلي */
async function fetchCheckable(req, cors) {
  if (cors) {
    try {
      const r = await fetch(req.url, { mode: 'cors', credentials: 'omit' });
      if (r) return r;
    } catch (e) { /* نجرّب الطلب الأصلي */ }
  }
  // موارد الموقع نفسه: نتحقق من الخادم عند التحديث الخلفي بدل الاعتماد على ذاكرة المتصفح المؤقتة
  return new URL(req.url).origin === self.location.origin ? fetch(req.url, { cache: 'no-cache' }) : fetch(req);
}

async function staleWhileRevalidate(req, cacheName, cors) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req, { ignoreSearch: false });
  const network = fetchCheckable(req, cors)
    .then(async (res) => {
      if (res && res.ok) {
        await cache.put(req, res.clone());
        if (cacheName === RUNTIME_CACHE) trimCache(cache, RUNTIME_MAX_ENTRIES);
      }
      return res;
    })
    .catch(() => null);
  if (cached) { network.catch(() => {}); return cached; }
  const res = await network;
  return res || new Response('', { status: 503, statusText: 'Offline' });
}

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const res = await fetchCheckable(req, true);
    if (res && res.ok) {
      await cache.put(req, res.clone());
      trimCache(cache, RUNTIME_MAX_ENTRIES);
    }
    return res;
  } catch (e) {
    return new Response('', { status: 503, statusText: 'Offline' });
  }
}

async function trimCache(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}
