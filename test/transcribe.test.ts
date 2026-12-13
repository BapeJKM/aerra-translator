import { describe, expect, it, vi } from "vitest";
import { type Env } from "../src/index";
import { keyedHandle as handle, TEST_KEY } from "./key";
import { isWav, MAX_AUDIO_BYTES } from "../src/transcribe";
// @ts-ignore plain JS module served to the browser
import { encodeWav } from "../public/wav.js";

const env = { OPENROUTER_API_KEY: "sk-test" } as unknown as Env;
const wav = () => encodeWav([new Float32Array(16000).fill(0.1)], 16000, 16000) as Uint8Array;
const ok = (text: string) => new Response(JSON.stringify({ text }), { status: 200, headers: { "Content-Type": "application/json" } });

function post(body: BodyInit, fetchFn: any, headers: Record<string, string> = { "Content-Type": "audio/wav" }, extraEnv: Partial<Env> = {}, query = "") {
  const req = new Request(`http://localhost/api/transcribe${query}`, { method: "POST", headers, body });
  return handle(req, { ...env, ...extraEnv } as Env, { fetch: fetchFn });
}
const sentBody = (f: any, call = 0) => JSON.parse(f.mock.calls[call][1].body as string);
const sentModel = async (f: any, call = 0) => sentBody(f, call).model as string;

describe("POST /api/transcribe", () => {
  it("sends the WAV to MAI-Transcribe 2.5 and returns its text", async () => {
    const f = vi.fn(async () => ok(" Привет, мир. "));
    const r = await post(wav(), f);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ text: "Привет, мир." });
    expect(f.mock.calls[0][0]).toBe("https://openrouter.ai/api/v1/audio/transcriptions");
    expect(await sentModel(f)).toBe("microsoft/mai-transcribe-2.5");
    const sent = sentBody(f);
    expect(sent.input_audio.format).toBe("wav");
    expect(Buffer.from(sent.input_audio.data, "base64")).toEqual(Buffer.from(wav()));
  });

  it("passes the chosen source language as an ISO code; auto-detect or an unknown name sends none", async () => {
    const f = vi.fn(async () => ok("x"));
    await post(wav(), f, undefined, {}, "?language=Russian");
    await post(wav(), f, undefined, {}, "?language=English%20(UK)");
    await post(wav(), f, undefined, {}, "?language=auto");
    await post(wav(), f, undefined, {}, "?language=Klingon");
    await post(wav(), f, undefined, {}, "?language=__proto__");
    await post(wav(), f);
    expect([0, 1, 2, 3, 4, 5].map((i) => sentBody(f, i).language)).toEqual(["ru", "en", undefined, undefined, undefined, undefined]);
  });

  it("leaves out a language hint the model rejects, so it detects the language itself", async () => {
    const f = vi.fn(async () => ok("x"));
    await post(wav(), f, undefined, {}, "?language=Georgian");
    await post(wav(), f, undefined, {}, "?language=Kazakh");
    expect([sentBody(f, 0).language, sentBody(f, 1).language]).toEqual([undefined, "kk"]);
  });

  it("drops the hint only for the fallback model that rejects it", async () => {
    const f = vi.fn(async () => new Response("down", { status: 500 }));
    await post(wav(), f, undefined, {}, "?language=Kazakh");
    expect([sentBody(f, 0).language, sentBody(f, 1).language]).toEqual(["kk", undefined]);
  });

  it("retries without the hint when the model rejects it with a 400", async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response("{}", { status: 400 })).mockResolvedValueOnce(ok("hello"));
    const res = await post(wav(), f, undefined, {}, "?language=Russian");
    expect(await res.json()).toEqual({ text: "hello" });
    expect([sentBody(f, 0).language, sentBody(f, 1).language]).toEqual(["ru", undefined]);
    expect(await sentModel(f, 1)).toBe("microsoft/mai-transcribe-2.5");
  });

  it("turns off Azure's profanity masking and asks MAI for the clean style", async () => {
    const f = vi.fn(async () => ok("x"));
    await post(wav(), f);
    expect(sentBody(f).provider).toEqual({
      options: { azure: { profanityFilterMode: "None", enhancedMode: { modelOptions: { transcribeStyle: "clean" } } } },
    });
  });

  it("drops hesitation sounds; a phrase of only humming comes back empty", async () => {
    const f = vi.fn().mockResolvedValueOnce(ok("Эм, я думаю, э, что нам, м, надо.")).mockResolvedValueOnce(ok("Ммм..."));
    expect(await (await post(wav(), f)).json()).toEqual({ text: "Я думаю что нам надо." });
    expect(await (await post(wav(), f)).json()).toEqual({ text: "" });
  });

  it("falls back to Nemotron when MAI fails", async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response("{}", { status: 503 })).mockResolvedValueOnce(ok("hello"));
    const r = await post(wav(), f);
    expect(await r.json()).toEqual({ text: "hello" });
    expect(await sentModel(f, 1)).toBe("nvidia/nemotron-3.5-transcribe");
  });

  it("returns a generic 502 when both fail", async () => {
    const f = vi.fn(async () => new Response("provider secret", { status: 500 }));
    const r = await post(wav(), f);
    expect(r.status).toBe(502);
    expect(await r.text()).not.toContain("provider secret");
  });

  it("refuses a body that is not WAV, and a JSON or form post, without calling a model", async () => {
    const f = vi.fn();
    expect((await post(new Uint8Array(5000), f)).status).toBe(400);
    expect((await post(wav(), f, { "Content-Type": "application/json" })).status).toBe(415);
    expect((await post(wav(), f, { "Content-Type": "multipart/form-data" })).status).toBe(415);
    expect(f).not.toHaveBeenCalled();
  });

  it("refuses a recording over the size cap", async () => {
    const f = vi.fn();
    const big = new Uint8Array(MAX_AUDIO_BYTES + 1);
    big.set(wav().slice(0, 44));
    expect((await post(big, f)).status).toBe(413);
    expect(f).not.toHaveBeenCalled();
  });

  it("rate-limits under its own key on the live limiter (one request per phrase)", async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const r = await post(wav(), vi.fn(), undefined, { LIVE_LIMITER: { limit } } as any);
    expect(r.status).toBe(429);
    expect(limit).toHaveBeenCalledWith({ key: expect.stringMatching(/^transcribe:[0-9a-f]{16}$/) });
  });
});

describe("encodeWav", () => {
  it("writes a 16 kHz mono 16-bit WAV with the right header and length", () => {
    const bytes = wav();
    expect(isWav(bytes)).toBe(true);
    const view = new DataView(bytes.buffer);
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16000); // sample rate
    expect(view.getUint16(34, true)).toBe(16); // bits per sample
    expect(view.getUint32(40, true)).toBe(16000 * 2); // data bytes: one second
    expect(bytes.length).toBe(44 + 32000);
  });

  it("downsamples 48 kHz input to 16 kHz and clips loud samples", () => {
    const bytes = encodeWav([new Float32Array(4800).fill(2)], 48000, 16000) as Uint8Array;
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(40, true)).toBe(1600 * 2);
    expect(view.getInt16(44, true)).toBe(32767);
  });
});

describe("advanced mode speech-to-text", () => {
  it("tries the chosen model first", async () => {
    const f = vi.fn(async () => ok("hi"));
    await post(wav(), f, undefined, {}, "?model=openai%2Fwhisper-1");
    expect(await sentModel(f)).toBe("openai/whisper-1");
  });
  it("falls back to the default models when the chosen one fails", async () => {
    const f = vi.fn(async () => ok("hi"));
    f.mockImplementationOnce(async () => new Response("{}", { status: 500 }));
    const r = await post(wav(), f, undefined, {}, "?model=openai%2Fwhisper-1");
    expect(await r.json()).toEqual({ text: "hi" });
    expect(await sentModel(f, 1)).toBe("microsoft/mai-transcribe-2.5");
  });
  it("ignores a model value that is not an OpenRouter id", async () => {
    const f = vi.fn(async () => ok("hi"));
    await post(wav(), f, undefined, {}, "?model=not%20a%20model");
    expect(await sentModel(f)).toBe("microsoft/mai-transcribe-2.5");
  });
});
