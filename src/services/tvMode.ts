// TV mode: a smart TV's browser is driven by a remote (arrows, OK, Back), not
// a mouse. Detected from the user agent, or forced with ?tv=1 / ?tv=0 (kept
// for the next visits, for TVs whose browser passes for a desktop one).

const tvAgents =
  /SMART-?TV|SmartTV|Tizen|Web0S|webOS|NetCast|HbbTV|BRAVIA|VIDAA|Hisense|Philips|Saphi|Titan ?OS|Roku|CrKey|GoogleTV|Google TV|Android TV|AFT[A-Z]|AppleTV|Opera TV|NETTV|Viera|AQUOS|CarroNaTelaTV/i;

/** Whether the user agent is a smart TV's (Samsung Tizen, LG webOS, Android/Google/Fire TV…). */
export function isSmartTvAgent(userAgent: string): boolean {
  return tvAgents.test(userAgent);
}

const storageKey = "carro-na-tela:tv";

/** "1" or "0" from ?tv=, else null. */
function urlChoice(search: string): "1" | "0" | null {
  const value = new URLSearchParams(search).get("tv");
  return value === "1" || value === "0" ? value : null;
}

/**
 * Whether to use TV mode: ?tv=1 / ?tv=0 wins and is remembered, then the
 * remembered choice, then the user agent.
 */
export function wantsTvMode(search: string, userAgent: string, storage: Pick<Storage, "getItem" | "setItem"> | null): boolean {
  const chosen = urlChoice(search);
  try {
    if (chosen) storage?.setItem(storageKey, chosen);
    const remembered = chosen ?? storage?.getItem(storageKey);
    if (remembered === "1" || remembered === "0") return remembered === "1";
  } catch {
    // Storage blocked: the URL and the user agent still decide.
    if (chosen) return chosen === "1";
  }
  return isSmartTvAgent(userAgent);
}

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// Width the page is laid out at, at least. A TV's WebView reports its 1920
// pixels at double density (960 CSS px), and the site came out twice as big
// as in the TV's browser (1280).
const tvLayoutWidth = 1280;

/** The CSS zoom that lays a `viewportWidth` screen out at least `tvLayoutWidth` wide. */
export function tvZoom(viewportWidth: number): number {
  if (viewportWidth <= 0 || viewportWidth >= tvLayoutWidth) return 1;
  return Math.round((viewportWidth / tvLayoutWidth) * 1000) / 1000;
}

function fitToScreen() {
  const zoom = tvZoom(window.innerWidth);
  document.documentElement.style.setProperty("zoom", zoom === 1 ? "" : String(zoom));
}

/** Whether the page runs in the Android TV app (set by startTvMode, before the first render). */
export function isTvApp(): boolean {
  return "tvApp" in document.documentElement.dataset;
}

/** Marks <html data-tv>, fits the page to the screen and turns on the remote's navigation. */
export async function startTvMode(): Promise<void> {
  if (!wantsTvMode(window.location.search, navigator.userAgent, safeStorage())) return;
  document.documentElement.dataset.tv = "";
  // The Android TV app (android-tv/) says so in its user agent.
  if (/CarroNaTelaTV/.test(navigator.userAgent)) document.documentElement.dataset.tvApp = "";
  fitToScreen();
  window.addEventListener("resize", fitToScreen);
  const { installRemoteNavigation } = await import("./remoteNavigation.ts");
  installRemoteNavigation();
}
