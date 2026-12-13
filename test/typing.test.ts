import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module served to the browser
import { endsSentence, translateDelay, TYPING_PAUSE_MS, SETTLE_PAUSE_MS } from "../public/typing.js";

describe("endsSentence", () => {
  it("is true for sentence punctuation and a line break", () => {
    for (const ch of [".", "!", "?", "…", "。", "?»", ".”"]) expect(endsSentence("insertText", ch)).toBe(true);
    expect(endsSentence("insertLineBreak", null)).toBe(true);
    expect(endsSentence("insertParagraph", null)).toBe(true);
  });

  it("is false for a space, a comma, a letter and deletions", () => {
    for (const ch of [" ", ",", ";", "a", "я", "'"]) expect(endsSentence("insertText", ch)).toBe(false);
    expect(endsSentence("deleteContentBackward", null)).toBe(false);
    expect(endsSentence("insertText", null)).toBe(false);
  });
});

describe("translateDelay", () => {
  it("translates a finished sentence at once", () => {
    expect(translateDelay("insertText", ".")).toBe(0);
    expect(translateDelay("insertLineBreak", null)).toBe(0);
  });

  it("waits a short pause for anything else, spaces included", () => {
    expect(translateDelay("insertText", " ")).toBe(TYPING_PAUSE_MS);
    expect(translateDelay("insertText", "w")).toBe(TYPING_PAUSE_MS);
    expect(translateDelay("deleteContentBackward", null)).toBe(TYPING_PAUSE_MS);
    expect(TYPING_PAUSE_MS).toBe(600);
  });

  it("uses the model's own pause mid-sentence, and still none at a sentence end", () => {
    expect(translateDelay("insertText", "w", 1200)).toBe(1200);
    expect(translateDelay("insertText", ".", 1200)).toBe(0);
    expect(SETTLE_PAUSE_MS).toBe(1000);
  });
});
