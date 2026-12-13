import { describe, expect, it, vi } from "vitest";
// @ts-ignore plain JS module of the extension
import { ApiError, createApi, DEFAULT_SERVER } from "./api.js";

const KEY = "sk-or-v1-" + "c".repeat(64);
const settings = (over: Record<string, string> = {}) => async () => ({ server: DEFAULT_SERVER, apiKey: KEY, target: "English (US)", style: "normal", ...over });
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

describe("extension API client", () => {
  it("translates through /api/v1/translate with the Bearer key", async () => {
    const fetch = vi.fn(async () => ok({ translation: "Hello", model: "Terra" }));
    const api = createApi({ fetch, getSettings: settings({ style: "chat" }) });
    expect(await api.translate("Привет")).toEqual({ translation: "Hello", model: "Terra" });
    const [url, init] = fetch.mock.calls[0] as any;
    expect(url).toBe("https://translate.aerra.io/api/v1/translate");
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(init.body)).toEqual({ text: "Привет", target: "English (US)", style: "chat" });
  });

  it("uses another server without a trailing slash and a target given per call", async () => {
    const fetch = vi.fn(async () => ok({ translation: "x" }));
    const api = createApi({ fetch, getSettings: settings({ server: "https://my.example/" }) });
    await api.translate("hi", { target: "German" });
    const [url, init] = fetch.mock.calls[0] as any;
    expect(url).toBe("https://my.example/api/v1/translate");
    expect(JSON.parse(init.body).target).toBe("German");
  });

  it("refuses without a key and makes no request", async () => {
    const fetch = vi.fn();
    const api = createApi({ fetch, getSettings: settings({ apiKey: "" }) });
    await expect(api.translate("hi")).rejects.toMatchObject({ code: "key_required", status: 401 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("turns a refusal into an ApiError with the server's message", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ error: "Too many requests in a minute. Wait a moment." }), { status: 429 }));
    const api = createApi({ fetch, getSettings: settings() });
    const err = await api.translate("hi").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 429, message: "Too many requests in a minute. Wait a moment." });
  });

  it("reports a network failure", async () => {
    const api = createApi({ fetch: vi.fn(async () => { throw new TypeError("offline"); }), getSettings: settings() });
    await expect(api.translate("hi")).rejects.toMatchObject({ status: 0 });
  });

  it("asks the dictionary, IPA and speech routes", async () => {
    const fetch = vi.fn(async () => ok({}));
    const api = createApi({ fetch, getSettings: settings() });
    await api.dictionary("bank");
    await api.ipa("thoroughly", "English (UK)");
    expect(JSON.parse((fetch.mock.calls[0] as any)[1].body)).toEqual({ term: "bank", target: "English (US)" });
    expect(JSON.parse((fetch.mock.calls[1] as any)[1].body)).toEqual({ text: "thoroughly", variant: "English (UK)" });
    fetch.mockImplementationOnce(async () => new Response(new Uint8Array(10), { status: 200, headers: { "Content-Type": "audio/mpeg" } }));
    const blob = await api.speak("Hello", "English (US)");
    expect(blob.size).toBe(10);
  });
});

describe("model choice", () => {
  it("sends the chosen model, and none when the server default is chosen", async () => {
    const fetch = vi.fn(async () => ok({ translation: "x" }));
    await createApi({ fetch, getSettings: settings({ model: "@preset/gpt-luna" }) }).translate("hi");
    await createApi({ fetch, getSettings: settings({ model: "meta-llama/llama-5:free" }) }).translate("hi");
    await createApi({ fetch, getSettings: settings({ model: "" }) }).translate("hi");
    const bodies = fetch.mock.calls.map((c: any) => JSON.parse(c[1].body));
    expect(bodies[0].model).toBe("@preset/gpt-luna");
    expect(bodies[1].model).toBe("meta-llama/llama-5:free");
    expect("model" in bodies[2]).toBe(false);
  });
});
