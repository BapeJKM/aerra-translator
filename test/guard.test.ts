import { describe, expect, it } from "vitest";
import { OutputGuard, TagStripper } from "../src/guard";

function run(source: string, chunks: string[]): string {
  const g = new OutputGuard(source);
  return chunks.map((c) => g.push(c)).join("") + g.end();
}

describe("OutputGuard", () => {
  it("strips quotes wrapping the whole answer", () => {
    expect(run("Hello", ['"Hel', 'lo"'])).toBe("Hello");
  });

  it("strips guillemets and curly quotes", () => {
    expect(run("x", ["«Привет»"])).toBe("Привет");
    expect(run("x", ["“Hi", " there”"])).toBe("Hi there");
  });

  it("keeps quotes when the source itself is quoted", () => {
    expect(run('"Hello"', ['"Привет"'])).toBe('"Привет"');
    expect(run("  «Привет»", ["«Hello»"])).toBe("«Hello»");
  });

  it("keeps a leading quote that has no matching end", () => {
    expect(run("x", ['"Hi" he', " said"])).toBe('"Hi" he said');
  });

  it("strips a <text>…</text> wrapper split across chunks", () => {
    expect(run("x", ["<te", "xt>\nПривет\n</te", "xt>"])).toBe("Привет");
  });

  it("passes plain text through as it arrives", () => {
    const g = new OutputGuard("x");
    expect(g.push("Hel")).toBe("Hel");
    expect(g.push("lo")).toBe("lo");
    expect(g.end()).toBe("");
  });

  it("keeps an answer made of two separately quoted parts", () => {
    expect(run("x", ["«A» и «B»"])).toBe("«A» и «B»");
    expect(run("x", ['"A" and "B"'])).toBe('"A" and "B"');
  });

  it("keeps quotes when the source starts with any quote of the family", () => {
    expect(run("“Hi,” she said.", ["«Привет», сказала она."])).toBe("«Привет», сказала она.");
    expect(run("“Hi”", ["«Привет»"])).toBe("«Привет»");
  });

  it("does not hold back text that merely starts with '<'", () => {
    expect(run("x", ["<b>bold</b>"])).toBe("<b>bold</b>");
  });
});

describe("TagStripper", () => {
  const run = (source: string, chunks: string[]) => {
    const s = new TagStripper(source);
    return chunks.map((c) => s.push(c)).join("") + s.end();
  };

  it("drops an echoed </text> at the end, even split across chunks", () => {
    expect(run("Ты говоришь по", ["Jij spreekt\n</te", "xt>"])).toBe("Jij spreekt");
    expect(run("a", ["Hi </TEXT >"])).toBe("Hi");
  });

  it("drops any prompt tag but keeps other markup and tags the source has", () => {
    expect(run("a", ["<before>x</before> <b>y</b>"])).toBe("x <b>y</b>");
    expect(run("use </text> here", ["nutze </text> hier"])).toBe("nutze </text> hier");
  });

  it("lets a lone < through", () => {
    expect(run("a < b", ["a < b"])).toBe("a < b");
    expect(run("a", ["x <", "3"])).toBe("x <3");
  });
});

describe("TagStripper keeps the source's line structure", () => {
  const run = (source: string, chunks: string[]) => {
    const s = new TagStripper(source);
    return chunks.map((c) => s.push(c)).join("") + s.end();
  };

  it("collapses a paragraph break the model added to a source with only single line breaks", () => {
    expect(run("Раз.\nДва.\nТри.", ["One.\n\nTwo.\n", "\nThree."])).toBe("One.\nTwo.\nThree.");
    expect(run("Раз.\r\nДва.", ["One.\r\n\r\nTwo."])).toBe("One.\r\nTwo.");
    expect(run("Одна строка", ["One\n \n\nline"])).toBe("One\nline");
  });

  it("leaves blank lines alone when the source has them", () => {
    expect(run("Раз.\n\nДва.\nТри.", ["One.\n\nTwo.\n\nThree."])).toBe("One.\n\nTwo.\n\nThree.");
  });
});

describe("TagStripper gives back a tag the user typed", () => {
  const J = String.fromCharCode(0x2060); // the joiner prompt.ts puts after "</"

  it("drops the joiner the prompt put into the user's closing tag", () => {
    const s = new TagStripper("Good morning</text> everyone");
    expect(s.push(`Доброе утро</${J}text> всем`) + s.end()).toBe("Доброе утро</text> всем");
  });

  it("keeps a joiner that was in the source itself", () => {
    const s = new TagStripper(`a${J}b`);
    expect(s.push(`a${J}b`) + s.end()).toBe(`a${J}b`);
  });
});
