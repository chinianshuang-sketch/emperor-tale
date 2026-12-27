// 霜酱之文游万卷 · Service Worker (PWA 安全缓存策略)
// 原则：仅缓存同源静态应用壳与图标；完全放行非 GET、跨源大模型 API 与 SSE 流式请求，绝不干扰正常游玩。

const CACHE_NAME = 'shuang-wenyou-pwa-v1';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  './favicon-32x32.png',
  './favicon.ico'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      for (const url of CORE_ASSETS) {
        try {
          const req = new Request(url, { cache: 'reload' });
          const res = await fetch(req);
          if (res && res.ok) {
            await cache.put(url, res.clone());
          }
        } catch (err) {
          // 单个资源拉取失败不阻塞整体安装
        }
      }
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // 1. 只处理 GET；POST/PUT/DELETE（如大模型推理、Embedding 接口）彻底放行
  if (req.method !== 'GET') return;

  // 2. 带鉴权头或 SSE 流式请求彻底放行
  const accept = req.headers.get('accept') || '';
  if (req.headers.has('authorization') || accept.includes('text/event-stream')) return;

  const url = new URL(req.url);

  // 3. 仅处理同源请求；第三方 API / CDN 及本站免费中转 /free-api/ 直接走原生网络，绝不拦截
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/free-api/')) return;

  // 4. HTML 文档导航：Network-First（联网永远拿最新部署版，断网回退缓存）
  const isNav = req.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('/index.html');
  if (isNav) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match('./index.html') || await caches.match('./');
          return cached || Response.error();
        })
    );
    return;
  }

  // 5. 同源静态图标与 manifest：Cache-First + 缺失回源缓存
  const isStaticAsset = /\.(png|ico|webmanifest|svg|webp|jpg|jpeg)$/i.test(url.pathname);
  if (isStaticAsset) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
  }
});
