import { describe, expect, it, vi } from "vitest";
// @ts-ignore plain JS module served to the browser
import { createIpa, englishSide, ipaAvailable, ipaRequestFor } from "../public/ipa.js";

const ok = (ipa: string) => new Response(JSON.stringify({ ipa }), { status: 200, headers: { "Content-Type": "application/json" } });

describe("englishSide", () => {
  it("picks the translation when the target is English, with its variant", () => {
    expect(englishSide({ source: "Russian", detected: null, target: "English (UK)" })).toEqual({ side: "output", variant: "English (UK)" });
    expect(englishSide({ source: "English (US)", detected: null, target: "English (UK)" })).toEqual({ side: "output", variant: "English (UK)" });
  });

  it("picks the source when it is English, picked or detected", () => {
    expect(englishSide({ source: "English (US)", detected: null, target: "Russian" })).toEqual({ side: "input", variant: "English (US)" });
    expect(englishSide({ source: "auto", detected: "English", target: "Russian" })).toEqual({ side: "input", variant: "English (US)" });
    expect(englishSide({ source: "auto", detected: "English (UK)", target: "Russian" })).toEqual({ side: "input", variant: "English (UK)" });
  });

  it("gives null when neither side is English", () => {
    expect(englishSide({ source: "Russian", detected: null, target: "Bulgarian" })).toBeNull();
    expect(englishSide({ source: "auto", detected: null, target: "Bulgarian" })).toBeNull();
  });
});

describe("ipaAvailable", () => {
  it("is on when a side is English, or while auto-detect has not found the language yet", () => {
    expect(ipaAvailable({ source: "Russian", detected: null, target: "English (UK)" })).toBe(true);
    expect(ipaAvailable({ source: "English (US)", detected: null, target: "Russian" })).toBe(true);
    expect(ipaAvailable({ source: "auto", detected: null, target: "Russian" })).toBe(true);
    expect(ipaAvailable({ source: "auto", detected: "English", target: "Russian" })).toBe(true);
  });

  it("is off when neither side is English", () => {
    expect(ipaAvailable({ source: "Russian", detected: null, target: "Bulgarian" })).toBe(false);
    expect(ipaAvailable({ source: "auto", detected: "Ukrainian", target: "Russian" })).toBe(false);
  });
});

describe("ipaRequestFor", () => {
  const payload = { text: "Я хочу в парк", source: "Russian", target: "English (US)" };

  it("uses the languages that were translated, not the ones picked since", () => {
    expect(ipaRequestFor({ payload, detected: null, output: "I want to go to the park" }))
      .toEqual({ side: "output", variant: "English (US)", text: "I want to go to the park" });
    const fromEnglish = { text: "Hello there ", source: "auto", target: "Russian" };
    expect(ipaRequestFor({ payload: fromEnglish, detected: "English", output: "Привет" }))
      .toEqual({ side: "input", variant: "English (US)", text: "Hello there" });
  });

  it("gives null without a finished translation or an English side", () => {
    expect(ipaRequestFor({ payload: null, detected: null, output: "x" })).toBeNull();
    expect(ipaRequestFor({ payload: { text: "Здравей", source: "Bulgarian", target: "Russian" }, detected: null, output: "Привет" })).toBeNull();
  });
});

describe("createIpa", () => {
  it("shows only the answer for the latest text when an older one answers last", async () => {
    const states: unknown[] = [];
    let releaseFirst: (r: Response) => void = () => {};
    const f = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((r) => { releaseFirst = r; }))
      .mockImplementationOnce(async () => ok("tuː"));
    const ipa = createIpa(f, (s: unknown) => states.push(s));
    const first = ipa.show("one", "English (US)");
    await ipa.show("two", "English (US)");
    releaseFirst(ok("wʌn"));
    await first;
    expect(states).toEqual([{ text: "two", ipa: "tuː" }]);
  });

  it("serves a repeat from memory and sends the text with its variant", async () => {
    const states: unknown[] = [];
    const f = vi.fn(async () => ok("kæt"));
    const ipa = createIpa(f, (s: unknown) => states.push(s));
    await ipa.show("cat", "English (UK)");
    await ipa.show("cat", "English (UK)");
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ text: "cat", variant: "English (UK)" });
    expect(states).toEqual([{ text: "cat", ipa: "kæt" }, { text: "cat", ipa: "kæt" }]);
  });

  it("skips empty or over-long text and reports nothing to show", async () => {
    const states: unknown[] = [];
    const f = vi.fn();
    const ipa = createIpa(f, (s: unknown) => states.push(s));
    await ipa.show("  ", "English (US)");
    await ipa.show("x".repeat(601), "English (US)");
    expect(f).not.toHaveBeenCalled();
    expect(states).toEqual([null, null]);
  });

  it("reports nothing when the request fails, and clear() drops a pending answer", async () => {
    const states: unknown[] = [];
    const ipa = createIpa(vi.fn(async () => new Response("{}", { status: 502 })), (s: unknown) => states.push(s));
    await ipa.show("dog", "English (US)");
    expect(states).toEqual([null]);

    const later: unknown[] = [];
    let release: (r: Response) => void = () => {};
    const slow = createIpa(vi.fn(() => new Promise<Response>((r) => { release = r; })), (s: unknown) => later.push(s));
    const pending = slow.show("dog", "English (US)");
    slow.clear();
    release(ok("dɔɡ"));
    await pending;
    expect(later).toEqual([null]);
  });
});
