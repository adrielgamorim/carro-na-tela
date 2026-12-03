// public/_headers must keep up with the pages: the CSP allows index.html's
// inline script (and the TV test page's) by hash, and photos only from the
// hosts the catalog points to.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const headersFile = readFileSync("public/_headers", "utf8");

/** The CSP of the rule for `path` ("/*", "/tv-teste"). */
function csp(path: string): string {
  const rule = headersFile.split(/\n(?=\S)/).find((block) => block.split("\n")[0]?.trim() === path);
  const line = rule?.split("\n").find((entry) => entry.trim().startsWith("Content-Security-Policy:"));
  return line?.split(":").slice(1).join(":").trim() ?? "";
}

function inlineScriptHashes(file: string): string[] {
  return [...readFileSync(file, "utf8").matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    (match) => `'sha256-${createHash("sha256").update(match[1] ?? "").digest("base64")}'`,
  );
}

describe("public/_headers", () => {
  it("allows the inline scripts by their current hash", () => {
    for (const hash of inlineScriptHashes("index.html")) expect(csp("/*")).toContain(hash);
    for (const hash of inlineScriptHashes("public/tv-teste.html")) expect(csp("/tv-teste")).toContain(hash);
  });

  // The catalog is generated (npm run build:catalog), not in git: a fresh clone
  // has none until the first build.
  it.skipIf(!existsSync("public/catalog/index.json"))("allows every photo host of the catalog", () => {
    const hosts = new Set<string>();
    const scan = (text: string) => {
      for (const match of text.matchAll(/"thumb":"(https?:\/\/[^/"]+)/g)) if (match[1]) hosts.add(match[1]);
    };
    scan(readFileSync("public/catalog/index.json", "utf8"));
    for (const file of readdirSync("public/catalog/galeria")) scan(readFileSync(join("public/catalog/galeria", file), "utf8"));
    expect(hosts.size).toBeGreaterThan(0);
    for (const host of hosts) expect(csp("/*")).toContain(host);
  });

  it("caches the hashed assets for good", () => {
    expect(headersFile).toMatch(/\/assets\/\*\n\s+Cache-Control: public, max-age=31536000, immutable/);
  });
});
