import { beforeEach, describe, expect, it, vi } from "vitest";
import { handle, type Env } from "../src/index";
import { clearCatalogCache, CATALOG_URLS } from "../src/catalog";
import { keyed, TEST_KEY } from "./key";

const env = {} as Env;
const get = (kind: string, key = true) => {
  const req = new Request(`http://localhost/api/models?kind=${kind}`);
  return key ? keyed(req) : req;
};
const jsonRes = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

const TEXT = { data: [
  { id: "openai/gpt-x", name: "GPT X", pricing: { prompt: "0.000001", completion: "0.000002" } },
  { id: "meta-llama/llama-5:free", name: "Llama 5 (free)", pricing: { prompt: "0", completion: "0" } },
  { id: "acme/zero", name: "Zero", pricing: { prompt: "0", completion: "0" } },
] };
const speechOut = (params: Record<string, unknown>) => [{ type: "speech", supported_parameters: params }];
const TTS = { data: [
  { id: "a/mp3-voices", name: "Mp3", output_modalities: speechOut({ voice: { type: "enum", values: ["Kore", "Puck"] }, response_format: { type: "enum", values: ["mp3", "pcm"] } }) },
  { id: "b/wav-only", name: "Wav", output_modalities: speechOut({ voice: { type: "unknown" }, response_format: { type: "enum", values: ["pcm", "wav"] } }) },
  { id: "c/pcm-only", name: "Pcm", output_modalities: speechOut({ response_format: { type: "enum", values: ["pcm"] } }) },
] };
const STT = { data: [{ id: "openai/whisper-1", name: "Whisper" }] };

beforeEach(() => clearCatalogCache());

describe("GET /api/models", () => {
  it("lists text models with free ones marked, without sending the caller's key upstream", async () => {
    const fetchFn = vi.fn(async () => jsonRes(TEXT));
    const res = await handle(get("text"), env, { fetch: fetchFn as any });
    expect(await res.json()).toEqual({ models: [
      { id: "openai/gpt-x", name: "GPT X" },
      { id: "meta-llama/llama-5:free", name: "Llama 5 (free)", free: true },
      { id: "acme/zero", name: "Zero", free: true },
    ] });
    const [url, init] = fetchFn.mock.calls[0] as any;
    expect(url).toBe(CATALOG_URLS.text);
    expect(JSON.stringify(init ?? {})).not.toContain(TEST_KEY);
  });

  it("keeps speech models that give mp3 or wav, with their voices", async () => {
    const res = await handle(get("tts"), env, { fetch: vi.fn(async () => jsonRes(TTS)) as any });
    expect(await res.json()).toEqual({ models: [
      { id: "a/mp3-voices", name: "Mp3", format: "mp3", voices: ["Kore", "Puck"] },
      { id: "b/wav-only", name: "Wav", format: "wav" },
    ] });
  });

  it("lists speech-to-text models", async () => {
    const res = await handle(get("stt"), env, { fetch: vi.fn(async () => jsonRes(STT)) as any });
    expect(await res.json()).toEqual({ models: [{ id: "openai/whisper-1", name: "Whisper" }] });
  });

  it("caches a list for an hour", async () => {
    const fetchFn = vi.fn(async () => jsonRes(TEXT));
    await handle(get("text"), env, { fetch: fetchFn as any });
    await handle(get("text"), env, { fetch: fetchFn as any });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("refuses an unknown kind and a call without a key", async () => {
    expect((await handle(get("video"), env, { fetch: vi.fn() as any })).status).toBe(400);
    expect((await handle(get("text", false), env, { fetch: vi.fn() as any })).status).toBe(401);
  });

  it("answers 502 when OpenRouter's list is down", async () => {
    const res = await handle(get("text"), env, { fetch: vi.fn(async () => new Response("", { status: 500 })) as any });
    expect(res.status).toBe(502);
  });
});
