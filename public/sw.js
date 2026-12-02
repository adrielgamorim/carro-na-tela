// Service worker of the production build (registered in src/main.tsx).
// - /assets/ files have a content hash in the name: cache first. Those of
//   builds older than the last two are deleted (asset-list.json, written by
//   the build, lists the current ones), so the cache does not grow with every
//   deploy while a tab opened before the last one still finds its chunks.
// - The page and the catalog JSONs change (daily update): network first, the
//   cache only when offline (or when the network hangs and a copy exists), so
//   the last catalog seen still opens. A JSON is stored again only when its
//   ETag changed: the index has 6 MB.
// - The FIPE and photo proxies (/api/) are never cached here.
// Bump the version to drop every cached file.
const cacheName = "carro-na-tela-v1";
const scope = new URL(self.registration.scope);
// With a copy in the cache, wait this long for the network's answer.
const networkTimeoutMs = 6000;
// Old assets are looked for at most this often.
const pruneEveryMs = 6 * 60 * 60 * 1000;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== cacheName).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

let lastPrune = 0;
// The asset lists of the current and the previous build, kept in the cache.
const listsKey = new URL("__asset-lists__", scope).href;

/** Deletes cached assets that neither the current nor the previous build has. */
async function pruneAssets() {
  const now = Date.now();
  if (now - lastPrune < pruneEveryMs) return;
  lastPrune = now;
  try {
    const response = await fetch(new URL("asset-list.json", scope), { cache: "no-store" });
    if (!response.ok) return;
    const latest = await response.json();
    const cache = await caches.open(cacheName);
    const stored = await cache.match(listsKey).then((saved) => saved?.json()).catch(() => undefined);
    const sameBuild = JSON.stringify(stored?.current) === JSON.stringify(latest);
    const lists = { current: latest, previous: sameBuild ? (stored?.previous ?? []) : (stored?.current ?? []) };
    await cache.put(listsKey, new Response(JSON.stringify(lists), { headers: { "Content-Type": "application/json" } }));
    const keep = new Set([...lists.current, ...lists.previous].map((path) => new URL(path, scope).href));
    const assets = new URL("assets/", scope).href;
    for (const request of await cache.keys()) {
      if (request.url.startsWith(assets) && !keep.has(request.url)) await cache.delete(request);
    }
  } catch {
    // Offline or an old build without the list: try again later.
    lastPrune = 0;
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  // A missing old file comes back as the app page (the host's single-page
  // fallback, status 200): never keep that under a .js or .css name.
  const html = (response.headers.get("Content-Type") ?? "").includes("text/html");
  if (response.ok && !html) (await caches.open(cacheName)).put(request, response.clone());
  return response;
}

/** Stores the answer unless the cached copy has the same ETag. */
async function store(key, response, cached) {
  const etag = response.headers.get("ETag");
  if (etag && cached?.headers.get("ETag") === etag) return;
  await (await caches.open(cacheName)).put(key, response);
}

function networkFirst(event, fallbackUrl) {
  const { request } = event;
  const key = fallbackUrl ?? request;
  const network = fetch(request);
  // Handled below, once the cache answers; this keeps an early failure quiet.
  network.catch(() => undefined);
  return caches.match(key).then((cached) => {
    const fromNetwork = network.then((response) => {
      if (response.ok) event.waitUntil(store(key, response.clone(), cached));
      return response;
    });
    if (!cached) return fromNetwork;
    // Offline, or a network that hangs: the copy, while the network may still
    // answer and refresh it for the next time.
    const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), networkTimeoutMs));
    event.waitUntil(fromNetwork.catch(() => undefined));
    return Promise.race([fromNetwork.catch(() => cached), timeout]);
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length);
  if (path.startsWith("api/") || path === "asset-list.json") return;
  if (request.mode === "navigate") {
    // Every view of the app is the same page (?view=…): one cached copy serves
    // all. Other pages (/tv-teste) keep their own copy.
    event.respondWith(networkFirst(event, path === "" ? scope.href : undefined));
    event.waitUntil(pruneAssets());
  } else if (path.startsWith("assets/")) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(networkFirst(event));
  }
});
