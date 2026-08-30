/*
 * Service Worker。
 *
 * PWA としてインストール可能にするため (fetch ハンドラが必須) と、
 * オフラインでも遊べるようにするために置いている。
 *
 * 方針:
 *   - ナビゲーション: ネットワーク優先、失敗したらキャッシュした index.html
 *   - それ以外の同一オリジン GET: キャッシュ優先 + 取得したものを追記
 *
 * `__BUILD_ID__` はビルド時に実際のIDへ置換される (vite.config.ts のプラグイン)。
 * これが無いと、アセットだけが変わって sw.js のバイト列が同一のとき
 * ブラウザは「新しいワーカーは無い」と判断してしまい、
 * インストール済みの PWA に更新が永久に届かない。
 */

const BUILD_ID = "__BUILD_ID__";
const CACHE = `asobaby-${BUILD_ID}`;
const APP_SHELL = ["/", "/index.html", "/manifest.webmanifest", "/icons/icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// 設定コンソールに配信中のビルドIDを見せるため
self.addEventListener("message", (event) => {
  if (event.data === "GET_BUILD_ID" && event.source) {
    event.source.postMessage({ type: "BUILD_ID", buildId: BUILD_ID });
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // sw.js 自身はキャッシュしない (更新検知の生命線)
  if (url.pathname === "/sw.js") return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => caches.match("/index.html").then((r) => r ?? Response.error())),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          void caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
