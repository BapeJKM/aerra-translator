import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module served to the browser
import { KEY, LIVE_PAUSE_DEFAULT, LIVE_PAUSE_MAX, LIVE_PAUSE_MIN, loadSettings, saveSettings } from "../public/settings.js";

const config = {
  voices: [{ id: "female", label: "Female" }, { id: "male", label: "Male" }],
  defaultModel: "@preset/gpt-sol-latest",
  languages: ["Russian", "English (US)", "English (UK)", "Ukrainian", "Bulgarian", "German"],
  pinned: ["Russian", "English (US)"],
  models: [
    { id: "@preset/gpt-sol-latest", efforts: ["minimal", "low"], recommended: "minimal" },
    { id: "@preset/gpt-luna", efforts: ["none", "low"], recommended: "none" },
  ],
};

function memoryStorage(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(KEY, initial);
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    raw: () => data.get(KEY),
  };
}

const defaults = {
  voice: "female",
  speechRate: 1,
  livePauseMs: 800,
  historyKeep: "week",
  advanced: false,
  customText: "",
  customStt: "",
  customTts: "",
  customTtsVoice: "",
  customTtsFormat: "",
  ipa: true,
  live: { "@preset/gpt-sol-latest": true, "@preset/gpt-luna": true, custom: true },
  style: "normal",
  formality: "auto",
  convoA: "Russian",
  convoB: "English (US)",
  convoSpeak: true,
  convoVoiceA: "female",
  convoVoiceB: "female",
  enterSends: false,
  prevTarget: null,
  theme: "system",
  source: "auto",
  autoSource: true,
  target: "Russian",
  model: "@preset/gpt-sol-latest",
  effort: { "@preset/gpt-sol-latest": "minimal", "@preset/gpt-luna": "none" },
  pinned: ["Russian", "English (US)"],
};

describe("speech rate", () => {
  it("round-trips the shared playback speed and defaults invalid values to normal", () => {
    const storage = memoryStorage();
    saveSettings(storage, { ...defaults, speechRate: 0.5 });
    expect(loadSettings(storage, config).speechRate).toBe(0.5);
    expect(loadSettings(memoryStorage(JSON.stringify({ speechRate: 3 })), config).speechRate).toBe(1);
  });
});

describe("IPA switch", () => {
  it("is on by default, keeps a saved off and ignores a non-boolean", () => {
    expect(loadSettings(memoryStorage(), config).ipa).toBe(true);
    const storage = memoryStorage();
    saveSettings(storage, { ...defaults, ipa: false });
    expect(loadSettings(storage, config).ipa).toBe(false);
    expect(loadSettings(memoryStorage(JSON.stringify({ ipa: "no" })), config).ipa).toBe(true);
  });
});

describe("form of address", () => {
  it("is Auto by default, keeps a saved choice and drops an unknown one", () => {
    expect(loadSettings(memoryStorage(), config).formality).toBe("auto");
    const storage = memoryStorage();
    saveSettings(storage, { ...defaults, formality: "formal" });
    expect(loadSettings(storage, config).formality).toBe("formal");
    expect(loadSettings(memoryStorage(JSON.stringify({ formality: "posh" })), config).formality).toBe("auto");
  });
});

describe("send key", () => {
  it("is Ctrl+Enter by default and keeps a saved Enter choice", () => {
    expect(loadSettings(memoryStorage(), config).enterSends).toBe(false);
    expect(loadSettings(memoryStorage(JSON.stringify({ enterSends: true })), config).enterSends).toBe(true);
    expect(loadSettings(memoryStorage(JSON.stringify({ enterSends: "yes" })), config).enterSends).toBe(false);
  });
});

describe("pinned languages", () => {
  const load = (pinned: unknown) => loadSettings(memoryStorage(JSON.stringify({ pinned })), config).pinned;

  it("keeps the user's own list in its order, and an empty one", () => {
    expect(load(["German", "Ukrainian"])).toEqual(["German", "Ukrainian"]);
    expect(load([])).toEqual([]);
  });

  it("drops unknown and repeated names, and maps the old plain English", () => {
    expect(load(["German", "Klingon", "German", "English"])).toEqual(["German", "English (US)"]);
  });

  it("falls back to the server's pins when nothing usable was saved", () => {
    expect(load("Russian")).toEqual(["Russian", "English (US)"]);
    expect(load(undefined)).toEqual(["Russian", "English (US)"]);
  });

  it("is saved with the other settings", () => {
    const storage = memoryStorage();
    saveSettings(storage, { ...defaults, pinned: ["German"] });
    expect(JSON.parse(storage.raw()!).pinned).toEqual(["German"]);
  });
});

describe("loadSettings", () => {
  it("returns defaults when storage is empty", () => {
    expect(loadSettings(memoryStorage(), config)).toEqual(defaults);
  });

  it("returns defaults when storage holds corrupt JSON", () => {
    expect(loadSettings(memoryStorage("{oops"), config)).toEqual(defaults);
  });

  it("replaces a saved model that is no longer in config with the default", () => {
    const s = loadSettings(memoryStorage(JSON.stringify({ model: "old/model" })), config);
    expect(s.model).toBe("@preset/gpt-sol-latest");
  });

  it("replaces saved languages that are no longer in config with the defaults", () => {
    const s = loadSettings(memoryStorage(JSON.stringify({ source: "Klingon", target: "Elvish" })), config);
    expect(s.source).toBe("auto");
    expect(s.target).toBe("Russian");
  });

  it("moves plain English saved before the US/UK split to US English", () => {
    const s = loadSettings(memoryStorage(JSON.stringify({ source: "English", target: "English" })), config);
    expect(s.source).toBe("English (US)");
    expect(s.target).toBe("English (US)");
  });

  it("replaces a saved effort the model does not allow with its recommended", () => {
    const s = loadSettings(memoryStorage(JSON.stringify({ effort: { "@preset/gpt-luna": "high" } })), config);
    expect(s.effort["@preset/gpt-luna"]).toBe("none");
  });

  it("remembers live translation per model", () => {
    const saved = { live: { "@preset/gpt-sol-latest": false, "@preset/gpt-luna": true } };
    expect(loadSettings(memoryStorage(JSON.stringify(saved)), config).live).toEqual({ custom: true, ...saved.live });
  });

  it("starts live off for a model that offers only the Translate button", () => {
    const withTerra = { ...config, models: [...config.models, { id: "~openai/gpt-terra-latest", efforts: ["none"], recommended: "none", live: false }] };
    expect(loadSettings(memoryStorage(), withTerra).live["~openai/gpt-terra-latest"]).toBe(false);
  });

  it("applies an old single live switch to the models that offer live", () => {
    const withTerra = { ...config, models: [...config.models, { id: "~openai/gpt-terra-latest", efforts: ["none"], recommended: "none", live: false }] };
    const s = loadSettings(memoryStorage(JSON.stringify({ live: false })), withTerra);
    expect(s.live).toEqual({ "@preset/gpt-sol-latest": false, "@preset/gpt-luna": false, "~openai/gpt-terra-latest": false, custom: true });
  });

  it("keeps the default when a saved live value is not a boolean", () => {
    expect(loadSettings(memoryStorage(JSON.stringify({ live: { "@preset/gpt-luna": "no" } })), config).live["@preset/gpt-luna"]).toBe(true);
  });

  it("keeps auto-detect on with the language it found, and off for a language chosen by hand", () => {
    const found = loadSettings(memoryStorage(JSON.stringify({ source: "German", autoSource: true })), config);
    expect([found.source, found.autoSource]).toEqual(["German", true]);
    const byHand = loadSettings(memoryStorage(JSON.stringify({ source: "German", autoSource: false })), config);
    expect(byHand.autoSource).toBe(false);
    // Saved before the flag existed: a language there was chosen by hand.
    expect(loadSettings(memoryStorage(JSON.stringify({ source: "German" })), config).autoSource).toBe(false);
  });

  it("keeps a saved previous target only when it is a known language", () => {
    expect(loadSettings(memoryStorage(JSON.stringify({ prevTarget: "German" })), config).prevTarget).toBe("German");
    expect(loadSettings(memoryStorage(JSON.stringify({ prevTarget: "Klingon" })), config).prevTarget).toBeNull();
  });

  it("keeps a saved voice preset and replaces an unknown one with default", () => {
    expect(loadSettings(memoryStorage(JSON.stringify({ voice: "male" })), config).voice).toBe("male");
    expect(loadSettings(memoryStorage(JSON.stringify({ voice: "ua-girl" })), config).voice).toBe("female");
  });

  it("replaces an unknown theme with system", () => {
    expect(loadSettings(memoryStorage(JSON.stringify({ theme: "neon" })), config).theme).toBe("system");
  });
});

describe("saveSettings", () => {
  it("round-trips saved settings and never stores text", () => {
    const storage = memoryStorage();
    const s = { ...defaults, theme: "dark", source: "English (UK)", target: "German", model: "@preset/gpt-luna", text: "secret" };
    saveSettings(storage, s);
    expect(JSON.parse(storage.raw()!)).not.toHaveProperty("text");
    expect(loadSettings(storage, config)).toEqual({ ...defaults, theme: "dark", source: "English (UK)", target: "German", model: "@preset/gpt-luna" });
  });
});

describe("translation style", () => {
  it("keeps a saved style and drops an unknown one", () => {
    expect(loadSettings(memoryStorage(JSON.stringify({ style: "raw" })), config).style).toBe("raw");
    expect(loadSettings(memoryStorage(JSON.stringify({ style: "pirate" })), config).style).toBe("normal");
  });

  it("turns the old Chat switch into the chat style", () => {
    expect(loadSettings(memoryStorage(JSON.stringify({ chat: true })), config).style).toBe("chat");
  });
});

describe("Live delay", () => {
  const load = (saved: unknown) => loadSettings(memoryStorage(JSON.stringify(saved)), config).livePauseMs;
  it("defaults to 0.8 s inside a 0.2-4 s range", () => {
    expect([LIVE_PAUSE_MIN, LIVE_PAUSE_DEFAULT, LIVE_PAUSE_MAX]).toEqual([200, 800, 4000]);
    expect(load({})).toBe(800);
  });
  it("keeps a saved value in range and drops one outside it", () => {
    expect(load({ livePauseMs: 1500 })).toBe(1500);
    expect(load({ livePauseMs: 50 })).toBe(800);
    expect(load({ livePauseMs: 9000 })).toBe(800);
    expect(load({ livePauseMs: "x" })).toBe(800);
  });
  it("is saved", () => {
    const storage = memoryStorage();
    saveSettings(storage, { ...defaults, livePauseMs: 2000 });
    expect(JSON.parse(storage.raw()!).livePauseMs).toBe(2000);
  });
});

describe("history auto-cleanup", () => {
  const load = (saved: unknown) => loadSettings(memoryStorage(JSON.stringify(saved)), config).historyKeep;
  it("keeps a week by default and a saved valid choice", () => {
    expect(load({})).toBe("week");
    expect(load({ historyKeep: "off" })).toBe("off");
    expect(load({ historyKeep: "month" })).toBe("month");
  });
  it("drops an unknown choice", () => {
    expect(load({ historyKeep: "year" })).toBe("week");
  });
});

describe("advanced mode settings", () => {
  const load = (saved: unknown) => loadSettings(memoryStorage(JSON.stringify(saved)), config);
  it("is off with no custom models by default", () => {
    const s = load({});
    expect([s.advanced, s.customText, s.customStt, s.customTts, s.customTtsVoice, s.customTtsFormat]).toEqual([false, "", "", "", "", ""]);
  });
  it("keeps valid saved choices", () => {
    const s = load({ advanced: true, customText: "meta-llama/llama-5:free", customStt: "openai/whisper-1", customTts: "google/gemini-tts", customTtsVoice: "Kore", customTtsFormat: "wav" });
    expect([s.advanced, s.customText, s.customStt, s.customTts, s.customTtsVoice, s.customTtsFormat]).toEqual([true, "meta-llama/llama-5:free", "openai/whisper-1", "google/gemini-tts", "Kore", "wav"]);
  });
  it("drops ids that are not OpenRouter ids and unknown formats", () => {
    const s = load({ advanced: "yes", customText: "bad id", customTtsFormat: "pcm" });
    expect([s.advanced, s.customText, s.customTtsFormat]).toEqual([false, "", ""]);
  });
  it("remembers Live for custom models under one key", () => {
    expect(load({ live: { custom: true } }).live.custom).toBe(true);
    expect(load({}).live.custom).toBe(true);
  });
});
