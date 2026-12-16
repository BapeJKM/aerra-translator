import { describe, expect, it, vi } from "vitest";
import { handle, type Env } from "../src/index";
import { TEST_KEY } from "./key";

const sse = (...parts: string[]) =>
  new Response(parts.map((p) => `data: {"choices":[{"delta":{"content":${JSON.stringify(p)}}}]}\n\n`).join("") + "data: [DONE]\n\n", { status: 200 });
const BASE = "https://translate.aerra.io/api/v1";
const env = {} as Env;
const auth = { Authorization: `Bearer ${TEST_KEY}`, "Content-Type": "application/json" };

function call(path: string, body?: unknown, headers: Record<string, string> = auth, method = body === undefined ? "GET" : "POST") {
  return new Request(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
const run = (req: Request, fetchFn = vi.fn(async () => sse("Привет"))) => handle(req, env, { fetch: fetchFn as any });

function expectCors(res: Response) {
  expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  expect(res.headers.get("Access-Control-Allow-Headers")).toBe("Authorization, Content-Type");
  expect(res.headers.get("Access-Control-Allow-Methods")).toBe("GET, POST, OPTIONS");
}

describe("public API v1", () => {
  it("uses the caller's key for contextual alternatives and rejects missing keys or invalid selections", async () => {
    const body = { selection: "fast", before: "It is ", after: ".", original: "", target: "English (US)" };
    const send = vi.fn(async () => sse('["fast","quick","quick","swift"]'));
    expect((await run(call("/alternatives", body, {}), send)).status).toBe(401);
    expect((await run(call("/alternatives", { ...body, selection: "" }), send)).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
    const res = await run(call("/alternatives", body), send);
    expectCors(res);
    expect(await res.json()).toEqual({ options: ["quick", "swift"] });
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({
      headers: expect.objectContaining({ Authorization: `Bearer ${TEST_KEY}` }),
    }));
  });

  it("answers a CORS preflight", async () => {
    const res = await run(call("/translate", undefined, {}, "OPTIONS"));
    expect(res.status).toBe(204);
    expectCors(res);
  });

  it("refuses a call without a key, with CORS headers", async () => {
    const fetchFn = vi.fn();
    const res = await run(call("/translate", { text: "hello", target: "Russian" }, { "Content-Type": "application/json" }), fetchFn);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "own OpenRouter key required", code: "key_required" });
    expectCors(res);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("translates with the caller's Bearer key and the defaults", async () => {
    const fetchFn = vi.fn(async () => sse("При", "вет"));
    const res = await run(call("/translate", { text: "hello", target: "Russian" }), fetchFn);
    expect(res.status).toBe(200);
    expectCors(res);
    expect(await res.json()).toEqual({ translation: "Привет", model: "Terra" });
    const [, init] = fetchFn.mock.calls[0] as any;
    expect(init.headers.Authorization).toBe(`Bearer ${TEST_KEY}`);
    expect(JSON.parse(init.body)).toMatchObject({ model: "~openai/gpt-terra-latest", reasoning: { effort: "none" } });
  });

  it("streams NDJSON when asked", async () => {
    const res = await run(call("/translate", { text: "hello", target: "Russian", stream: true }));
    expect(res.headers.get("Content-Type")).toBe("application/x-ndjson");
    expectCors(res);
    expect(await res.text()).toContain('{"t":"Привет"}');
  });

  it("accepts calls from any origin", async () => {
    const res = await run(call("/translate", { text: "hello", target: "Russian" }, { ...auth, Origin: "https://example.com", "Sec-Fetch-Site": "cross-site" }));
    expect(res.status).toBe(200);
  });

  it("still refuses cross-origin calls to the site's own routes", async () => {
    const req = new Request("https://translate.aerra.io/api/translate", {
      method: "POST", headers: { "Content-Type": "application/json", "X-OpenRouter-Key": TEST_KEY, Origin: "https://example.com" },
      body: JSON.stringify({ text: "hello", source: "auto", target: "Russian", model: "@preset/gpt-luna", effort: "none" }),
    });
    expect((await run(req)).status).toBe(403);
  });

  it("reports a bad request as 400 JSON", async () => {
    const res = await run(call("/translate", { text: "hello", target: "Klingon" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Unknown target language");
  });

  it("turns a model failure into 502", async () => {
    const res = await run(call("/translate", { text: "hello", target: "Russian" }), vi.fn(async () => new Response("{}", { status: 503 })));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toContain("unavailable");
  });

  it("looks up a word in the dictionary", async () => {
    const entry = { lang: "English", entries: [{ pos: "noun", senses: [{ translations: ["мир"] }] }] };
    const res = await run(call("/dictionary", { term: "world", target: "Russian" }), vi.fn(async () => sse(JSON.stringify(entry))));
    expect(res.status).toBe(200);
    expect((await res.json()).entry).toMatchObject({ entries: [{ pos: "noun" }] });
  });

  it("returns IPA", async () => {
    const res = await run(call("/ipa", { text: "thoroughly", variant: "English (US)" }), vi.fn(async () => sse("ˈθɝoʊli")));
    expect(await res.json()).toEqual({ ipa: "ˈθɝoʊli" });
  });

  it("forwards speech", async () => {
    const res = await run(call("/speak", { text: "hello", language: "English (US)" }), vi.fn(async () => new Response(new Uint8Array(2000), { status: 200 })));
    expect(res.headers.get("Content-Type")).toBe("audio/mpeg");
    expectCors(res);
  });

  it("serves the config without a key", async () => {
    const res = await run(call("/config", undefined, {}));
    expect(res.status).toBe(200);
    const config = await res.json();
    expect(config.languages).toContain("Russian");
    expect(config.alternatives).toBe(true);
    expectCors(res);
  });

  it("counts v1 calls on the same per-key limits", async () => {
    const seen: string[] = [];
    const limited = { LIVE_LIMITER: { limit: async ({ key }: { key: string }) => (seen.push(key), { success: false }) } } as unknown as Env;
    const res = await handle(call("/translate", { text: "hello", target: "Russian" }), limited, { fetch: vi.fn() as any });
    expect(res.status).toBe(429);
    expect(seen[0]).toMatch(/^translate:[0-9a-f]{16}$/);
  });

  it("answers 404 for an unknown v1 path", async () => {
    const res = await run(call("/nope", {}));
    expect(res.status).toBe(404);
    expectCors(res);
  });
});

describe("public API v1: any OpenRouter model", () => {
  it("accepts a model outside the list without an effort", async () => {
    const res = await run(call("/translate", { text: "hello", target: "Russian", model: "acme/model" }));
    expect(res.status).toBe(200);
  });
});
