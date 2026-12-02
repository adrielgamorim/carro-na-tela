// Photos come straight from upload.wikimedia.org. Some devices cannot reach it
// (the Android TV app on a Philips Google TV, 2026-11): a photo that fails
// there is fetched again through the site's own domain (/api/foto,
// server/photo-proxy.ts). Once that works, the rest of the visit asks the
// site first, so each photo does not have to fail before it shows.

const commons = "https://upload.wikimedia.org/";
const sessionKey = "carro-na-tela:fotos-pelo-site";

/** The same photo through the site. */
export function proxiedPhoto(url: string): string {
  return `/api/foto?u=${encodeURIComponent(url)}`;
}

let viaSite = false;

function readSession(): boolean {
  try {
    return window.sessionStorage.getItem(sessionKey) === "1";
  } catch {
    return false;
  }
}

function rememberViaSite() {
  if (viaSite) return;
  viaSite = true;
  try {
    window.sessionStorage.setItem(sessionKey, "1");
  } catch {
    // Without storage, only this page load goes through the site.
  }
  for (const image of document.querySelectorAll("img")) redirect(image);
}

function redirect(image: HTMLImageElement) {
  const src = image.getAttribute("src") ?? "";
  if (src.startsWith(commons)) image.setAttribute("src", proxiedPhoto(src));
}

/**
 * Whether a failed photo is likely the network, not a missing file. Commons
 * makes thumbnails of up to 500 px for practically every photo (cards, the
 * gallery's fallback size and its strip), while a larger one (the gallery's
 * 960 px) does not exist for small originals, and the gallery falls back to
 * 500 px by itself. On a TV, where the network is the known problem, any
 * photo is retried.
 */
export function worthRetrying(src: string, onTv: boolean): boolean {
  if (viaSite || onTv) return true;
  const width = Number(/\/(\d+)px-[^/]*$/.exec(src)?.[1]);
  return width > 0 && width <= 500;
}

export function installPhotoFallback(): void {
  viaSite = readSession();
  document.addEventListener(
    "error",
    (event) => {
      const image = event.target;
      if (!(image instanceof HTMLImageElement)) return;
      const src = image.getAttribute("src") ?? "";
      if (src.startsWith(commons) && worthRetrying(src, "tv" in document.documentElement.dataset)) {
        image.setAttribute("src", proxiedPhoto(src));
      }
    },
    true,
  );
  document.addEventListener(
    "load",
    (event) => {
      const image = event.target;
      if (image instanceof HTMLImageElement && (image.getAttribute("src") ?? "").startsWith("/api/foto?")) rememberViaSite();
    },
    true,
  );
  // New photos (cards rendered while scrolling, galleries) once the site is the way.
  new MutationObserver((records) => {
    if (!viaSite) return;
    for (const record of records) {
      if (record.target instanceof HTMLImageElement) redirect(record.target);
      for (const node of record.addedNodes) {
        if (node instanceof HTMLImageElement) redirect(node);
        else if (node instanceof Element) node.querySelectorAll("img").forEach(redirect);
      }
    }
  }).observe(document.documentElement, { subtree: true, childList: true, attributeFilter: ["src"] });
}
