import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module of the extension
import { dotPosition, panelPosition } from "./place.js";

const viewport = { width: 1000, height: 800 };
const rect = (left: number, top: number, width = 100, height = 20) => ({ left, top, right: left + width, bottom: top + height, width, height });

describe("dot and panel placement", () => {
  it("puts the dot just after the end of the selection", () => {
    expect(dotPosition(rect(100, 100), viewport)).toEqual({ left: 204, top: 124 });
  });
  it("keeps the dot inside the viewport", () => {
    const p = dotPosition(rect(950, 790), viewport);
    expect(p.left).toBeLessThanOrEqual(1000 - 30);
    expect(p.top).toBeLessThanOrEqual(800 - 30);
  });
  it("opens the panel below the selection, inside the right edge", () => {
    const p = panelPosition(rect(900, 100), { width: 360, height: 200 }, viewport);
    expect(p.top).toBe(128);
    expect(p.left + 360).toBeLessThanOrEqual(1000 - 8);
  });
  it("opens the panel above the selection near the bottom", () => {
    const p = panelPosition(rect(100, 700), { width: 360, height: 200 }, viewport);
    expect(p.top).toBe(700 - 8 - 200);
  });
});
