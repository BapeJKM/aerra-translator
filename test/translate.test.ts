import { describe, expect, it, vi } from "vitest";
import { type Env } from "../src/index";
import { keyedHandle as handle, TEST_KEY } from "./key";

const env: Env = { OPENROUTER_API_KEY: "sk-test" };
// Luna: the general tests run on the app's key, where Sol is refused (own key only).
const body = { text: "Hello world", source: "auto", target: "Russian", model: "@preset/gpt-luna", effort: "none" };

const sse = (...events: object[]) =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") + "data: [DONE]\n\n", {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
const delta = (content: string) => ({ choices: [{ delta: { content } }] });
const fail = (status: number, message = "upstream failed") =>
  new Response(JSON.stringify({ error: { code: status, message } }), { status });

async function call(fetchFn: typeof fetch, payload: object = body) {
  const req = new Request("http://localhost/api/translate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const res = await handle(req, env, { fetch: fetchFn });
  const text = await res.text();
  const events = text.split("\n").filter(Boolean).map((l) => JSON.parse(l));
  return { res, events };
}

describe("POST /api/translate", () => {
  it("streams model, text events and done", async () => {
    const f = vi.fn(async () => sse(delta("При"), delta("вет, мир")));
    const { res, events } = await call(f as any);
    expect(res.headers.get("Content-Type")).toBe("application/x-ndjson");
    expect(events[0]).toEqual({ model: "Luna" });
    expect(events.filter((e) => "t" in e).map((e) => e.t).join("")).toBe("Привет, мир");
    expect(events.at(-1)).toEqual({ done: true });
  });

  it("falls back to DeepSeek when the first model returns 503", async () => {
    const f = vi.fn().mockResolvedValueOnce(fail(503)).mockResolvedValueOnce(sse(delta("Привет")));
    const { events } = await call(f as any);
    expect(events[0]).toEqual({ model: "DeepSeek Flash" });
    const second = JSON.parse(f.mock.calls[1][1].body);
    expect(second.model).toBe("~deepseek/deepseek-flash-latest");
    expect(second.reasoning).toEqual({ enabled: false });
    expect(events.at(-1)).toEqual({ done: true });
  });

  it("falls back when the first model errors before any text", async () => {
    const f = vi.fn().mockResolvedValueOnce(sse({ error: { message: "overloaded" } })).mockResolvedValueOnce(sse(delta("Привет")));
    const { events } = await call(f as any);
    expect(events[0]).toEqual({ model: "DeepSeek Flash" });
  });

  it("does not fall back on 402 and reports the balance message", async () => {
    const f = vi.fn(async () => fail(402, "Insufficient credits"));
    const { events } = await call(f as any);
    expect(f).toHaveBeenCalledTimes(1);
    expect(events).toEqual([{ error: "OpenRouter balance is empty" }]);
  });

  it("reports an error when the fallback fails too", async () => {
    const f = vi.fn(async () => fail(503));
    const { events } = await call(f as any);
    expect(f).toHaveBeenCalledTimes(2);
    expect(events.at(-1)).toHaveProperty("error");
  });

  it("keeps partial text and ends with an error event on a mid-stream error", async () => {
    const f = vi.fn(async () => sse(delta("Привет, "), { error: { message: "connection reset" } }));
    const { events } = await call(f as any);
    expect(f).toHaveBeenCalledTimes(1);
    expect(events.filter((e) => "t" in e).map((e) => e.t).join("")).toBe("Привет,");
    expect(events.at(-1)).toHaveProperty("error");
    expect(events).not.toContainEqual({ done: true });
  });

  it("sends the requested effort, maxTokensFor(text.length, effort), stream and the key", async () => {
    const f = vi.fn(async () => sse(delta("ok")));
    await call(f as any, body);
    const [url, init] = f.mock.calls[0] as any;
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(init.headers.Authorization).toBe(`Bearer ${TEST_KEY}`);
    const sent = JSON.parse(init.body);
    expect(sent).toMatchObject({ model: "~openai/gpt-luna-latest", stream: true, max_tokens: Math.ceil(body.text.length * 0.6) + 1000 });
    expect(sent.reasoning).toEqual({ enabled: false });
    expect(sent.provider).toEqual({ order: ["Google", "OpenAI"], allow_fallbacks: true });
  });

  it.each(["~openai/gpt-terra-latest", "openai/gpt-6.1-terra"])("routes Terra (%s) to Bedrock US East at effort none", async (model) => {
    const f = vi.fn(async (_url: string, _init: RequestInit) => sse(delta("Привет")));
    const { events } = await call(f as any, { ...body, model, effort: "none" });
    const sent = JSON.parse(String(f.mock.calls[0][1].body));
    expect(sent).toMatchObject({
      model: "~openai/gpt-terra-latest",
      reasoning: { effort: "none" },
      provider: { order: ["amazon-bedrock/us-east-1"], allow_fallbacks: true },
    });
    expect(events[0]).toEqual({ model: "Terra" });
  });

  it("strips quotes wrapping the whole streamed answer", async () => {
    const f = vi.fn(async () => sse(delta('"Привет'), delta(', мир"')));
    const { events } = await call(f as any);
    expect(events.filter((e) => "t" in e).map((e) => e.t).join("")).toBe("Привет, мир");
  });

  it("returns 400 for empty text without calling OpenRouter", async () => {
    const f = vi.fn();
    const req = new Request("http://localhost/api/translate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, text: "   " }) });
    const res = await handle(req, env, { fetch: f as any });
    expect(res.status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });

  it("returns 400 for a body that is not JSON", async () => {
    const req = new Request("http://localhost/api/translate", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{nope" });
    const res = await handle(req, env, { fetch: vi.fn() as any });
    expect(res.status).toBe(400);
  });
});

describe("detected language", () => {
  it("emits a detected event and strips the tag from the text", async () => {
    const f = vi.fn(async () => sse(delta("@@lang: Eng"), delta("lish@@\n"), delta("Привет")));
    const { events } = await call(f as any);
    const texts = events.filter((e) => "t" in e).map((e) => e.t).join("");
    expect(texts).toBe("Привет");
    expect(events).toContainEqual({ detected: "English" });
    expect(events.findIndex((e) => "detected" in e)).toBeLessThan(events.findIndex((e) => "t" in e));
  });

  it("sends no detected event when the model skips the tag", async () => {
    const f = vi.fn(async () => sse(delta("Привет")));
    const { events } = await call(f as any);
    expect(events.some((e) => "detected" in e)).toBe(false);
  });

  it("strips wrapper quotes that come after the tag", async () => {
    const f = vi.fn(async () => sse(delta('@@lang: English@@\n"Привет"')));
    const { events } = await call(f as any);
    expect(events.filter((e) => "t" in e).map((e) => e.t).join("")).toBe("Привет");
  });
});

describe("advanced mode model", () => {
  it("sends any OpenRouter id as is, without a reasoning field, and keeps the fallback", async () => {
    const f = vi.fn(async () => sse(delta("Привет")));
    const { events } = await call(f as any, { ...body, model: "meta-llama/llama-5-70b:free", effort: "none" });
    const sent = JSON.parse((f.mock.calls[0] as any)[1].body);
    expect(sent.model).toBe("meta-llama/llama-5-70b:free");
    expect("reasoning" in sent).toBe(false);
    expect(events[0]).toEqual({ model: "meta-llama/llama-5-70b:free" });
  });

  it("falls back to DeepSeek when the custom model fails", async () => {
    const f = vi.fn(async () => fail(503));
    f.mockImplementationOnce(async () => fail(503)).mockImplementationOnce(async () => sse(delta("Привет")));
    const { events } = await call(f as any, { ...body, model: "acme/gone", effort: "none" });
    expect(f).toHaveBeenCalledTimes(2);
    expect(events.at(-1)).toEqual({ done: true });
  });
});

describe("review fixes: removed custom model", () => {
  for (const status of [400, 404]) {
    it(`falls back when a custom model answers ${status} (delisted model)`, async () => {
      const f = vi.fn(async () => sse(delta("Привет")));
      f.mockImplementationOnce(async () => fail(status, "not a valid model ID"));
      const { events } = await call(f as any, { ...body, model: "acme/old-model", effort: "none" });
      expect(f).toHaveBeenCalledTimes(2);
      expect(events.at(-1)).toEqual({ done: true });
    });
  }
  it("does not fall back from a listed model on 400", async () => {
    const f = vi.fn(async () => fail(400));
    await call(f as any);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
