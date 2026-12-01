import { describe, expect, it } from "vitest";
import { pickNext } from "./remoteNavigation";
import type { Box } from "./remoteNavigation";

const box = (left: number, top: number, width = 100, height = 50): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

// A 3-column grid of cards, 120 px apart, two rows.
const grid = [box(0, 0), box(120, 0), box(240, 0), box(0, 70), box(120, 70), box(240, 70)];

describe("pickNext", () => {
  it("moves within a grid", () => {
    expect(pickNext(box(120, 0), grid, "down")).toBe(4);
    expect(pickNext(box(120, 0), grid, "right")).toBe(2);
    expect(pickNext(box(120, 0), grid, "left")).toBe(0);
    expect(pickNext(box(120, 70), grid, "up")).toBe(1);
  });

  it("finds nothing past the edge", () => {
    expect(pickNext(box(0, 0), grid, "up")).toBe(-1);
    expect(pickNext(box(240, 0), grid, "right")).toBe(-1);
  });

  it("prefers the control in line over a nearer one off to the side", () => {
    // From the sidebar's filter, "right" goes to the card beside it, not to one just above.
    const sidebar = box(0, 300, 200, 30);
    const above = box(220, 250, 100, 30);
    const beside = box(260, 290, 100, 60);
    expect(pickNext(sidebar, [above, beside], "right")).toBe(1);
  });

  it("goes down a checklist row by row", () => {
    const rows = [box(0, 0, 200, 30), box(0, 30, 200, 30), box(0, 60, 200, 30)];
    expect(pickNext(rows[0]!, rows.slice(1), "down")).toBe(0);
    expect(pickNext(rows[2]!, rows.slice(0, 2), "up")).toBe(1);
  });
});

describe("pickNearest", () => {
  it("finds the control nearest where the focus was", async () => {
    const { pickNearest } = await import("./remoteNavigation");
    const gone = box(0, 100, 100, 30);
    expect(pickNearest(gone, [box(0, 0, 100, 30), box(0, 140, 100, 30), box(400, 100)])).toBe(1);
    expect(pickNearest(gone, [])).toBe(-1);
  });
});
