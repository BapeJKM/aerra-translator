import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module served to the browser
import { elementSelection, textareaSelection } from "../public/selection.js";

describe("textareaSelection", () => {
  it("returns the selected part", () => {
    expect(textareaSelection({ value: "hello world", selectionStart: 6, selectionEnd: 11 })).toBe("world");
  });
  it("is empty for a collapsed cursor", () => {
    expect(textareaSelection({ value: "hello world", selectionStart: 3, selectionEnd: 3 })).toBe("");
  });
  it("trims spaces around the selection", () => {
    expect(textareaSelection({ value: "hello world", selectionStart: 5, selectionEnd: 11 })).toBe("world");
  });
});

describe("elementSelection", () => {
  const inside = { id: "in" };
  const outside = { id: "out" };
  const root = { contains: (n: unknown) => n === inside || n === root };
  const sel = (anchorNode: unknown, focusNode: unknown, text: string, isCollapsed = false) => ({ anchorNode, focusNode, isCollapsed, toString: () => text });

  it("returns the selected text inside the root", () => {
    expect(elementSelection(root, sel(inside, inside, " Привет "))).toBe("Привет");
  });
  it("is empty when the selection leaves the root", () => {
    expect(elementSelection(root, sel(inside, outside, "Привет мир"))).toBe("");
  });
  it("is empty when collapsed or missing", () => {
    expect(elementSelection(root, sel(inside, inside, "", true))).toBe("");
    expect(elementSelection(root, null)).toBe("");
  });
});
