import { describe, expect, it, vi } from "vitest";
// @ts-ignore plain JS module served to the browser
import { createRunner } from "../public/requests.js";

/** A fetch whose response body is released by calling the returned `finish(lines)`. */
function controllableFetch() {
  const calls: { signal: AbortSignal; finish: (lines: object[]) => void }[] = [];
  const fetchFn = vi.fn((_url: string, init: RequestInit) => {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
    const finish = (lines: object[]) => {
      controller.enqueue(new TextEncoder().encode(lines.map((l) => JSON.stringify(l)).join("\n") + "\n"));
      controller.close();
    };
    calls.push({ signal: init.signal!, finish });
    return Promise.resolve(new Response(body, { status: 200 }));
  });
  return { fetchFn, calls };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("createRunner", () => {
  it("delivers NDJSON events of a run in order", async () => {
    const { fetchFn, calls } = controllableFetch();
    const events: object[] = [];
    const runner = createRunner(fetchFn, (e: object) => events.push(e));
    runner.run({ text: "a" });
    await tick();
    calls[0].finish([{ model: "M" }, { t: "x" }, { done: true }]);
    await vi.waitFor(() => expect(events).toEqual([{ model: "M" }, { t: "x" }, { done: true }]));
  });

  it("drops events from an older run when a newer run started", async () => {
    const { fetchFn, calls } = controllableFetch();
    const events: object[] = [];
    const runner = createRunner(fetchFn, (e: object) => events.push(e));
    runner.run({ text: "old" });
    await tick();
    runner.run({ text: "new" });
    await tick();
    calls[1].finish([{ t: "NEW" }, { done: true }]);
    await vi.waitFor(() => expect(events).toContainEqual({ done: true }));
    try { calls[0].finish([{ t: "OLD" }, { done: true }]); } catch { /* aborted stream */ }
    await tick();
    expect(events).not.toContainEqual({ t: "OLD" });
  });

  it("aborts the previous fetch when run is called again", async () => {
    const { fetchFn, calls } = controllableFetch();
    const runner = createRunner(fetchFn, () => {});
    runner.run({ text: "a" });
    runner.run({ text: "b" });
    await tick();
    expect(calls[0].signal.aborted).toBe(true);
    expect(calls[1].signal.aborted).toBe(false);
  });

  it("cancel aborts the running fetch and emits nothing", async () => {
    const { fetchFn, calls } = controllableFetch();
    const onEvent = vi.fn();
    const runner = createRunner(fetchFn, onEvent);
    runner.run({ text: "a" });
    await tick();
    runner.cancel();
    expect(calls[0].signal.aborted).toBe(true);
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("turns an HTTP error response into an error event", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ error: "Unknown model" }), { status: 400 }));
    const events: object[] = [];
    createRunner(fetchFn, (e: object) => events.push(e)).run({ text: "a" });
    await vi.waitFor(() => expect(events).toEqual([{ error: "Unknown model" }]));
  });

  it("skips a malformed line and keeps reading the stream", async () => {
    const body = ['{"t":"a"}', "{broken", '{"t":"b"}', '{"done":true}', ""].join("\n");
    const fetchFn = vi.fn(async () => new Response(body, { status: 200 }));
    const events: object[] = [];
    createRunner(fetchFn, (e: object) => events.push(e)).run({ text: "a" });
    await vi.waitFor(() => expect(events).toEqual([{ t: "a" }, { t: "b" }, { done: true }]));
  });

  it("skips a payload identical to the last finished run", async () => {
    const fetchFn = vi.fn(async () => new Response('{"t":"x"}\n{"done":true}\n', { status: 200 }));
    const runner = createRunner(fetchFn, () => {});
    runner.run({ text: "a", target: "Russian" });
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 10));
    expect(runner.run({ text: "a", target: "Russian" })).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("keeps a run going when the identical payload is asked for again mid-stream", async () => {
    const { fetchFn, calls } = controllableFetch();
    const runner = createRunner(fetchFn, () => {});
    runner.run({ text: "a" });
    await tick();
    expect(runner.run({ text: "a" })).toBe(false);
    await tick();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(calls[0].signal.aborted).toBe(false);
  });

  it("runs an identical payload again when forced (Retry)", async () => {
    const fetchFn = vi.fn(async () => new Response('{"done":true}\n', { status: 200 }));
    const runner = createRunner(fetchFn, () => {});
    runner.run({ text: "a" });
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 10));
    runner.run({ text: "a" }, { force: true });
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(2));
  });

  it("turns a network failure into an error event", async () => {
    const fetchFn = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    const events: object[] = [];
    createRunner(fetchFn, (e: object) => events.push(e)).run({ text: "a" });
    await vi.waitFor(() => expect(events).toEqual([{ error: "Network error, check your connection" }]));
  });
});
