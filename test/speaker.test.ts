import { describe, expect, it, vi } from "vitest";
// @ts-ignore plain JS module served to the browser
import { createSpeaker, langCode } from "../public/speak.js";

function fakeAudio() {
  const a: any = { play: vi.fn(async () => {}), pause: vi.fn(), onended: null, onerror: null };
  return a;
}
function fakeSynth(voices: { lang: string; name: string }[] = []) {
  return { speak: vi.fn(), cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), getVoices: () => voices };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

function setup(fetchImpl: () => Promise<Response>, voices?: { lang: string; name: string }[]) {
  const audio = fakeAudio();
  const synth = fakeSynth(voices);
  const states: [string, string][] = [];
  const speaker = createSpeaker({
    fetchFn: vi.fn(fetchImpl),
    makeAudio: vi.fn(() => audio),
    toUrl: () => "blob:x",
    synth,
    makeUtterance: (text: string) => ({ text, lang: "", voice: null, onend: null, onerror: null }),
    onState: (owner: string, state: string) => states.push([owner, state]),
  });
  return { speaker, audio, synth, states };
}

describe("langCode", () => {
  it("maps app language names to BCP-47 codes", () => {
    expect(langCode("Russian")).toBe("ru-RU");
    expect(langCode("Ukrainian")).toBe("uk-UA");
    expect(langCode("Bulgarian")).toBe("bg-BG");
    expect(langCode("auto")).toBeUndefined();
  });
});

describe("createSpeaker", () => {
  it("plays the server audio and reports loading then playing", async () => {
    const { speaker, audio, states } = setup(async () => new Response(new Blob([new Uint8Array(2000)]), { status: 200 }));
    await speaker.speak("Привет", "Russian", "output");
    expect(audio.play).toHaveBeenCalled();
    expect(states).toEqual([["output", "loading"], ["output", "playing"]]);
    audio.onended();
    expect(states.at(-1)).toEqual(["output", "idle"]);
  });

  it("falls back to the browser voice when the server fails", async () => {
    const { speaker, synth, audio } = setup(async () => new Response("{}", { status: 502 }), [
      { lang: "ru-RU", name: "Microsoft Irina" },
      { lang: "ru-RU", name: "Microsoft Svetlana Online (Natural)" },
    ]);
    speaker.setRate(0.75);
    await speaker.speak("Привет", "Russian", "source");
    expect(audio.play).not.toHaveBeenCalled();
    const utterance = synth.speak.mock.calls[0][0];
    expect(utterance.lang).toBe("ru-RU");
    expect(utterance.voice.name).toBe("Microsoft Svetlana Online (Natural)");
    expect(utterance.rate).toBe(0.75);
  });

  it("falls back to the browser voice on a network error", async () => {
    const { speaker, synth } = setup(async () => { throw new TypeError("offline"); });
    await speaker.speak("Hi", "English", "source");
    expect(synth.speak).toHaveBeenCalled();
  });

  it("stop pauses the audio, cancels the browser voice and reports idle", async () => {
    const { speaker, audio, synth, states } = setup(async () => new Response(new Blob([new Uint8Array(2000)]), { status: 200 }));
    await speaker.speak("Hi", "English", "output");
    speaker.stop();
    expect(audio.pause).toHaveBeenCalled();
    expect(synth.cancel).toHaveBeenCalled();
    expect(states.at(-1)).toEqual(["output", "idle"]);
  });

  it("a new speak stops the previous one", async () => {
    const { speaker, audio, states } = setup(async () => new Response(new Blob([new Uint8Array(2000)]), { status: 200 }));
    await speaker.speak("one", "English", "source");
    await speaker.speak("two", "English", "output");
    expect(audio.pause).toHaveBeenCalled();
    expect(states).toContainEqual(["source", "idle"]);
    expect(states.at(-1)).toEqual(["output", "playing"]);
  });

  it("ignores a server answer that arrives after stop", async () => {
    let resolve!: (r: Response) => void;
    const { speaker, audio } = setup(() => new Promise((r) => (resolve = r)));
    const p = speaker.speak("Hi", "English", "output");
    speaker.stop();
    resolve(new Response(new Blob([new Uint8Array(2000)]), { status: 200 }));
    await p;
    await tick();
    expect(audio.play).not.toHaveBeenCalled();
  });
});

describe("createSpeaker without a browser voice", () => {
  it("returns to idle when the server fails and there is no speechSynthesis", async () => {
    const states: string[] = [];
    const speaker = createSpeaker({
      fetchFn: async () => new Response("{}", { status: 502 }),
      makeAudio: () => ({}), toUrl: () => "", synth: undefined, makeUtterance: () => ({}),
      onState: (_o: string, s: string) => states.push(s),
    });
    await speaker.speak("hi", "English", "output");
    expect(states).toEqual(["loading", "idle"]);
  });

  it("revokes the audio URL when playback ends", async () => {
    const revokeUrl = vi.fn();
    const audio: any = { play: async () => {}, pause: () => {} };
    const speaker = createSpeaker({
      fetchFn: async () => new Response(new Blob([new Uint8Array(2000)]), { status: 200 }),
      makeAudio: () => audio, toUrl: () => "blob:1", revokeUrl, synth: { cancel() {} }, makeUtterance: () => ({}),
      onState: () => {},
    });
    await speaker.speak("hi", "English", "output");
    audio.onended();
    expect(revokeUrl).toHaveBeenCalledWith("blob:1");
  });
});

describe("speak request body", () => {
  it("sends the text, the voice and the language, so the server can use that language's clip", async () => {
    const fetchFn = vi.fn(async () => new Response(new Blob([new Uint8Array(2000)]), { status: 200 }));
    const speaker = createSpeaker({
      fetchFn, makeAudio: () => ({ play: async () => {}, pause() {} }), toUrl: () => "", synth: { cancel() {} },
      makeUtterance: () => ({}), onState: () => {},
    });
    await speaker.speak("Привіт", "Ukrainian", "output", "male");
    expect(JSON.parse((fetchFn.mock.calls[0] as any)[1].body)).toEqual({ text: "Привіт", voice: "male", language: "Ukrainian" });
  });

  it("replays the first take of the same text, voice and language without a new request", async () => {
    const fetchFn = vi.fn(async () => new Response(new Blob([new Uint8Array(2000)]), { status: 200 }));
    const speaker = createSpeaker({
      fetchFn, makeAudio: () => ({ play: async () => {}, pause() {} }), toUrl: () => "", synth: { cancel() {} },
      makeUtterance: () => ({}), onState: () => {},
    });
    await speaker.speak("Привет", "Russian", "output", "female");
    await speaker.speak("Привет", "Russian", "output", "female");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await speaker.speak("Привет", "Russian", "output", "male");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("changes the current playback speed and reuses the same audio at a new speed", async () => {
    const fetchFn = vi.fn(async () => new Response(new Blob([new Uint8Array(2000)]), { status: 200 }));
    const audio = fakeAudio();
    const speaker = createSpeaker({
      fetchFn, makeAudio: () => audio, toUrl: () => "", synth: { cancel() {} },
      makeUtterance: () => ({}), onState: () => {},
    });
    speaker.setRate(1.25);
    await speaker.speak("Hi", "English", "output", "female");
    expect(audio.playbackRate).toBe(1.25);
    speaker.setRate(1.5);
    expect(audio.playbackRate).toBe(1.5);
    expect(audio.play).toHaveBeenCalledOnce();
    await speaker.speak("Hi", "English", "convo", "female");
    expect(audio.playbackRate).toBe(1.5);
    expect(fetchFn).toHaveBeenCalledOnce();
  });

  it("lets the server pick the voice when none is chosen", async () => {
    const fetchFn = vi.fn(async () => new Response(new Blob([new Uint8Array(2000)]), { status: 200 }));
    const speaker = createSpeaker({
      fetchFn, makeAudio: () => ({ play: async () => {}, pause() {} }), toUrl: () => "", synth: { cancel() {} },
      makeUtterance: () => ({}), onState: () => {},
    });
    await speaker.speak("Hi", undefined, "source");
    expect(JSON.parse((fetchFn.mock.calls[0] as any)[1].body)).toEqual({ text: "Hi" });
  });
});

describe("pause and resume", () => {
  const ok = async () => new Response(new Blob([new Uint8Array(2000)]), { status: 200 });

  it("pause keeps the audio and resume plays it without a new request", async () => {
    const { speaker, audio, states } = setup(ok);
    await speaker.speak("Hello", "English (US)", "output");
    speaker.pause();
    expect(audio.pause).toHaveBeenCalled();
    expect(states.at(-1)).toEqual(["output", "paused"]);
    expect(speaker.isPaused("output", "Hello")).toBe(true);
    await speaker.resume();
    expect(states.at(-1)).toEqual(["output", "playing"]);
    expect(audio.play).toHaveBeenCalledTimes(2);
  });

  it("does not fetch again on resume", async () => {
    const fetchFn = vi.fn(ok);
    const audio = fakeAudio();
    const speaker = createSpeaker({ fetchFn, makeAudio: () => audio, toUrl: () => "blob:x", synth: fakeSynth(), makeUtterance: () => ({}), onState: () => {} });
    await speaker.speak("Hello", "English (US)", "output");
    speaker.pause();
    await speaker.resume();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("pauses and resumes the browser voice", async () => {
    const { speaker, synth, states } = setup(async () => new Response("{}", { status: 502 }));
    await speaker.speak("Hello", "English (US)", "source");
    speaker.pause();
    expect(synth.pause).toHaveBeenCalled();
    expect(states.at(-1)).toEqual(["source", "paused"]);
    await speaker.resume();
    expect(synth.resume).toHaveBeenCalled();
    expect(states.at(-1)).toEqual(["source", "playing"]);
  });

  it("isPaused is false for other text or another owner", async () => {
    const { speaker } = setup(ok);
    await speaker.speak("Hello", "English (US)", "output");
    speaker.pause();
    expect(speaker.isPaused("output", "Hello there")).toBe(false);
    expect(speaker.isPaused("source", "Hello")).toBe(false);
  });

  it("speak while paused starts over", async () => {
    const { speaker, states } = setup(ok);
    await speaker.speak("Hello", "English (US)", "output");
    speaker.pause();
    states.length = 0;
    await speaker.speak("Bye", "English (US)", "output");
    expect(states).toEqual([["output", "idle"], ["output", "loading"], ["output", "playing"]]);
  });
});

describe("advanced mode speech fields", () => {
  it("adds extraBody() to the request and keeps takes apart per model", async () => {
    const fetchFn = vi.fn(async () => new Response(new Blob([new Uint8Array(2000)]), { status: 200 }));
    let extra: Record<string, string> = { model: "g/tts", modelVoice: "Kore" };
    const speaker = createSpeaker({ fetchFn, makeAudio: () => fakeAudio(), toUrl: () => "blob:x", synth: fakeSynth(), makeUtterance: () => ({}), onState: () => {}, extraBody: () => extra });
    await speaker.speak("Hello", "English (US)", "output", "female");
    expect(JSON.parse((fetchFn.mock.calls[0] as any)[1].body)).toMatchObject({ text: "Hello", model: "g/tts", modelVoice: "Kore" });
    extra = {};
    await speaker.speak("Hello", "English (US)", "output", "female");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});

describe("resume only the same speech", () => {
  it("isPaused is false when the language or the voice changed", async () => {
    const { speaker } = setup(async () => new Response(new Blob([new Uint8Array(2000)]), { status: 200 }));
    await speaker.speak("Hello", "English (US)", "output", "female");
    speaker.pause();
    expect(speaker.isPaused("output", "Hello", "English (US)", "female")).toBe(true);
    expect(speaker.isPaused("output", "Hello", "English (UK)", "female")).toBe(false);
    expect(speaker.isPaused("output", "Hello", "English (US)", "male")).toBe(false);
  });
});
