import { describe, expect, it } from "vitest";
import { isSmartTvAgent, wantsTvMode } from "./tvMode";

const tizen =
  "Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36";
const webos = "Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/87.0.4280.88 Safari/537.36 WebAppManager";
const fireTv = "Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7633) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
const desktop = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const phone = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

function memory(): Pick<Storage, "getItem" | "setItem"> & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) };
}

describe("isSmartTvAgent", () => {
  it("knows Samsung, LG and Fire TV, not desktops or phones", () => {
    expect(isSmartTvAgent(tizen)).toBe(true);
    expect(isSmartTvAgent(webos)).toBe(true);
    expect(isSmartTvAgent(fireTv)).toBe(true);
    expect(isSmartTvAgent("Mozilla/5.0 (Linux; Tizen 2.3; SmartHub; SMART-TV; Philips; Saphi) AppleWebKit/538.1")).toBe(true);
    expect(isSmartTvAgent("Mozilla/5.0 (Linux armv7l) AppleWebKit/537.36 Chrome/94.0 Safari/537.36 TitanOS/2.0")).toBe(true);
    expect(isSmartTvAgent("Mozilla/5.0 (Linux; Android 12; Philips Google TV TA1) AppleWebKit/537.36 Chrome/138.0 Safari/537.36 OMI/4.26.1.97.release")).toBe(true);
    expect(isSmartTvAgent("Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 Chrome/138.0 Mobile Safari/537.36 CarroNaTelaTV/1.0")).toBe(true);
    expect(isSmartTvAgent(desktop)).toBe(false);
    expect(isSmartTvAgent(phone)).toBe(false);
  });
});

describe("wantsTvMode", () => {
  it("follows the user agent by default", () => {
    expect(wantsTvMode("", tizen, memory())).toBe(true);
    expect(wantsTvMode("", desktop, memory())).toBe(false);
  });

  it("lets ?tv= force it and remembers the choice", () => {
    const storage = memory();
    expect(wantsTvMode("?tv=1", desktop, storage)).toBe(true);
    expect(wantsTvMode("", desktop, storage)).toBe(true);
    expect(wantsTvMode("?tv=0", tizen, storage)).toBe(false);
    expect(wantsTvMode("", tizen, storage)).toBe(false);
  });

  it("works without storage", () => {
    expect(wantsTvMode("?tv=1", desktop, null)).toBe(true);
    const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(wantsTvMode("?tv=1", desktop, blocked)).toBe(true);
    expect(wantsTvMode("", tizen, blocked)).toBe(true);
  });
});

describe("tvZoom", () => {
  it("shrinks narrow TV layouts to 1280 CSS px and leaves wide ones", async () => {
    const { tvZoom } = await import("./tvMode");
    expect(tvZoom(960)).toBe(0.75);
    expect(tvZoom(1280)).toBe(1);
    expect(tvZoom(1920)).toBe(1);
    expect(tvZoom(0)).toBe(1);
  });
});
