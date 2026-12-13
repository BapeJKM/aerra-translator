import { describe, expect, it, vi } from "vitest";
// @ts-ignore plain JS module served to the browser
import { createChunkTranslator } from "../public/chunked.js";

type Call = { body: any; signal: AbortSignal; finish: (lines: object[]) => void };

/** A fetch whose answers are released one by one with `finish(lines)`. */
function controllableFetch() {
  const calls: Call[] = [];
  const fetchFn = vi.fn((_url: string, init: RequestInit) => {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
    const finish = (lines: object[]) => {
      controller.enqueue(new TextEncoder().encode(lines.map((l) => JSON.stringify(l)).join("\n") + "\n"));
      controller.close();
    };
    calls.push({ body: JSON.parse(init.body as string), signal: init.signal!, finish });
    return Promise.resolve(new Response(body, { status: 200 }));
  });
  return { fetchFn, calls };
}

const base = { source: "auto", target: "Russian", model: "m", effort: "none" };
const parts = (...texts: string[]) => texts.map((text) => ({ text, sep: "\n\n" }));
const answer = (t: string) => [{ model: "Sol" }, { detected: "English" }, { t: ` ${t} ` }, { done: true }];
const call = (calls: Call[], text: string) => calls.find((c) => c.body.text === text && !c.signal.aborted)!;
type Snap = { results: ({ text: string } | null)[]; error: string | null };

describe("createChunkTranslator", () => {
  it("translates every part, a few at a time in text order, with neighbours as context", async () => {
    const { fetchFn, calls } = controllableFetch();
    const snaps: Snap[] = [];
    const t = createChunkTranslator(fetchFn, (s: Snap) => snaps.push(s), { concurrency: 2 });
    t.start(base, parts("A", "B", "C"));
    expect(calls.map((c) => c.body.text)).toEqual(["A", "B"]);
    expect(calls[0].body.context).toEqual({ after: "B" });
    expect(calls[1].body.context).toEqual({ before: { source: "A" }, after: "C" });
    calls[0].finish(answer("a"));
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    // The part before is translated by now: its translation goes along for terms and style.
    expect(calls[2].body.context).toEqual({ before: { source: "B" } });
    calls[1].finish(answer("b"));
    calls[2].finish(answer("c"));
    await vi.waitFor(() => expect(snaps.at(-1)!.results.map((r) => r?.text)).toEqual(["a", "b", "c"]));
  });

  it("after an edit sends only the changed part, with the translation of the part before", async () => {
    const { fetchFn, calls } = controllableFetch();
    const snaps: Snap[] = [];
    const t = createChunkTranslator(fetchFn, (s: Snap) => snaps.push(s));
    t.start(base, parts("A", "B", "C"));
    for (const [src, tr] of [["A", "a"], ["B", "b"], ["C", "c"]]) call(calls, src).finish(answer(tr));
    await vi.waitFor(() => expect(snaps.at(-1)!.results.every(Boolean)).toBe(true));

    t.start(base, parts("A", "B2", "C"));
    expect(calls).toHaveLength(4);
    expect(calls[3].body).toMatchObject({ text: "B2", context: { before: { source: "A", translation: "a" }, after: "C" } });
    expect(snaps.at(-1)!.results.map((r) => r?.text ?? null)).toEqual(["a", null, "c"]);
  });

  it("other settings are other cache entries", async () => {
    const { fetchFn, calls } = controllableFetch();
    const t = createChunkTranslator(fetchFn, () => {});
    t.start(base, parts("A"));
    calls[0].finish(answer("a"));
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    t.start({ ...base, target: "German" }, parts("A"));
    expect(calls).toHaveLength(2);
  });

  it("keeps a part on its way that the new text still has and aborts one it dropped", () => {
    const { fetchFn, calls } = controllableFetch();
    const t = createChunkTranslator(fetchFn, () => {});
    t.start(base, parts("A", "B"));
    t.start(base, parts("A", "B2"));
    expect(calls[0].signal.aborted).toBe(false);
    expect(calls[1].signal.aborted).toBe(true);
    expect(calls.filter((c) => c.body.text === "A")).toHaveLength(1);
  });

  it("reports an error, starts no new parts after it, and a restart asks again only for the missing ones", async () => {
    const { fetchFn, calls } = controllableFetch();
    const snaps: Snap[] = [];
    const t = createChunkTranslator(fetchFn, (s: Snap) => snaps.push(s), { concurrency: 1 });
    t.start(base, parts("A", "B"));
    calls[0].finish([{ model: "Sol" }, { error: "The model is busy." }]);
    await vi.waitFor(() => expect(snaps.at(-1)!.error).toBe("The model is busy."));
    expect(calls).toHaveLength(1);
    t.start(base, parts("A", "B"));
    expect(calls.map((c) => c.body.text)).toEqual(["A", "A"]);
  });

  it("an answer cut off before its end is an error, not a cached translation", async () => {
    const { fetchFn, calls } = controllableFetch();
    const snaps: Snap[] = [];
    const t = createChunkTranslator(fetchFn, (s: Snap) => snaps.push(s));
    t.start(base, parts("A"));
    calls[0].finish([{ t: "half" }]);
    await vi.waitFor(() => expect(snaps.at(-1)!.error).toMatch(/stopped halfway/));
    expect(snaps.at(-1)!.results).toEqual([null]);
  });

  it("cancel aborts everything and reports nothing more", async () => {
    const { fetchFn, calls } = controllableFetch();
    const onChange = vi.fn();
    const t = createChunkTranslator(fetchFn, onChange);
    t.start(base, parts("A"));
    onChange.mockClear();
    t.cancel();
    expect(calls[0].signal.aborted).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(onChange).not.toHaveBeenCalled();
  });
});
