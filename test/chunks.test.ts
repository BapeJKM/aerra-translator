import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module served to the browser
import { chunkContext, planDisplay, splitChunks, SINGLE_MAX, MAX, SMALL_CHANGE } from "../public/chunks.js";

type Chunk = { text: string; sep: string };
const join = (chunks: Chunk[]) => chunks.map((c) => c.text + c.sep).join("");
const sentence = (i: number) => `Sentence number ${i} says something long enough to matter here.`; // ~60 chars
const paragraph = (start: number, n: number) => Array.from({ length: n }, (_, k) => sentence(start + k)).join(" ");

describe("splitChunks", () => {
  it("keeps a short text as one part, trailing whitespace as its separator", () => {
    expect(splitChunks("  Hello there.\n")).toEqual([{ text: "Hello there.", sep: "\n" }]);
    expect(splitChunks("a".repeat(SINGLE_MAX))).toHaveLength(1);
    expect(splitChunks(" \n ")).toEqual([]);
  });

  it("splits a long text at paragraph breaks and joins back to the same text", () => {
    const text = Array.from({ length: 12 }, (_, i) => paragraph(i * 10, 4)).join("\n\n");
    const chunks = splitChunks(text);
    expect(chunks.length).toBeGreaterThan(1);
    expect(join(chunks)).toBe(text);
    for (const c of chunks) {
      expect(c.text.length).toBeLessThanOrEqual(MAX);
      expect(c.sep === "" || c.sep.startsWith("\n")).toBe(true); // every cut is a paragraph break
    }
  });

  it("cuts a long single paragraph between sentences, never inside one", () => {
    const text = paragraph(0, 60);
    const chunks = splitChunks(text);
    expect(chunks.length).toBeGreaterThan(2);
    expect(join(chunks)).toBe(text);
    for (const c of chunks.slice(0, -1)) {
      expect(c.text.endsWith(".")).toBe(true);
      expect(c.sep).toBe(" "); // joined back with a space: still one paragraph
    }
  });

  it("an edit inside one part leaves the parts before it as they were and the rest falls back in place", () => {
    const paras = Array.from({ length: 20 }, (_, i) => paragraph(i * 10, 3));
    const before = splitChunks(paras.join("\n\n"));
    const edited = [...paras];
    edited[10] = edited[10].replace("something", "something slightly");
    const after = splitChunks(edited.join("\n\n"));
    const changed = after.filter((c: Chunk) => !before.some((b: Chunk) => b.text === c.text));
    expect(changed.length).toBeLessThanOrEqual(2);
  });

  it("keeps a sentence longer than the part size whole", () => {
    const long = "word ".repeat(400).trim() + ".";
    const chunks = splitChunks(`${paragraph(0, 10)}\n\n${long}`);
    expect(chunks.some((c: Chunk) => c.text === long)).toBe(true);
  });
});

describe("chunkContext", () => {
  const chunks = [
    { text: "One.", sep: "\n\n" },
    { text: "Two.", sep: "\n\n" },
    { text: "Three.", sep: "" },
  ];

  it("sends the part before with its known translation and the part after", () => {
    expect(chunkContext(chunks, 1, (i: number) => (i === 0 ? "Раз." : undefined))).toEqual({
      before: { source: "One.", translation: "Раз." },
      after: "Three.",
    });
    expect(chunkContext(chunks, 0, () => undefined)).toEqual({ after: "Two." });
    expect(chunkContext(chunks, 2, () => undefined)).toEqual({ before: { source: "Two." } });
  });

  it("sends only the end of the part before and the start of the part after", () => {
    const big = [{ text: "x".repeat(2000) + "END", sep: " " }, { text: "mid", sep: " " }, { text: "START" + "y".repeat(2000), sep: "" }];
    const c = chunkContext(big, 1, () => undefined, 100);
    expect(c.before.source).toHaveLength(100);
    expect(c.before.source.endsWith("END")).toBe(true);
    expect(c.after).toHaveLength(100);
    expect(c.after.startsWith("START")).toBe(true);
  });
});

describe("planDisplay", () => {
  const key = "ru";
  const ch = (...texts: string[]) => texts.map((t, i) => ({ text: t, sep: i < texts.length - 1 ? "\n\n" : "" }));
  const r = (t: string) => ({ text: t, model: "Sol", detected: "English" });
  const text = (plan: { segments: { out: string; stale: boolean }[] }) =>
    plan.segments.map((s) => (s.stale ? `[${s.out}]` : s.out)).join("");

  it("a first translation shows parts in order and never one after a gap", () => {
    const chunks = ch("A", "B", "C");
    expect(text(planDisplay(null, key, chunks, [r("a"), null, r("c")]))).toBe("a\n\n");
    const done = planDisplay(null, key, chunks, [r("a"), r("b"), r("c")]);
    expect(text(done)).toBe("a\n\nb\n\nc");
    expect(done.complete).toBe(true);
  });

  it("an edited part keeps its old translation dimmed while the parts around it show at once", () => {
    const prev = planDisplay(null, key, ch("A", "B", "C"), [r("a"), r("b"), r("c")]);
    const plan = planDisplay(prev, key, ch("A", "B2", "C"), [r("a"), null, r("c")]);
    expect(text(plan)).toBe("a\n\n[b\n\n]c");
    expect(plan.complete).toBe(false);
    expect(text(planDisplay(plan, key, ch("A", "B2", "C"), [r("a"), r("b2"), r("c")]))).toBe("a\n\nb2\n\nc");
  });

  it("the dimmed old text carries over a second edit before the first one is in", () => {
    const prev = planDisplay(null, key, ch("A", "B", "C"), [r("a"), r("b"), r("c")]);
    const mid = planDisplay(prev, key, ch("A", "B2", "C"), [r("a"), null, r("c")]);
    expect(text(planDisplay(mid, key, ch("A", "B3", "C"), [r("a"), null, r("c")]))).toBe("a\n\n[b\n\n]c");
  });

  it("new text appended at the end shows nothing new until it is translated", () => {
    const prev = planDisplay(null, key, ch("A", "B"), [r("a"), r("b")]);
    // "B" is no longer last, so its separator changes; its translation is reused.
    expect(text(planDisplay(prev, key, ch("A", "B", "C"), [r("a"), r("b"), null]))).toBe("a\n\nb\n\n");
  });

  it("other languages dim the whole old translation until the first new part, then show parts in order", () => {
    const prev = planDisplay(null, key, ch("A", "B", "C", "D", "E"), [r("a"), r("b"), r("c"), r("d"), r("e")]);
    const chunks = ch("A", "B", "C", "D", "E");
    expect(text(planDisplay(prev, "de", chunks, [null, null, null, null, null]))).toBe("[a\n\nb\n\nc\n\nd\n\ne]");
    expect(text(planDisplay(prev, "de", chunks, [r("á"), null, r("ć"), null, null]))).toBe("á\n\n");
  });

  it(`a change of up to ${SMALL_CHANGE} parts keeps the old text whole until all of them are in`, () => {
    const prev = planDisplay(null, key, ch("A", "B", "C", "D"), [r("a"), r("b"), r("c"), r("d")]);
    const plan = planDisplay(prev, key, ch("A", "B2", "C2", "D"), [r("a"), r("b2"), null, r("d")]);
    expect(text(plan)).toBe("a\n\n[b\n\nc\n\n]d");
  });

  it("text from a one-request translation is the old side when a text grows into parts", () => {
    const prev = { key: null, segments: [{ src: null, out: "ab" }] };
    expect(text(planDisplay(prev, key, ch("A", "B"), [r("a"), null]))).toBe("[ab]");
  });
});
