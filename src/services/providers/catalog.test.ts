import { afterEach, describe, expect, it, vi } from "vitest";

// The index loader tells a catalog that was never generated (the server answers
// with the app's page) from one that is broken (JSON cut short), which is an
// error worth retrying.

async function freshLoader() {
  vi.resetModules();
  return import("./catalog");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("loadCatalogIndex", () => {
  it("is missing when the server answers with the app's page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<!doctype html><div id=root>", { headers: { "Content-Type": "text/html" } })),
    );
    const { loadCatalogIndex } = await freshLoader();
    await expect(loadCatalogIndex()).resolves.toBeNull();
  });

  it("fails on a JSON cut short, and loads again on retry", async () => {
    const fetch = vi.fn(async () => new Response('{"version":2,"snap', { headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetch);
    const { loadCatalogIndex } = await freshLoader();
    await expect(loadCatalogIndex()).rejects.toThrow();
    const calls = fetch.mock.calls.length;
    await expect(loadCatalogIndex()).rejects.toThrow();
    // Not the same failed promise: the file was asked for again.
    expect(fetch.mock.calls.length).toBeGreaterThan(calls);
  });
});
