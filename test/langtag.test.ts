import { describe, expect, it } from "vitest";
import { LangTagParser } from "../src/langtag";

function run(chunks: string[]) {
  const p = new LangTagParser();
  let text = "";
  for (const c of chunks) text += p.push(c);
  text += p.end();
  return { text, detected: p.detected };
}

describe("LangTagParser", () => {
  it("strips the tag line and reports the language", () => {
    expect(run(["@@lang: English@@\nПривет"])).toEqual({ text: "Привет", detected: "English" });
  });

  it("handles a tag split across chunks", () => {
    expect(run(["@@la", "ng: Bulga", "rian@@", "\n", "Здравей"])).toEqual({ text: "Здравей", detected: "Bulgarian" });
  });

  it("drops blank lines between the tag and the translation", () => {
    expect(run(["@@lang: English@@", "\n", "\n", "Good night"]).text).toBe("Good night");
    expect(run(["@@lang: English@@\n\n  \nGood night"]).text).toBe("Good night");
  });

  it("maps names case-insensitively onto the language list", () => {
    expect(run(["@@lang: russian@@\nHi"]).detected).toBe("Russian");
    expect(run(["@@lang: Chinese@@\n你好"]).detected).toBe("Chinese (Simplified)");
  });

  it("strips an unknown language without reporting it", () => {
    expect(run(["@@lang: Klingon@@\nQapla'"])).toEqual({ text: "Qapla'", detected: undefined });
  });

  it("passes text without a tag straight through", () => {
    const p = new LangTagParser();
    expect(p.push("Hello")).toBe("Hello");
    expect(p.end()).toBe("");
    expect(p.detected).toBeUndefined();
  });

  it("gives up on an unclosed tag and returns the text as is", () => {
    const long = "@@lang: " + "x".repeat(80);
    expect(run([long, " rest"]).text).toBe(long + " rest");
  });

  it("returns a lone '@' answer unchanged", () => {
    expect(run(["@"]).text).toBe("@");
  });
});

describe("English variants in the tag", () => {
  it("keeps plain English variant-free and passes a named variant through", async () => {
    const { normalizeLanguage } = await import("../src/langtag");
    expect(normalizeLanguage("English")).toBe("English");
    expect(normalizeLanguage("english (uk)")).toBe("English (UK)");
  });
});
