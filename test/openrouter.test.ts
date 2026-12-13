import { describe, expect, it, vi } from "vitest";
import { openRouterStream } from "../src/openrouter";

describe("openRouterStream", () => {
  it("cancels the upstream body when the consumer stops early", async () => {
    const cancel = vi.fn();
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"a"}}]}\n\n'));
        c.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"b"}}]}\n\n'));
      },
      cancel,
    });
    const fetchFn = vi.fn(async () => new Response(body, { status: 200 }));
    const res = await openRouterStream(fetchFn as any, { OPENROUTER_API_KEY: "k" }, "m", "low", [], 100);
    if (!res.ok) throw new Error("expected ok");
    for await (const chunk of res.chunks) {
      expect(chunk).toBe("a");
      break;
    }
    expect(cancel).toHaveBeenCalled();
  });
});
