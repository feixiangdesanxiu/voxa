/* VOXA offline shell. Network-first so local edits are picked up immediately. */

const CACHE_NAME = "voxa-shell-v2";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./js/analysis-worker.js",
  "./js/analysis.js",
  "./js/audio.js",
  "./js/charts.js",
  "./js/demo.js",
  "./js/dsp.js",
  "./js/dsp-voice.js",
  "./js/exercises.js",
  "./js/icons.js",
  "./js/note-files.js",
  "./js/practice.js",
  "./js/practice-scoring.js",
  "./js/practice-views.js",
  "./js/scoring.js",
  "./js/store.js",
  "./js/views.js",
  "./js/vibrato.js",
  "./models/vibrato-v2_2-quality.json",
  "./models/vibrato-v2_2-quality.bin",
  "./manifest.webmanifest",
  "./assets/favicon.svg",
  "./assets/icon-192.png",
  "./assets/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          const shell = await caches.match("./index.html");
          if (shell) return shell;
        }
        return new Response("当前网络不可用，且这份资源还没有缓存。", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      })
  );
});
