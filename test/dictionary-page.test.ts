import { describe, expect, it, vi } from "vitest";
// @ts-ignore plain JS module served to the browser
import { createLookup, ipaLabel, isSingleWord, isTerm, wordRangeAt } from "../public/dictionary.js";

const limits = { maxChars: 60, maxWords: 4 };
const req = { term: "bank", source: "auto", target: "Russian" };
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

describe("isTerm", () => {
  it("matches the server rule", () => {
    expect(isTerm("break a leg", limits)).toBe(true);
    expect(isTerm("a b c d e", limits)).toBe(false);
    expect(isTerm("a\nb", limits)).toBe(false);
    expect(isTerm("", limits)).toBe(false);
  });
});

describe("isSingleWord", () => {
  it("takes one word only, so a sentence waits for a click", () => {
    expect(isSingleWord(" hello ", limits)).toBe(true);
    expect(isSingleWord("well-known", limits)).toBe(true);
    expect(isSingleWord("Hey how are you?", limits)).toBe(false);
    expect(isSingleWord("fair enough", limits)).toBe(false);
    expect(isSingleWord("2026", limits)).toBe(false);
  });
});

describe("wordRangeAt", () => {
  it("finds candidate word bounds around a caret, including at the end of a word", () => {
    const t = "Hello, мир! It's well-known.";
    expect(wordRangeAt(t, 2)).toEqual({ word: "Hello", start: 0, end: 5 });
    expect(wordRangeAt(t, 8)?.word).toBe("мир");
    expect(wordRangeAt(t, 13)?.word).toBe("It's");
    expect(wordRangeAt(t, 20)?.word).toBe("well-known");
    expect(wordRangeAt("«-hello-»", 7)).toEqual({ word: "hello", start: 2, end: 7 });
  });

  it("returns null between words or on digits only", () => {
    expect(wordRangeAt("a , b", 2)).toBeNull();
    expect(wordRangeAt("call 911 now", 6)).toBeNull();
  });
});

describe("createLookup", () => {
  it("shows loading, then the answer, and serves a repeat from memory", async () => {
    const states: any[] = [];
    const f = vi.fn(async () => ok({ lang: "English", entries: [] }));
    const d = createLookup(f, (s: any) => states.push(s));
    await d.lookup(req);
    expect(states.map((s) => s.status)).toEqual(["loading", "done"]);
    d.clear();
    await d.lookup(req);
    expect(f).toHaveBeenCalledTimes(1);
    expect(states.at(-1)).toMatchObject({ status: "done", lang: "English" });
  });

  it("drops an answer that arrives after a newer lookup started", async () => {
    const states: any[] = [];
    let release: (r: Response) => void = () => {};
    const f = vi
      .fn()
      .mockImplementationOnce((_u: string, init: any) => new Promise<Response>((r, rej) => {
        release = r;
        init.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
      }))
      .mockImplementationOnce(async () => ok({ entries: [{ pos: "noun", senses: [] }] }));
    const d = createLookup(f, (s: any) => states.push(s));
    const first = d.lookup(req);
    await d.lookup({ ...req, term: "run" });
    release(ok({ entries: [] }));
    await first;
    expect(states.filter((s) => s.status === "done").map((s) => s.req.term)).toEqual(["run"]);
  });

  it("renders streamed partial entries, then caches the finished one", async () => {
    const states: any[] = [];
    const lines = [{ partial: { entries: [{ pos: "noun", senses: [{ translations: ["банк"] }] }] } }, { done: { lang: "English", entries: [] } }];
    const stream = () => new Response(lines.map((l) => JSON.stringify(l) + "\n").join(""), { headers: { "Content-Type": "application/x-ndjson" } });
    const f = vi.fn(async () => stream());
    const d = createLookup(f, (s: any) => states.push(s));
    await d.lookup(req);
    expect(states.map((s) => s.status)).toEqual(["loading", "partial", "done"]);
    expect(states[1].entries[0].senses[0].translations).toEqual(["банк"]);
    d.clear();
    await d.lookup(req);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("reports a streamed error and a stream that ends without an answer", async () => {
    for (const body of [JSON.stringify({ error: "Dictionary is unavailable right now" }) + "\n", ""]) {
      const states: any[] = [];
      const f = vi.fn(async () => new Response(body, { headers: { "Content-Type": "application/x-ndjson" } }));
      await createLookup(f, (s: any) => states.push(s)).lookup(req);
      expect(states.at(-1).status).toBe("error");
    }
  });

  it("reports errors and lets the same lookup be retried", async () => {
    const states: any[] = [];
    const f = vi.fn(async () => new Response(JSON.stringify({ error: "Dictionary is unavailable right now" }), { status: 502 }));
    const d = createLookup(f, (s: any) => states.push(s));
    await d.lookup(req);
    await d.lookup(req);
    expect(f).toHaveBeenCalledTimes(2);
    expect(states.at(-1)).toMatchObject({ status: "error", error: "Dictionary is unavailable right now" });
  });

  it("idle shows the click hint and lets the last word be looked up again", async () => {
    const states: any[] = [];
    const f = vi.fn(async () => ok({ entries: [] }));
    const d = createLookup(f, (s: any) => states.push(s));
    await d.lookup(req);
    d.idle();
    expect(states.at(-1)).toEqual({ status: "idle" });
    await d.lookup(req);
    expect(states.at(-1)).toMatchObject({ status: "done" });
  });

  it("does not repeat the lookup already on screen", async () => {
    const f = vi.fn(async () => ok({ entries: [] }));
    const d = createLookup(f, () => {});
    await d.lookup(req);
    await d.lookup(req);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("dictionary IPA", () => {
  it("wraps IPA in square brackets and shows nothing without it", () => {
    expect(ipaLabel("ˈθʌrəli")).toBe("[ˈθʌrəli]");
    expect(ipaLabel(undefined)).toBeNull();
    expect(ipaLabel("  ")).toBeNull();
  });

  it("passes the headword and sense IPA through to the panel state", async () => {
    const states: any[] = [];
    const body = { lang: "English", ipa: "ˈθʌrəli", entries: [{ pos: "adv", senses: [{ translations: ["тщательно"], ipa: ["x"] }] }] };
    const d = createLookup(vi.fn(async () => ok(body)), (s: any) => states.push(s));
    await d.lookup({ term: "thoroughly", source: "auto", target: "Russian" });
    expect(states.at(-1)).toMatchObject({ status: "done", ipa: "ˈθʌrəli", entries: body.entries });
  });
});
