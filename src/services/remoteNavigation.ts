// A TV remote's arrows move the focus to the nearest control in that
// direction (spatial navigation); OK (Enter) activates it, Back closes the
// open dialog or goes back. Only loaded in TV mode (services/tvMode.ts).

export type Direction = "up" | "down" | "left" | "right";

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const arrows: Record<string, Direction> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

/** Distance between two intervals, 0 when they overlap. */
function gap(startA: number, endA: number, startB: number, endB: number): number {
  return Math.max(0, startB - endA, startA - endB);
}

/**
 * Index of the box to move to from `from`, or -1. A candidate must start past
 * `from` in that direction (a little overlap allowed); the nearest along it
 * wins, and one in line (overlapping across) beats one off to the side, so
 * "down" from a card goes to the card below, not to the next column's.
 */
export function pickNext(from: Box, candidates: Box[], direction: Direction): number {
  const vertical = direction === "up" || direction === "down";
  let best = -1;
  let bestScore = Infinity;
  for (const [index, box] of candidates.entries()) {
    const along =
      direction === "down"
        ? box.top - from.bottom
        : direction === "up"
          ? from.top - box.bottom
          : direction === "right"
            ? box.left - from.right
            : from.left - box.right;
    // Its near edge must be past ours: 4 px of overlap is borders touching.
    const startsPast =
      direction === "down"
        ? box.top >= from.top + 4
        : direction === "up"
          ? box.bottom <= from.bottom - 4
          : direction === "right"
            ? box.left >= from.left + 4
            : box.right <= from.right - 4;
    if (!startsPast || along < -4) continue;
    const across = vertical
      ? gap(from.left, from.right, box.left, box.right)
      : gap(from.top, from.bottom, box.top, box.bottom);
    const centerOffset = vertical
      ? Math.abs((box.left + box.right) / 2 - (from.left + from.right) / 2)
      : Math.abs((box.top + box.bottom) / 2 - (from.top + from.bottom) / 2);
    const score = Math.max(0, along) + across * 4 + centerOffset * 0.05;
    if (score < bestScore) {
      bestScore = score;
      best = index;
    }
  }
  return best;
}

const focusable = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type=hidden])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

type Focusable = HTMLElement | SVGElement;

function visible(element: Focusable): boolean {
  if (element.closest("[inert],[hidden],[aria-hidden='true']")) return false;
  const box = element.getBoundingClientRect();
  if (box.width === 0 && box.height === 0) return false;
  return element.checkVisibility?.({ visibilityProperty: true } as CheckVisibilityOptions) ?? true;
}

/** The open modal (native dialog or aria-modal), whose controls are the only ones reachable. */
function openModal(): HTMLElement | null {
  const modals = [...document.querySelectorAll<HTMLElement>("dialog[open], [aria-modal='true']")];
  return modals[modals.length - 1] ?? null;
}

function candidates(): Focusable[] {
  const scope = openModal() ?? document;
  return [...scope.querySelectorAll<Focusable>(focusable)].filter(visible);
}

const textTypes = ["text", "search", "email", "url", "tel", "password", "number"];

/** A field the TV keyboard opens for. */
function isTextField(element: Element | null): element is HTMLInputElement | HTMLTextAreaElement {
  return element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && textTypes.includes(element.type));
}

/**
 * Passing over a text field must not pop up the TV keyboard: the arrows land
 * on it read-only (no keyboard for those), and OK unlocks it to type.
 */
function lock(field: HTMLInputElement | HTMLTextAreaElement) {
  if (field.readOnly) return;
  field.readOnly = true;
  field.dataset.tvLocked = "";
  field.addEventListener("blur", () => unlock(field), { once: true });
}

function unlock(field: HTMLInputElement | HTMLTextAreaElement) {
  if (!("tvLocked" in field.dataset)) return;
  delete field.dataset.tvLocked;
  field.readOnly = false;
}

function locked(element: Element | null): element is HTMLInputElement | HTMLTextAreaElement {
  return isTextField(element) && "tvLocked" in element.dataset;
}

/** Text fields being typed in keep left/right for the cursor; up/down leave them. */
function keepsArrow(element: Element | null, direction: Direction): boolean {
  if (locked(element)) return false;
  if (element instanceof HTMLTextAreaElement) return true;
  if (element instanceof HTMLSelectElement) return false;
  if (!(element instanceof HTMLInputElement)) return false;
  if (element.type === "range") return direction === "left" || direction === "right";
  if (!textTypes.includes(element.type) || direction === "up" || direction === "down") return false;
  // At the start (left) or end (right) of the text, the arrow moves on.
  const at = element.selectionStart ?? 0;
  return direction === "left" ? at > 0 : at < element.value.length;
}

/** Index of the box whose center is nearest `from`'s, or -1. */
export function pickNearest(from: Box, boxes: Box[]): number {
  const center = (box: Box) => [(box.left + box.right) / 2, (box.top + box.bottom) / 2] as const;
  const [x, y] = center(from);
  let best = -1;
  let bestDistance = Infinity;
  for (const [index, box] of boxes.entries()) {
    const [bx, by] = center(box);
    const distance = Math.hypot(bx - x, by - y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  return best;
}

// Where the focus was: when its control goes away (a cleared filter, the
// "Limpar" button), the focus moves to the nearest one, not to the top.
let lastFocused: Element | null = null;
let lastBox: Box | null = null;
// Its region (the filter panel): the nearest control there comes first.
let lastRegion: Element | null = null;

function remember(element: Element | null) {
  if (!element || element === document.body) return;
  lastFocused = element;
  lastBox = element.getBoundingClientRect();
  lastRegion = element.closest("[data-remote-home]");
}

/** Focuses the control nearest where the lost focus was. */
function recover(): boolean {
  if (!lastBox) return false;
  const shown = candidates().filter((element) => !hiddenIn(element));
  const region = lastRegion?.isConnected ? lastRegion : null;
  const inRegion = region ? shown.filter((element) => region.contains(element)) : [];
  const all = inRegion.length ? inRegion : shown;
  const next = all[pickNearest(lastBox, all.map((element) => element.getBoundingClientRect()))];
  if (!next) return false;
  focus(next);
  return true;
}

function focusLost(): boolean {
  const active = document.activeElement;
  return (!active || active === document.body) && lastFocused !== null && !lastFocused.isConnected;
}

function move(direction: Direction): boolean {
  const active = document.activeElement;
  const current =
    (active instanceof HTMLElement || active instanceof SVGElement) && active !== document.body
      ? active
      : null;
  const all = candidates();
  if (!current || !all.includes(current)) {
    if (focusLost() && recover()) return true;
    // Nothing focused yet: the first control on screen.
    const first = all.find((element) => {
      const box = element.getBoundingClientRect();
      return box.bottom > 0 && box.top < window.innerHeight;
    });
    if (!first) return false;
    focus(first);
    return true;
  }
  const others = all.filter((element) => element !== current && reachable(element, current));
  const index = pickNext(current.getBoundingClientRect(), others.map((element) => element.getBoundingClientRect()), direction);
  const next = others[index];
  if (!next) return false;
  focus(next);
  return true;
}

// The clipping box of each ancestor (null: it does not clip), measured once
// per key press: hundreds of candidates share the same few ancestors, and
// getComputedStyle on each of them for every candidate weighed on a slow TV.
let clipBoxes = new Map<Element, DOMRect | null>();

function clipBox(element: Element): DOMRect | null {
  let box = clipBoxes.get(element);
  if (box === undefined) {
    const { overflowX, overflowY } = getComputedStyle(element);
    box = /(auto|scroll|hidden)/.test(overflowX + overflowY) ? element.getBoundingClientRect() : null;
    clipBoxes.set(element, box);
  }
  return box;
}

/** The scrolling box (a filter list) that hides `element`, or null when it shows. */
function hiddenIn(element: Element): Element | null {
  const box = element.getBoundingClientRect();
  for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const area = clipBox(parent);
    if (!area) continue;
    const outside = box.bottom <= area.top || box.top >= area.bottom || box.right <= area.left || box.left >= area.right;
    if (outside) return parent;
  }
  return null;
}

/**
 * Whether the focus may go from `current` to `element`. A list that scrolls
 * keeps its hidden items just past its edge, on top of whatever is there:
 * "down" from the line list found a brand hidden under it. Hidden items are
 * reached only from inside their own list, which then scrolls to them.
 */
function reachable(element: Focusable, current: Focusable): boolean {
  const scroller = hiddenIn(element);
  return !scroller || scroller.contains(current);
}

function focus(element: Focusable) {
  if (isTextField(element)) lock(element);
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: "nearest", inline: "nearest" });
}

// Back on Samsung (Tizen), LG (webOS) and others.
const backKeys = new Set(["GoBack", "BrowserBack", "Back"]);
const backKeyCodes = new Set([10009, 461]);

/** Closes the open gallery or comparison; false when none is open. */
function closeModal(): boolean {
  const modal = openModal();
  if (modal instanceof HTMLDialogElement) {
    modal.close();
    return true;
  }
  if (modal) {
    // The comparison dialog closes on Escape.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return true;
  }
  return false;
}

function goBack() {
  if (!closeModal()) window.history.back();
}

function typing(element: Element | null): boolean {
  return (
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement && !["checkbox", "radio", "range", "button", "submit"].includes(element.type))
  );
}

/**
 * Left with nothing to the left, inside a region marked data-remote-home (the
 * filter panel): back to its top, instead of going up item by item.
 */
function goHome(from: Element | null): boolean {
  const region = from?.closest("[data-remote-home]");
  if (!region) return false;
  for (const element of region.querySelectorAll("*")) if (element.scrollTop > 0) element.scrollTop = 0;
  // Scrolled: the boxes measured for this key press moved.
  clipBoxes = new Map();
  const first = candidates().find((element) => region.contains(element) && !hiddenIn(element));
  if (!first || first === from) return false;
  focus(first);
  return true;
}

export function handleRemoteKey(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const active = document.activeElement;
  remember(active);
  clipBoxes = new Map();
  const direction = arrows[event.key];
  if (direction) {
    if (keepsArrow(active, direction)) return;
    if (move(direction) || (direction === "left" && goHome(active))) event.preventDefault();
    return;
  }
  if (event.key === "Enter" && locked(active)) {
    // OK on a field: type in it. Focusing it again brings up the keyboard.
    event.preventDefault();
    unlock(active);
    active.blur();
    active.focus({ preventScroll: true });
    return;
  }
  if (event.key === "Enter" && active instanceof HTMLInputElement && (active.type === "checkbox" || active.type === "radio")) {
    // OK toggles a checkbox, as the space bar does.
    event.preventDefault();
    active.click();
    return;
  }
  if (backKeys.has(event.key) || backKeyCodes.has(event.keyCode) || (event.key === "Backspace" && !typing(active))) {
    event.preventDefault();
    goBack();
  }
}

let installed = false;

export function installRemoteNavigation(): void {
  if (installed) return;
  installed = true;
  window.addEventListener("keydown", handleRemoteKey);
  window.addEventListener("focusin", (event) => remember(event.target instanceof Element ? event.target : null));
  // A focused control that goes away leaves the focus on the page: move it
  // to the nearest control right away, so the cursor stays in sight.
  let pending = false;
  new MutationObserver(() => {
    if (pending || !focusLost()) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      clipBoxes = new Map();
      if (focusLost()) recover();
    });
  }).observe(document.body, { childList: true, subtree: true });
  // The Android TV app (android-tv/) keeps the Back key and asks the page
  // first: true when a dialog closed, else the app goes back in history.
  (window as Window & { carroNaTelaBack?: () => boolean }).carroNaTelaBack = closeModal;
}
