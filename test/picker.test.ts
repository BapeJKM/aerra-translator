import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module served to the browser
import { filterOptions, moveIndex, readOptions } from "../public/picker.js";

const options = [
  { value: "auto", label: "Auto-detect", group: "", alias: "автоопределение" },
  { value: "Russian", label: "Russian", group: "Pinned", alias: "русский" },
  { value: "English (UK)", label: "English (UK)", group: "Pinned", alias: "английский британский" },
  { value: "German", label: "German", group: "All languages", alias: "немецкий" },
];

describe("filterOptions", () => {
  it("keeps everything for an empty query", () => {
    expect(filterOptions(options, "  ")).toHaveLength(4);
  });

  it("matches English names case-insensitively", () => {
    expect(filterOptions(options, "ger").map((o: any) => o.value)).toEqual(["German"]);
    expect(filterOptions(options, "ENGLISH").map((o: any) => o.value)).toEqual(["English (UK)"]);
  });

  it("matches Russian names through the aliases", () => {
    expect(filterOptions(options, "немец").map((o: any) => o.value)).toEqual(["German"]);
    expect(filterOptions(options, "англ").map((o: any) => o.value)).toEqual(["English (UK)"]);
  });

  it("ignores accents", () => {
    expect(filterOptions([{ value: "x", label: "Français", group: "" }], "francais")).toHaveLength(1);
  });
});

describe("moveIndex", () => {
  it("wraps around and starts from the ends", () => {
    expect(moveIndex(-1, 1, 3)).toBe(0);
    expect(moveIndex(-1, -1, 3)).toBe(2);
    expect(moveIndex(2, 1, 3)).toBe(0);
    expect(moveIndex(0, -1, 3)).toBe(2);
    expect(moveIndex(0, 1, 0)).toBe(-1);
  });
});

describe("readOptions", () => {
  it("carries a disabled option and its tooltip", () => {
    const select = { options: [
      { value: "a", textContent: "Luna", disabled: false, title: "", dataset: {} },
      { value: "b", textContent: "Sol", disabled: true, title: "Add your key", dataset: { hint: "Needs your key" } },
    ] };
    const got = readOptions(select);
    expect(got[1]).toMatchObject({ value: "b", disabled: true, title: "Add your key", hint: "Needs your key" });
    expect(got[0].disabled).toBe(false);
  });
});
