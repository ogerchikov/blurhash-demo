self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const directory = new URL("./", self.location.href).pathname;
  const delay = Number(url.searchParams.get("preview-demo-delay"));
  if (
    url.origin !== self.location.origin
    || !url.pathname.startsWith(`${directory}images/`)
    || ![800, 1500].includes(delay)
    || event.request.destination !== "image"
  ) return;

  // Only this demo's explicitly marked image requests get simulated latency.
  event.respondWith((async () => {
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (event.request.signal.aborted) {
      throw new DOMException("Demo image request canceled", "AbortError");
    }
    return fetch(event.request);
  })());
});
