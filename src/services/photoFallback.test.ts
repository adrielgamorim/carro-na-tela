import { describe, expect, it } from "vitest";
import { worthRetrying } from "./photoFallback";

const thumb = (width: number) =>
  `https://upload.wikimedia.org/wikipedia/commons/thumb/5/59/A_b.jpg/${width}px-A_b.jpg`;

describe("worthRetrying", () => {
  it("retries the sizes Commons always has, not the larger ones", () => {
    expect(worthRetrying(thumb(500), false)).toBe(true);
    expect(worthRetrying(thumb(250), false)).toBe(true);
    expect(worthRetrying(thumb(960), false)).toBe(false);
    expect(worthRetrying(thumb(1280), false)).toBe(false);
    expect(worthRetrying("https://upload.wikimedia.org/wikipedia/commons/5/59/A_b.jpg", false)).toBe(false);
  });

  it("retries anything on a TV", () => {
    expect(worthRetrying(thumb(960), true)).toBe(true);
  });
});
