import { describe, expect, it, vi } from "vitest";
import { type Env } from "../src/index";
import { keyedHandle as handle, TEST_KEY } from "./key";

const env: Env = { OPENROUTER_API_KEY: "test-key" };
const context = { selection: "tired", before: "I am ", after: ".", original: "Я устал.", target: "English (US)" };
const sse = (content: string) => new Response(
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`,
);

function request(body: unknown, fetchFn: typeof fetch, override: Partial<Env> = {}) {
  return handle(new Request("http://localhost/api/alternatives", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }), { ...env, ...override }, { fetch: fetchFn });
}

describe("POST /api/alternatives", () => {
  it("uses Luna with reasoning off and returns up to five distinct contextual replacements", async () => {
    const fetchFn = vi.fn(async (_url: string, _init: RequestInit) =>
      sse(JSON.stringify(["tired", "exhausted", "exhausted", "weary", "worn out", "drained", "beat", "spent"])));
    const res = await request(context, fetchFn as unknown as typeof fetch);
    expect(await res.json()).toEqual({ options: ["exhausted", "weary", "worn out", "drained", "beat"] });
    const sent = JSON.parse(String(fetchFn.mock.calls[0][1].body));
    expect(sent).toMatchObject({ model: "~openai/gpt-luna-latest", reasoning: { enabled: false } });
    expect(sent.messages[0].content).toContain("with up to 5 distinct, natural replacements");
    expect(sent.messages[0].content).toContain("never pad the list");
    expect(sent.messages[0].content).toContain("different common phrasings that fit the situation");
    expect(JSON.parse(sent.messages[1].content)).toEqual(context);
  });

  it("rejects oversized or multiline selections and invalid target languages before inference", async () => {
    const fetchFn = vi.fn();
    for (const body of [
      { ...context, selection: "x".repeat(501) },
      { ...context, selection: "word\nanother word" },
      { ...context, before: "x".repeat(601) },
      { ...context, target: "unknown" },
    ]) expect((await request(body, fetchFn)).status).toBe(400);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("does not display malformed model output and uses a separate limiter key", async () => {
    const limit = vi.fn(async () => ({ success: true }));
    const fetchFn = vi.fn(async () => sse("not a JSON array"));
    const res = await request(context, fetchFn, { TRANSLATE_LIMITER: { limit } });
    expect(limit).toHaveBeenCalledWith({ key: expect.stringMatching(/^alternatives:[0-9a-f]{16}$/) });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("not a JSON array");
  });
});
