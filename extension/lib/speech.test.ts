import { describe, expect, it, vi } from "vitest";
// @ts-ignore plain JS module of the extension
import { createSpeechControl } from "./speech.js";

function setup({ hasDoc = false, slowAudio = false } = {}) {
  let doc = hasDoc;
  let release: () => void = () => {};
  const store: { value: any } = { value: null };
  const sent: any[] = [];
  const deps = {
    fetchAudio: vi.fn(async () => {
      if (slowAudio) await new Promise<void>((r) => (release = r));
      return "data:audio/mpeg;base64,AAAA";
    }),
    offscreen: {
      has: async () => doc,
      create: vi.fn(async () => { doc = true; }),
      send: vi.fn(async (m: any) => { sent.push(m); return m.action === "pause" ? 4.5 : true; }),
    },
    session: { get: async () => store.value, set: async (v: any) => { store.value = v; } },
    notifyTab: vi.fn(),
  };
  return { control: createSpeechControl(deps), deps, sent, store, release: () => release(), closeDoc: () => { doc = false; } };
}

describe("extension speech", () => {
  it("plays fetched audio in the offscreen page for the tab", async () => {
    const { control, sent, store } = setup();
    await control.speak("Hello", "English (US)", 7);
    expect(sent).toEqual([{ target: "offscreen", action: "play", data: "data:audio/mpeg;base64,AAAA", at: 0, rate: 1 }]);
    expect(store.value.tab).toBe(7);
  });

  it("stop while the audio is still loading means it never plays", async () => {
    const { control, sent, release } = setup({ slowAudio: true });
    const pending = control.speak("Hello", "English (US)", 7);
    await control.stop();
    release();
    expect(await pending).toBe(false);
    expect(sent.some((m) => m.action === "play")).toBe(false);
  });

  it("resumes from the paused time after the offscreen page was closed", async () => {
    const { control, sent, deps, closeDoc } = setup();
    await control.speak("Hello", "English (US)", 7);
    await control.pause();
    closeDoc(); // Chrome closes an idle audio page after a while
    expect(await control.resume()).toBe(true);
    expect(deps.offscreen.create).toHaveBeenCalledTimes(2);
    expect(sent.at(-1)).toEqual({ target: "offscreen", action: "play", data: "data:audio/mpeg;base64,AAAA", at: 4.5, rate: 1 });
  });

  it("a restarted service worker still tells the right tab that playback ended", async () => {
    const first = setup();
    await first.control.speak("Hello", "English (US)", 9);
    const again = createSpeechControl({ ...first.deps });
    await again.ended();
    expect(first.deps.notifyTab).toHaveBeenCalledWith(9, "idle");
    expect(first.store.value).toBeNull();
  });

  it("resume with nothing saved puts the button back to Listen", async () => {
    const { control, deps } = setup();
    expect(await control.resume(3)).toBe(false);
    expect(deps.notifyTab).toHaveBeenCalledWith(3, "idle");
  });
});
