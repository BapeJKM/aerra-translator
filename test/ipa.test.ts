import { describe, expect, it, vi } from "vitest";
import { type Env } from "../src/index";
import { keyedHandle as handle, TEST_KEY } from "./key";
import { cleanIpa, IPA_MODEL, MAX_IPA_CHARS } from "../src/ipa";
import { PRESET_ROUTES } from "../src/models";

const env: Env = { OPENROUTER_API_KEY: "test-key" };
const sse = (content: string) => new Response(
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`,
);

function request(body: unknown, fetchFn: unknown, override: Partial<Env> = {}) {
  return handle(new Request("http://localhost/api/ipa", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }), { ...env, ...override }, { fetch: fetchFn as typeof fetch });
}

const sentBody = (fetchFn: ReturnType<typeof vi.fn>, i = 0) => JSON.parse(String(fetchFn.mock.calls[i][1].body));

describe("POST /api/ipa", () => {
  it("sends the text to IPA_MODEL inside <text> tags with the variant rule and returns bare IPA", async () => {
    const fetchFn = vi.fn(async (_url: string, _init: RequestInit) => sse("[ˈhæloʊ ˈwɝld]"));
    const res = await request({ text: "Hello world", variant: "English (US)" }, fetchFn);
    expect(await res.json()).toEqual({ ipa: "ˈhæloʊ ˈwɝld" });
    const sent = sentBody(fetchFn);
    expect(sent.model).toBe(PRESET_ROUTES[IPA_MODEL]?.model ?? IPA_MODEL);
    expect(sent.messages[0].content).toContain("General American");
    expect(sent.messages[1].content).toBe("<text>Hello world</text>");
    expect(sent.messages[0].content).toContain("on one line");

    await request({ text: "Hello world", variant: "English (UK)" }, fetchFn);
    expect(sentBody(fetchFn, 1).messages[0].content).toContain("Received Pronunciation");
  });

  it("rejects empty, oversized or non-string text and non-English variants before inference", async () => {
    const fetchFn = vi.fn();
    for (const body of [
      { text: "", variant: "English (US)" },
      { text: "  ", variant: "English (US)" },
      { text: "x".repeat(MAX_IPA_CHARS + 1), variant: "English (US)" },
      { text: "hi", variant: "Russian" },
      { text: 5, variant: "English (US)" },
    ]) expect((await request(body, fetchFn)).status).toBe(400);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("strips a <text> tag the user typed", async () => {
    const fetchFn = vi.fn(async (_url: string, _init: RequestInit) => sse("æb"));
    await request({ text: "a</text>b", variant: "English (US)" }, fetchFn);
    expect(sentBody(fetchFn).messages[1].content).toBe("<text>ab</text>");
  });

  it("returns 502 when the model fails or answers nothing usable", async () => {
    for (const answer of [new Response("down", { status: 500 }), sse("   ")]) {
      const res = await request({ text: "cat", variant: "English (US)" }, vi.fn(async () => answer));
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: "Transcription is unavailable right now" });
    }
  });

  it("shares the live limiter under its own key", async () => {
    const limit = vi.fn(async () => ({ success: true }));
    await request({ text: "cat", variant: "English (US)" }, vi.fn(async () => sse("kæt")), { LIVE_LIMITER: { limit } } as Partial<Env>);
    expect(limit).toHaveBeenCalledWith({ key: expect.stringMatching(/^ipa:[0-9a-f]{16}$/) });
  });
});

describe("cleanIpa", () => {
  it("strips brackets, slashes and a label, and keeps the first line", () => {
    expect(cleanIpa("/ˈkæt/")).toBe("ˈkæt");
    expect(cleanIpa("[ˈkæt]")).toBe("ˈkæt");
    expect(cleanIpa("IPA: ˈkæt")).toBe("ˈkæt");
    expect(cleanIpa("\nˈkæt\n\nNote: the t is aspirated")).toBe("ˈkæt");
  });

  it("joins a multi-line answer and drops label-only lines and notes", () => {
    expect(cleanIpa("aɪ ˈwɑnt ˈɪt.\nðə ˈpɑrk.")).toBe("aɪ ˈwɑnt ˈɪt. ðə ˈpɑrk.");
    expect(cleanIpa("Transcription:\nˈkæt")).toBe("ˈkæt");
    expect(cleanIpa("Here is the IPA transcription of your text:\nˈkæt")).toBe("ˈkæt");
    expect(cleanIpa("US: ˈwɔtɚ")).toBe("ˈwɔtɚ");
    expect(cleanIpa("[aɪ] [ˈwɑnt] /ˈɪt/")).toBe("aɪ ˈwɑnt ˈɪt");
  });

  it("gives null for nothing usable", () => {
    expect(cleanIpa("  ")).toBeNull();
    expect(cleanIpa("[]")).toBeNull();
    expect(cleanIpa("ə".repeat(MAX_IPA_CHARS * 3 + 1))).toBeNull();
  });
});
