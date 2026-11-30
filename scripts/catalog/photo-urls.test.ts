import { describe, expect, it } from "vitest";
import { servedPhotoUrl, withServedPhotoUrls } from "./photo-urls.ts";

const thumb =
  "https://thumb.wikimedia.org/wikipedia/commons/thumb/5/59/Belo_Horizonte_%28December_2024%29_622.jpg/500px-Belo_Horizonte_%28December_2024%29_622.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail";
const served =
  "https://upload.wikimedia.org/wikipedia/commons/thumb/5/59/Belo_Horizonte_%28December_2024%29_622.jpg/500px-Belo_Horizonte_%28December_2024%29_622.jpg";

describe("servedPhotoUrl", () => {
  it("serves Commons thumbnails from upload.wikimedia.org without the tracking query", () => {
    expect(servedPhotoUrl(thumb)).toBe(served);
    expect(servedPhotoUrl(served)).toBe(served);
  });

  it("leaves other URLs alone", () => {
    expect(servedPhotoUrl("https://commons.wikimedia.org/wiki/File:X.jpg")).toBe("https://commons.wikimedia.org/wiki/File:X.jpg");
    expect(servedPhotoUrl("imprensa/honda/cg.jpg")).toBe("imprensa/honda/cg.jpg");
  });

  it("rewrites every URL inside a value", () => {
    expect(withServedPhotoUrls({ models: [{ image: { thumb, page: "p" } }], n: 1 })).toEqual({
      models: [{ image: { thumb: served, page: "p" } }],
      n: 1,
    });
  });
});
