/* Sevilla a la sombra: funciona sin conexión.
   La app y los datos se guardan al instalarse; los datos se refrescan en segundo plano (stale-while-revalidate).
   El mapa base guarda las teselas que ya has visto. */
const VERSION = "sombra-v2";
const APP = ["./", "index.html", "css/app.css", "js/i18n.js", "js/grafo.js", "js/app.js", "vendor/maplibre-gl.js", "vendor/maplibre-gl.css",
  "data/red.json", "data/red.bin", "data/refugios.geojson", "data/fuentes.geojson", "img/icono.svg", "manifest.webmanifest"];
const TESELAS = "sombra-teselas";
self.addEventListener("install", (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(APP)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION && k !== TESELAS).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (u.origin === location.origin) {
    e.respondWith(caches.open(VERSION).then(async (c) => {
      const hit = await c.match(e.request, { ignoreSearch: true });
      const red = fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
      return hit || red;
    }));
  } else if (/openfreemap|cartocdn/.test(u.hostname)) {
    e.respondWith(caches.open(TESELAS).then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) {
        await c.put(e.request, r.clone());
        const ks = await c.keys();                 // como mucho 2.000 teselas: se borran las más antiguas
        for (const k of ks.slice(0, Math.max(0, ks.length - 2000))) await c.delete(k);
      }
      return r;
    }));
  }
});
