// Commons' API gives thumbnails on thumb.wikimedia.org with a tracking query
// ("?utm_source=…"). Some TV browsers fail to load that host (a Philips Google
// TV, 2026-11), while upload.wikimedia.org serves the same paths everywhere:
// the served files use it, without the query.

const thumbHost = "https://thumb.wikimedia.org/";
const uploadHost = "https://upload.wikimedia.org/";

/** The URL as served: upload.wikimedia.org, no utm_ query. */
export function servedPhotoUrl(url: string): string {
  if (!url.startsWith(thumbHost) && !url.startsWith(uploadHost)) return url;
  const path = url.startsWith(thumbHost) ? url.slice(thumbHost.length) : url.slice(uploadHost.length);
  return `${uploadHost}${path.replace(/\?utm_[^#]*$/, "")}`;
}

/** A copy of `value` with every Wikimedia photo URL in it as served. */
export function withServedPhotoUrls<T>(value: T): T {
  return JSON.parse(JSON.stringify(value), (_key, item: unknown) =>
    typeof item === "string" ? servedPhotoUrl(item) : item,
  ) as T;
}
