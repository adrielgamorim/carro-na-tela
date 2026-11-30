import { describe, expect, it } from "vitest";
import { commonsPhotoUrl, proxyPhoto } from "./photo-proxy.ts";

const photo = "https://upload.wikimedia.org/wikipedia/commons/thumb/5/59/A.jpg/500px-A.jpg";
const ask = (url: string) => new Request(`https://site.test/api/foto?u=${encodeURIComponent(url)}`);

describe("commonsPhotoUrl", () => {
  it("takes only Commons photos on upload.wikimedia.org", () => {
    expect(commonsPhotoUrl(new URL(ask(photo).url))?.href).toBe(photo);
    expect(commonsPhotoUrl(new URL(ask("https://evil.test/wikipedia/commons/x.jpg").url))).toBeNull();
    expect(commonsPhotoUrl(new URL(ask("http://upload.wikimedia.org/wikipedia/commons/x.jpg").url))).toBeNull();
    expect(commonsPhotoUrl(new URL(ask("https://upload.wikimedia.org/other/x.jpg").url))).toBeNull();
    expect(commonsPhotoUrl(new URL("https://site.test/api/foto"))).toBeNull();
  });
});

describe("proxyPhoto", () => {
  it("passes the image on, cacheable", async () => {
    const fetcher = (async () => new Response("jpg", { headers: { "Content-Type": "image/jpeg" } })) as typeof fetch;
    const response = await proxyPhoto(ask(photo), fetcher);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/jpeg");
    expect(response.headers.get("Cache-Control")).toContain("max-age");
    expect(await response.text()).toBe("jpg");
  });

  it("refuses other URLs and non-images", async () => {
    const page = (async () => new Response("<html>", { headers: { "Content-Type": "text/html" } })) as typeof fetch;
    expect((await proxyPhoto(ask("https://evil.test/a.jpg"), page)).status).toBe(400);
    expect((await proxyPhoto(ask(photo), page)).status).toBe(502);
  });
});
