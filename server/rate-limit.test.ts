import { describe, expect, it } from "vitest";
import { overLimit } from "./rate-limit.ts";
import type { RateLimiter } from "./rate-limit.ts";

/** A limiter that lets `allowed` requests through per key. */
function counting(allowed: number): RateLimiter & { keys: string[] } {
  const counts = new Map<string, number>();
  const keys: string[] = [];
  return {
    keys,
    async limit({ key }) {
      keys.push(key);
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return { success: count <= allowed };
    },
  };
}

const from = (ip: string) => new Request("https://site.test/api/fipe/references", { headers: { "CF-Connecting-IP": ip } });

describe("overLimit", () => {
  it("lets requests through until the client's limit, then answers 429", async () => {
    const limiter = counting(2);
    expect(await overLimit(from("1.1.1.1"), limiter)).toBeNull();
    expect(await overLimit(from("1.1.1.1"), limiter)).toBeNull();
    const refused = await overLimit(from("1.1.1.1"), limiter);
    expect(refused?.status).toBe(429);
    expect(refused?.headers.get("Retry-After")).toBe("60");
    // Another client has its own count.
    expect(await overLimit(from("2.2.2.2"), limiter)).toBeNull();
    expect(limiter.keys).toEqual(["1.1.1.1", "1.1.1.1", "1.1.1.1", "2.2.2.2"]);
  });

  it("limits nothing without the binding", async () => {
    expect(await overLimit(from("1.1.1.1"), undefined)).toBeNull();
  });
});
