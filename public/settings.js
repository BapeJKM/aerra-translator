// User settings kept in localStorage. Never stores the text being translated.
export const KEY = "translator.settings.v1";
const THEMES = ["system", "light", "dark"];
export const STYLES = ["normal", "chat", "raw"];
import { FORMALITIES } from "./formality.js";
import { HISTORY_KEEP } from "./history.js";
export const SPEECH_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
/** Live waits this long after typing stops mid-sentence (Settings slider). Below 0.2 s it would fire on almost every key. */
export const LIVE_PAUSE_MIN = 200;
export const LIVE_PAUSE_MAX = 4000;
export const LIVE_PAUSE_DEFAULT = 800;
export const LIVE_PAUSE_STEP = 100;
/** Live is remembered under this key for every advanced-mode model (they come and go). */
export const CUSTOM_LIVE_KEY = "custom";
/** An OpenRouter model id (src/models.ts CUSTOM_MODEL_ID). */
const MODEL_ID = /^[a-z0-9][a-z0-9._-]*\/[A-Za-z0-9._:~-]{1,120}$/;
const TTS_FORMATS = ["", "mp3", "wav"];

function defaults(config) {
  const effort = {};
  for (const m of config.models) effort[m.id] = m.recommended;
  // Live is remembered per model. On by default where the model offers it (Luna); models with the
  // Translate button only (Terra, Sol) start off, also once an own key unlocks Live for them.
  const live = {};
  for (const m of config.models) live[m.id] = m.live !== false;
  live[CUSTOM_LIVE_KEY] = true;
  const voice = config.voices?.[0]?.id ?? "female";
  // Languages pinned to the top of both language lists; the user changes them with the pin in a list.
  const pinned = [...(config.pinned ?? [])];
  // enterSends: with Live off, a plain Enter translates and Shift+Enter makes a new line.
  // style: how the translation reads (the speech-bubble menu): normal, chat or raw.
  // convoA, convoB: the two languages of the Conversation screen.
  // ipa: the [ ] switch, IPA under the English side of a finished translation.
  return { voice, speechRate: 1, livePauseMs: LIVE_PAUSE_DEFAULT, historyKeep: "week", advanced: false, customText: "", customStt: "", customTts: "", customTtsVoice: "", customTtsFormat: "", ipa: true, live, style: "normal", formality: "auto", convoA: "Russian", convoB: "English (US)", convoSpeak: true, convoVoiceA: voice, convoVoiceB: voice, enterSends: false, prevTarget: null, theme: "system", source: "auto", autoSource: true, target: "Russian", model: config.defaultModel, effort, pinned };
}

const modelId = (v) => (typeof v === "string" && MODEL_ID.test(v) ? v : "");

export function loadSettings(storage, config) {
  const d = defaults(config);
  let saved = {};
  try {
    saved = JSON.parse(storage.getItem(KEY) || "{}") || {};
  } catch {
    saved = {};
  }
  // Settings saved before English was split into US and UK hold plain "English".
  const lang = (l) => (l === "English" ? "English (US)" : l);
  const hasLang = (l) => config.languages.includes(l);
  const voices = config.voices ?? [];
  const settings = {
    voice: voices.some((v) => v.id === saved.voice) ? saved.voice : d.voice,
    speechRate: SPEECH_RATES.includes(saved.speechRate) ? saved.speechRate : d.speechRate,
    livePauseMs: Number.isFinite(saved.livePauseMs) && saved.livePauseMs >= LIVE_PAUSE_MIN && saved.livePauseMs <= LIVE_PAUSE_MAX ? saved.livePauseMs : d.livePauseMs,
    historyKeep: HISTORY_KEEP.includes(saved.historyKeep) ? saved.historyKeep : d.historyKeep,
    advanced: typeof saved.advanced === "boolean" ? saved.advanced : d.advanced,
    customText: modelId(saved.customText),
    customStt: modelId(saved.customStt),
    customTts: modelId(saved.customTts),
    customTtsVoice: typeof saved.customTtsVoice === "string" && saved.customTtsVoice.length <= 80 ? saved.customTtsVoice : "",
    customTtsFormat: TTS_FORMATS.includes(saved.customTtsFormat) ? saved.customTtsFormat : "",
    ipa: typeof saved.ipa === "boolean" ? saved.ipa : d.ipa,
    live: { ...d.live },
    enterSends: typeof saved.enterSends === "boolean" ? saved.enterSends : d.enterSends,
    // Settings saved before the menu (2026-12-10) hold chat: true for the Chat style.
    convoA: hasLang(saved.convoA) ? saved.convoA : d.convoA,
    convoB: hasLang(saved.convoB) ? saved.convoB : d.convoB,
    convoSpeak: typeof saved.convoSpeak === "boolean" ? saved.convoSpeak : d.convoSpeak,
    convoVoiceA: voices.some((v) => v.id === saved.convoVoiceA) ? saved.convoVoiceA : d.convoVoiceA,
    convoVoiceB: voices.some((v) => v.id === saved.convoVoiceB) ? saved.convoVoiceB : d.convoVoiceB,
    style: STYLES.includes(saved.style) ? saved.style : saved.chat === true ? "chat" : d.style,
    formality: FORMALITIES.includes(saved.formality) ? saved.formality : d.formality,
    prevTarget: hasLang(lang(saved.prevTarget)) ? lang(saved.prevTarget) : d.prevTarget,
    theme: THEMES.includes(saved.theme) ? saved.theme : d.theme,
    source: saved.source === "auto" || hasLang(lang(saved.source)) ? lang(saved.source) : d.source,
    target: hasLang(lang(saved.target)) ? lang(saved.target) : d.target,
    // Settings saved before this flag: a chosen language was picked by hand.
    autoSource: typeof saved.autoSource === "boolean" ? saved.autoSource : !hasLang(lang(saved.source)),
    model: config.models.some((m) => m.id === saved.model) ? saved.model : d.model,
    effort: { ...d.effort },
    // A saved list keeps its order; unknown or repeated names drop out. No saved list: the defaults.
    pinned: Array.isArray(saved.pinned) ? [...new Set(saved.pinned.map(lang).filter(hasLang))] : d.pinned,
  };
  if (typeof saved.live?.[CUSTOM_LIVE_KEY] === "boolean") settings.live[CUSTOM_LIVE_KEY] = saved.live[CUSTOM_LIVE_KEY];
  for (const m of config.models) {
    if (saved.live && typeof saved.live === "object" && typeof saved.live[m.id] === "boolean") {
      settings.live[m.id] = saved.live[m.id];
    } else if (typeof saved.live === "boolean" && m.live !== false) {
      settings.live[m.id] = saved.live; // one switch for all models, saved before 2026-12-10
    }
  }
  const savedEffort = typeof saved.effort === "object" && saved.effort ? saved.effort : {};
  for (const m of config.models) {
    if (m.efforts.includes(savedEffort[m.id])) settings.effort[m.id] = savedEffort[m.id];
  }
  return settings;
}

export function saveSettings(storage, settings) {
  const { voice, speechRate, livePauseMs, historyKeep, advanced, customText, customStt, customTts, customTtsVoice, customTtsFormat, ipa, live, style, formality, convoA, convoB, convoSpeak, convoVoiceA, convoVoiceB, enterSends, prevTarget, theme, source, autoSource, target, model, effort, pinned } = settings;
  try {
    storage.setItem(KEY, JSON.stringify({ voice, speechRate, livePauseMs, historyKeep, advanced, customText, customStt, customTts, customTtsVoice, customTtsFormat, ipa, live, style, formality, convoA, convoB, convoSpeak, convoVoiceA, convoVoiceB, enterSends, prevTarget, theme, source, autoSource, target, model, effort, pinned }));
  } catch {
    // Storage full or disabled: settings just do not persist.
  }
}
