import { describe, expect, it, vi } from "vitest";
import { handle, type Env } from "../src/index";
import { KEY_INFO_URL, OWN_KEY_HEADER } from "../src/ownKey";
import { KEY_REJECTED } from "../src/translate";

const OWN = "sk-or-v1-" + "a".repeat(64);
// A leftover server secret must never be used: every call runs on the caller's key.
const env: Env = { OPENROUTER_API_KEY: "server-key" };
const okSse = () => new Response('data: {"choices":[{"delta":{"content":"Привет"}}]}\n\ndata: [DONE]\n\n', { status: 200 });
const deps = (fetchFn: any) => ({ fetch: fetchFn });

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
const translateBody = (model: string) => ({ text: "Hello", source: "auto", target: "Russian", model, effort: model === "@preset/gpt-sol-latest" ? "minimal" : "none" });
const sent = (fetchFn: any) => {
  const [, init] = fetchFn.mock.calls[0];
  return { auth: init.headers.Authorization, body: JSON.parse(init.body) };
};

describe("own OpenRouter key", () => {
  it("refuses a request without a key even when a server secret exists", async () => {
    const fetchFn = vi.fn(async () => okSse());
    const res = await handle(post("/api/translate", translateBody("@preset/gpt-luna")), env, deps(fetchFn));
    expect(res.status).toBe(401);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("uses only the user's key and swaps a preset for its plain model", async () => {
    const fetchFn = vi.fn(async () => okSse());
    await (await handle(post("/api/translate", translateBody("@preset/gpt-luna"), { [OWN_KEY_HEADER]: OWN }), env, deps(fetchFn))).text();
    const { auth, body } = sent(fetchFn);
    expect(auth).toBe(`Bearer ${OWN}`);
    expect(body.model).toBe("~openai/gpt-luna-latest");
    expect(body.provider).toEqual({ order: ["Google", "OpenAI"], allow_fallbacks: true });
  });

  it("keeps Terra on its public alias with Bedrock first and provider fallbacks with the user's key", async () => {
    const fetchFn = vi.fn(async () => okSse());
    await (await handle(post("/api/translate", translateBody("~openai/gpt-terra-latest"), { [OWN_KEY_HEADER]: OWN }), env, deps(fetchFn))).text();
    const { body } = sent(fetchFn);
    expect(body.model).toBe("~openai/gpt-terra-latest");
    expect(body.provider).toEqual({ order: ["amazon-bedrock/us-east-1"], allow_fallbacks: true });
  });

  it("sends the user's key to speech recognition", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ text: "hi" }), { status: 200 }));
    const wav = new Uint8Array(4000);
    wav.set(new TextEncoder().encode("RIFF"), 0);
    wav.set(new TextEncoder().encode("WAVE"), 8);
    const req = new Request("http://localhost/api/transcribe", { method: "POST", headers: { "Content-Type": "audio/wav", [OWN_KEY_HEADER]: OWN }, body: wav });
    await handle(req, env, deps(fetchFn));
    expect(fetchFn.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${OWN}`);
  });

  it("refuses a header that is not an OpenRouter key", async () => {
    const fetchFn = vi.fn();
    const res = await handle(post("/api/translate", translateBody("@preset/gpt-luna"), { [OWN_KEY_HEADER]: "hello" }), env, deps(fetchFn));
    expect(res.status).toBe(400);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("applies the rate limit to the user's key too", async () => {
    const limiter = { limit: vi.fn(async () => ({ success: false })) };
    const fetchFn = vi.fn(async () => okSse());
    const res = await handle(post("/api/translate", translateBody("@preset/gpt-luna"), { [OWN_KEY_HEADER]: OWN }), { ...env, LIVE_LIMITER: limiter }, deps(fetchFn));
    expect(res.status).toBe(429);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("says the key was rejected when OpenRouter answers 401", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ error: { message: "No auth" } }), { status: 401 }));
    const res = await handle(post("/api/translate", translateBody("@preset/gpt-luna"), { [OWN_KEY_HEADER]: OWN }), env, deps(fetchFn));
    expect(await res.text()).toContain(KEY_REJECTED);
    expect(fetchFn).toHaveBeenCalledTimes(1); // no fallback model on a bad key
  });

  describe("/api/key check", () => {
    it("accepts a key OpenRouter knows", async () => {
      const fetchFn = vi.fn(async () => new Response(JSON.stringify({ data: {} }), { status: 200 }));
      const res = await handle(post("/api/key", {}, { [OWN_KEY_HEADER]: OWN }), env, deps(fetchFn));
      expect(await res.json()).toEqual({ ok: true, limit: null, remaining: null, reset: null, monthly: null });
      expect(fetchFn.mock.calls[0][0]).toBe(KEY_INFO_URL);
      expect(fetchFn.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${OWN}`);
    });

    it("returns the key's spend and limit", async () => {
      const data = { limit: 5, limit_remaining: 3.8, limit_reset: "monthly", usage_monthly: 1.2, label: "sk-or-v1-abc...def" };
      const fetchFn = vi.fn(async () => new Response(JSON.stringify({ data }), { status: 200 }));
      const res = await handle(post("/api/key", {}, { [OWN_KEY_HEADER]: OWN }), env, deps(fetchFn));
      expect(await res.json()).toEqual({ ok: true, limit: 5, remaining: 3.8, reset: "monthly", monthly: 1.2 });
    });

    it("reports a rejected key", async () => {
      const fetchFn = vi.fn(async () => new Response("{}", { status: 401 }));
      const res = await handle(post("/api/key", {}, { [OWN_KEY_HEADER]: OWN }), env, deps(fetchFn));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("OpenRouter rejected this key");
    });

    it("never checks the server's own key", async () => {
      const fetchFn = vi.fn();
      const res = await handle(post("/api/key", {}), env, deps(fetchFn));
      expect(res.status).toBe(401);
      expect(fetchFn).not.toHaveBeenCalled();
    });
  });
});
