// Wikimedia Commons photos through the site's own domain, at /api/foto?u=<url>:
// the fallback of src/services/photoFallback.ts for devices that cannot reach
// upload.wikimedia.org (the Android TV app on a Philips Google TV, 2026-11).
// Only Commons images: not an open proxy.

const userAgent = "carro-na-tela/1.0 (https://github.com/adrielgamorim/carro-na-tela)";
// A thumbnail's URL names one file at one size: it never changes.
const cacheControl = "public, max-age=2592000, immutable";

/** The Commons URL a request asks for, or null when it is not one. */
export function commonsPhotoUrl(requestUrl: URL): URL | null {
  const value = requestUrl.searchParams.get("u");
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== "upload.wikimedia.org") return null;
  if (!url.pathname.startsWith("/wikipedia/commons/") || url.username || url.password) return null;
  url.search = "";
  url.hash = "";
  return url;
}

export async function proxyPhoto(request: Request, fetcher: typeof fetch = fetch): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Método não permitido", { status: 405 });
  const url = commonsPhotoUrl(new URL(request.url));
  if (!url) return new Response("Só fotos de upload.wikimedia.org/wikipedia/commons/", { status: 400 });
  const upstream = await fetcher(url, { headers: { "User-Agent": userAgent } });
  const type = upstream.headers.get("Content-Type") ?? "";
  if (!upstream.ok) return new Response(`Commons respondeu ${upstream.status}`, { status: upstream.status === 404 ? 404 : 502 });
  if (!type.startsWith("image/")) return new Response("Não é uma imagem", { status: 502 });
  return new Response(request.method === "HEAD" ? null : upstream.body, {
    headers: { "Content-Type": type, "Cache-Control": cacheControl, "X-Content-Type-Options": "nosniff" },
  });
}
