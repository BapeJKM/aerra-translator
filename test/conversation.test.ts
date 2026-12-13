import { describe, expect, it, vi } from "vitest";
// @ts-ignore plain JS module served to the browser
import { createConversation, joinPhrases } from "../public/conversation.js";

const tick = () => new Promise((r) => setTimeout(r, 0));

function setup(over: Record<string, unknown> = {}) {
  let onPhrase: (wav: unknown) => void = () => {};
  const recorder = {
    start: vi.fn(async (phrase: (wav: unknown) => void) => { onPhrase = phrase; }),
    stop: vi.fn(() => "last-wav"),
    cancel: vi.fn(),
  };
  const turns: any[] = [];
  const states: any[] = [];
  const deps = {
    recorder,
    transcribe: vi.fn(async (wav: string, lang: string) => (wav === "last-wav" ? "второй" : "первый") + ` (${lang})`),
    translate: vi.fn(async (text: string, from: string, to: string) => `${text} -> ${to}`),
    speak: vi.fn(),
    stopSpeech: vi.fn(),
    languages: () => ({ a: "Russian", b: "English (US)" }),
    onTurn: (t: any) => turns.push({ ...t }),
    onState: vi.fn((side: string, state: string, note: string) => states.push({ side, state, note })),
    ...over,
  };
  const convo = createConversation(deps);
  return { convo, deps, recorder, turns, states, phrase: (w: unknown) => onPhrase(w) };
}

describe("joinPhrases", () => {
  it("joins phrases in spoken order and skips empty ones", () => {
    expect(joinPhrases(new Map([[2, "c"], [0, "a "], [1, ""], [3, "d"]]))).toBe("a c d");
  });
});

describe("conversation turn", () => {
  it("shows the dictation wave while listening and recognizing, then hides it during translation", async () => {
    let finishRecognition!: (text: string) => void;
    let finishTranslation!: (text: string) => void;
    const { convo, deps, phrase } = setup({
      transcribe: () => new Promise<string>((resolve) => { finishRecognition = resolve; }),
      translate: () => new Promise<string>((resolve) => { finishTranslation = resolve; }),
    });
    await convo.press("a");
    expect(deps.onState).toHaveBeenLastCalledWith("a", "listening", "Listening… tap again when done", true);

    phrase("first-wav");
    expect(deps.onState).toHaveBeenLastCalledWith("a", "listening", "Recognizing speech…", true);
    finishRecognition("First phrase");
    await tick();
    expect(deps.onState).toHaveBeenLastCalledWith("a", "listening", "Listening… tap again when done", true);

    await convo.press("a");
    expect(deps.onState).toHaveBeenLastCalledWith("a", "busy", "Recognizing speech…", true);
    finishRecognition("Last phrase");
    await tick();
    expect(deps.onState).toHaveBeenLastCalledWith("a", "busy", "Translating…", false);

    finishTranslation("Translation");
    await tick();
    expect(deps.onState).toHaveBeenLastCalledWith("a", "idle", "", false);
  });

  it("transcribes in the speaker's language, translates to the other side and speaks it", async () => {
    const { convo, deps, turns, phrase } = setup();
    await convo.press("a");
    phrase("wav-1");
    await convo.press("a"); // tap again: stop
    await tick(); await tick(); await tick();
    expect(deps.transcribe).toHaveBeenCalledWith("wav-1", "Russian");
    expect(deps.translate).toHaveBeenCalledWith("первый (Russian) второй (Russian)", "Russian", "English (US)");
    expect(turns.at(-1).translation).toBe("первый (Russian) второй (Russian) -> English (US)");
    expect(deps.speak).toHaveBeenCalledWith("первый (Russian) второй (Russian) -> English (US)", "English (US)");
    expect(convo.isBusy()).toBe(false);
  });

  it("uses the second language for side b", async () => {
    const { convo, deps } = setup();
    await convo.press("b");
    await convo.press("b");
    await tick(); await tick(); await tick();
    expect(deps.transcribe).toHaveBeenCalledWith("last-wav", "English (US)");
    expect(deps.speak).toHaveBeenCalledWith(expect.any(String), "Russian");
  });

  it("ignores the other side while one side is talking", async () => {
    const { convo, recorder } = setup();
    await convo.press("a");
    await convo.press("b");
    expect(recorder.start).toHaveBeenCalledTimes(1);
  });

  it("says no speech was heard and translates nothing for silence", async () => {
    const { convo, deps, states } = setup({ transcribe: vi.fn(async () => "") });
    await convo.press("a");
    await convo.press("a");
    await tick(); await tick();
    expect(deps.translate).not.toHaveBeenCalled();
    expect(states.at(-1)).toEqual({ side: "a", state: "idle", note: "No speech heard" });
  });

  it("shows a translation error and speaks nothing", async () => {
    const { convo, deps, turns } = setup({ translate: vi.fn(async () => { throw new Error("The model is busy"); }) });
    await convo.press("a");
    await convo.press("a");
    await tick(); await tick(); await tick();
    expect(turns.at(-1).error).toBe("The model is busy");
    expect(deps.speak).not.toHaveBeenCalled();
  });

  it("reports a blocked microphone", async () => {
    const err = Object.assign(new Error("no"), { name: "NotAllowedError" });
    const { convo, states } = setup({ recorder: { start: vi.fn(async () => { throw err; }), stop: vi.fn(), cancel: vi.fn() } });
    await convo.press("a");
    expect(states.at(-1).note).toBe("Microphone access is blocked");
    expect(convo.isBusy()).toBe(false);
  });

  it("cancel drops a turn in progress", async () => {
    const { convo, deps, recorder } = setup();
    await convo.press("a");
    convo.cancel();
    expect(recorder.cancel).toHaveBeenCalled();
    expect(convo.isBusy()).toBe(false);
    expect(deps.translate).not.toHaveBeenCalled();
  });
});
