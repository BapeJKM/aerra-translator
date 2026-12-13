import { describe, expect, it, vi } from "vitest";
import { handle, type Env } from "../src/index";
import { keyed, TEST_KEY } from "./key";

const body = { text: "Hello", source: "auto", target: "Russian", model: "@preset/gpt-luna", effort: "none" };
const okSse = () =>
  new Response('data: {"choices":[{"delta":{"content":"Привет"}}]}\n\ndata: [DONE]\n\n', { status: 200 });

function post(headers: Record<string, string>, url = "http://localhost/api/translate") {
  return new Request(url, { method: "POST", headers, body: JSON.stringify(body) });
}
/** A request carrying the caller's key, as every request from the page does. */
const kpost = (headers: Record<string, string>, url?: string) => keyed(post(headers, url));
const json = { "Content-Type": "application/json" };
const baseEnv: Env = {};
const allow = (fetchFn = vi.fn(async () => okSse())) => ({ fetch: fetchFn as any });

describe("cross-site request protection", () => {
  it("rejects a translate POST without a JSON content type", async () => {
    const res = await handle(kpost({ "Content-Type": "text/plain" }), baseEnv, allow());
    expect(res.status).toBe(415);
  });

  it("rejects a cross-site browser request", async () => {
    const res = await handle(kpost({ ...json, "Sec-Fetch-Site": "cross-site" }), baseEnv, allow());
    expect(res.status).toBe(403);
  });

  it("rejects a request from another origin", async () => {
    const res = await handle(kpost({ ...json, Origin: "https://evil.example" }), baseEnv, allow());
    expect(res.status).toBe(403);
  });

  it("accepts a same-origin request", async () => {
    const res = await handle(kpost({ ...json, "Sec-Fetch-Site": "same-origin", Origin: "http://localhost" }), baseEnv, allow());
    expect(res.status).toBe(200);
  });
});

describe("rate limit", () => {
  it("returns 429 without calling OpenRouter when the limiter refuses", async () => {
    const fetchFn = vi.fn(async () => okSse());
    const env = { ...baseEnv, LIVE_LIMITER: { limit: async () => ({ success: false }) } } as Env;
    const res = await handle(kpost(json), env, allow(fetchFn));
    expect(res.status).toBe(429);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("counts translations on LIVE_LIMITER, not on the dictionary and speech limiter", async () => {
    const fetchFn = vi.fn(async () => okSse());
    const env = { ...baseEnv, TRANSLATE_LIMITER: { limit: async () => ({ success: false }) }, LIVE_LIMITER: { limit: async () => ({ success: true }) } } as Env;
    const res = await handle(kpost(json), env, allow(fetchFn));
    expect(res.status).toBe(200);
  });
});


describe("upstream errors", () => {
  it("does not relay raw upstream error text to the browser", async () => {
    const fail = () => new Response(JSON.stringify({ error: { message: "preset @preset/x on provider Y: account flagged" } }), { status: 503 });
    const res = await handle(kpost(json), baseEnv, allow(vi.fn(async () => fail())));
    const text = await res.text();
    expect(text).not.toContain("account flagged");
    expect(text).toContain("The model is unavailable right now");
  });

  it("does not fall back when the model returns an empty answer", async () => {
    const fetchFn = vi.fn(async () => new Response("data: [DONE]\n\n", { status: 200 }));
    const res = await handle(kpost(json), baseEnv, allow(fetchFn));
    const events = (await res.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(events).toEqual([{ error: "The model returned an empty answer. Try a higher effort or another model." }]);
  });
});

describe("own key required (v2: open site)", () => {
  const ROUTES: [string, string][] = [
    ["/api/translate", "application/json"],
    ["/api/dictionary", "application/json"],
    ["/api/ipa", "application/json"],
    ["/api/alternatives", "application/json"],
    ["/api/transcribe", "audio/wav"],
    ["/api/speak", "application/json"],
    ["/api/key", "application/json"],
  ];
  const noAccessEnv = { OPENROUTER_API_KEY: "sk-or-server-key-0000000000000000" } as Env;
  const deps = (fetchFn = vi.fn(async () => okSse())) => ({ fetch: fetchFn as any });

  it("refuses every POST route without a key and never calls OpenRouter", async () => {
    for (const [path, type] of ROUTES) {
      const fetchFn = vi.fn(async () => okSse());
      const req = new Request(`https://translate.aerra.io${path}`, { method: "POST", headers: { "Content-Type": type }, body: JSON.stringify(body) });
      const res = await handle(req, noAccessEnv, deps(fetchFn) as any);
      expect(res.status, path).toBe(401);
      expect(await res.json()).toEqual({ error: "Add your own OpenRouter key in Settings.", code: "key_required" });
      expect(fetchFn).not.toHaveBeenCalled();
    }
  });

  it("opens /api/config without Cloudflare Access", async () => {
    const res = await handle(new Request("https://translate.aerra.io/api/config"), {} as Env, deps() as any);
    expect(res.status).toBe(200);
  });

  it("counts the rate limit per key", async () => {
    const seen: string[] = [];
    const env = { LIVE_LIMITER: { limit: async ({ key }: { key: string }) => (seen.push(key), { success: true }) } } as unknown as Env;
    for (const k of [TEST_KEY, "sk-or-v1-other0000000000000000000000", TEST_KEY]) {
      const res = await handle(keyed(post(json, "https://translate.aerra.io/api/translate"), k), env, deps() as any);
      await res.text();
    }
    expect(seen.every((k) => k.startsWith("translate:"))).toBe(true);
    expect(seen[0]).not.toBe(seen[1]);
    expect(seen[0]).toBe(seen[2]);
    expect(seen[0]).not.toContain(TEST_KEY);
  });

  it("refuses with 429 when the key's limit is used up", async () => {
    const fetchFn = vi.fn(async () => okSse());
    const env = { LIVE_LIMITER: { limit: async () => ({ success: false }) } } as unknown as Env;
    const res = await handle(keyed(post(json, "https://translate.aerra.io/api/translate")), env, deps(fetchFn) as any);
    expect(res.status).toBe(429);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("opens Sol to any key", async () => {
    const sol = new Request("https://translate.aerra.io/api/translate", { method: "POST", headers: json, body: JSON.stringify({ ...body, model: "@preset/gpt-sol-latest", effort: "minimal" }) });
    const res = await handle(keyed(sol), {} as Env, deps() as any);
    expect(res.status).toBe(200);
  });
});
