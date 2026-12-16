// sw.js: アプリシェル（同一オリジン）だけをキャッシュする。GitHub API はキャッシュしない。
var CACHE = 'guide-app-v1';
var SHELL = ['index.html', 'styles.css', 'parser.js', 'app.js', 'manifest.webmanifest', 'icon.svg', 'dummy-data/characters.json'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (keys) { return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/dummy-data/') === 0 || SHELL.indexOf(url.pathname.split('/').pop()) >= 0) {
    e.respondWith(caches.match(e.request).then(function (r) { return r || fetch(e.request); }));
  }
});
