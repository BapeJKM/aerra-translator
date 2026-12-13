import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module served to the browser
import { altTargetFor, sameLanguage, suggestSource } from "../public/suggest.js";

const US = "English (US)";
const UK = "English (UK)";

describe("suggestSource", () => {
  it("suggests the detected language when the chosen source is wrong", () => {
    expect(suggestSource("German", { source: US, target: "Russian" })).toEqual({ source: "German", target: "Russian" });
  });

  it("swaps languages when the text is in the target language (Google behaviour)", () => {
    expect(suggestSource("Russian", { source: US, target: "Russian" })).toEqual({ source: "Russian", target: US });
  });

  it("on auto-detect, flips the target when the text is already in it", () => {
    expect(suggestSource("Russian", { source: "auto", target: "Russian" })).toEqual({ source: "Russian", target: US });
    expect(suggestSource("English", { source: "auto", target: UK })).toEqual({ source: UK, target: "Russian" });
  });

  it("suggests nothing when the source is already right or auto works", () => {
    expect(suggestSource("English", { source: US, target: "Russian" })).toBeNull();
    expect(suggestSource("German", { source: "auto", target: "Russian" })).toBeNull();
    expect(suggestSource(undefined, { source: US, target: "Russian" })).toBeNull();
  });

  it("treats any detected English as the English variant already on screen", () => {
    expect(suggestSource("English", { source: UK, target: "Russian" })).toBeNull();
    expect(suggestSource("English (US)", { source: UK, target: "Russian" })).toBeNull();
    expect(suggestSource("English", { source: "Russian", target: UK })).toEqual({ source: UK, target: "Russian" });
  });

  it("picks US English when no English variant is on screen", () => {
    expect(suggestSource("English", { source: "Russian", target: "German" })).toEqual({ source: US, target: "German" });
  });
});

const LANGS = ["Russian", US, UK, "Ukrainian", "Bulgarian", "German"];

describe("altTargetFor", () => {
  it("goes back to the target used before", () => {
    expect(altTargetFor("Russian", "German", LANGS)).toBe("German");
    expect(altTargetFor("Russian", UK, LANGS)).toBe(UK);
  });

  it("falls back to English, or to Russian when the target is English", () => {
    expect(altTargetFor("Russian", null, LANGS)).toBe(US);
    expect(altTargetFor("Bulgarian", "Bulgarian", LANGS)).toBe(US);
    expect(altTargetFor(US, null, LANGS)).toBe("Russian");
    expect(altTargetFor(UK, US, LANGS)).toBe("Russian"); // the other English is not another language
    expect(altTargetFor("Russian", "Klingon", LANGS)).toBe(US);
  });
});

describe("sameLanguage", () => {
  it("matches the detected name to a list language, any English to either variant", () => {
    expect(sameLanguage("Russian", "Russian")).toBe(true);
    expect(sameLanguage("English", UK)).toBe(true);
    expect(sameLanguage("Russian", US)).toBe(false);
    expect(sameLanguage(null, "Russian")).toBe(false);
  });
});
