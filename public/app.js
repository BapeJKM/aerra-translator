import { CUSTOM_LIVE_KEY, loadSettings, saveSettings, SPEECH_RATES } from "./settings.js";
import { createRunner } from "./requests.js";
import { altTargetFor, sameLanguage, suggestSource } from "./suggest.js";
import { createSpeaker } from "./speak.js";
import { elementSelection, textareaSelection } from "./selection.js";
import { modelOptions, requestModel, speechExtras, sttQuery } from "./advanced.js";
import { createHistory, createTranslationArchive, createTranslationCache, sameDraft } from "./history.js";
import { bindTranslationHistory } from "./translation-history.js";
import { createLookup, inputWordAtPoint, ipaLabel, isSingleWord, isTerm, wordAtPoint } from "./dictionary.js";
import { createPicker } from "./picker.js";
import { SETTLE_PAUSE_MS, translateDelay } from "./typing.js";
import { createParagraphBuffer } from "./paragraphs.js";
import { createRecorder } from "./recorder.js";
import { DICTATION_AUTO_STOP_MS } from "./phrases.js";
import { planDisplay, splitChunks } from "./chunks.js";
import { createChunkTranslator } from "./chunked.js";
import { createAlternatives } from "./alternatives.js";
import { textOffset } from "./text-range.js";
import { createKeyStore, idbVault, KEY_REQUIRED_TEXT, setupOwnKey } from "./own-key.js";
import { createConversation } from "./conversation.js";
import { postTranslate } from "./requests.js";
import { createIpa, ipaAvailable, ipaRequestFor } from "./ipa.js";
import { termManager } from "./terms.js";
import { withTerms } from "./glossary.js";
import { shownFormality, withFormality } from "./formality.js";

// Russian names, so the language search also finds "немецкий" or "англ".
const LANGUAGE_ALIASES = {
  auto: "автоопределение определить", Russian: "русский", "English (US)": "английский американский",
  "English (UK)": "английский британский", Ukrainian: "украинский", Bulgarian: "болгарский", Arabic: "арабский",
  "Chinese (Simplified)": "китайский упрощённый", Czech: "чешский", Danish: "датский", Dutch: "нидерландский голландский",
  Estonian: "эстонский", Finnish: "финский", French: "французский", Georgian: "грузинский", German: "немецкий",
  Greek: "греческий", Hebrew: "иврит", Hindi: "хинди", Hungarian: "венгерский", Indonesian: "индонезийский",
  Italian: "итальянский", Japanese: "японский", Kazakh: "казахский", Korean: "корейский", Latvian: "латышский",
  Lithuanian: "литовский", Norwegian: "норвежский", Polish: "польский", Portuguese: "португальский",
  Romanian: "румынский", Serbian: "сербский", Slovak: "словацкий", Spanish: "испанский", Swedish: "шведский",
  Turkish: "турецкий", Vietnamese: "вьетнамский",
  "Albanian": "албанский",
  "Armenian": "армянский",
  "Azerbaijani": "азербайджанский",
  "Belarusian": "белорусский",
  "Bengali": "бенгальский",
  "Bosnian": "боснийский",
  "Catalan": "каталанский",
  "Chinese (Traditional)": "китайский традиционный",
  "Croatian": "хорватский",
  "Filipino": "филиппинский тагальский",
  "Icelandic": "исландский",
  "Macedonian": "македонский",
  "Malay": "малайский",
  "Persian": "персидский фарси",
  "Slovenian": "словенский",
  "Swahili": "суахили",
  "Tamil": "тамильский",
  "Thai": "тайский",
  "Urdu": "урду",
  "Uzbek": "узбекский",
};

const MAX_CHARS = 50000;
// History steps and the single-word dictionary wait for this pause, so they do not fire on every
// half-typed word. When live translation fires is decided in typing.js.
const TYPING_PAUSE_MS = SETTLE_PAUSE_MS;
const EFFORT_LABELS = { none: "Off", minimal: "Min", low: "Low", medium: "Med", high: "High" };
const THEME_ICONS = {
  light: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  dark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>',
};

const SPEAKER_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
const COPY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/></svg>';
const CHECK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const STOP_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="6" width="3.5" height="12" rx="1"/><rect x="13.5" y="6" width="3.5" height="12" rx="1"/></svg>';

const $ = (id) => document.getElementById(id);
const el = {
  source: $("source"), target: $("target"), swap: $("swap"), model: $("model"), effort: $("effort"),
  theme: $("theme"), input: $("input"), count: $("count"), clear: $("clear"), output: $("output"),
  error: $("error"), errorText: $("error-text"), retry: $("retry"), usedModel: $("used-model"), copy: $("copy"),
  lookupMode: $("lookup-mode"), alternativesPanel: $("alternatives"),
  suggest: $("suggest"), suggestBtn: $("suggest-btn"), live: $("live"), translate: $("translate"),
  speakSource: $("speak-source"), speakOutput: $("speak-output"), voice: $("voice"),
  undo: $("undo"), redo: $("redo"), mic: $("mic"), sendKey: $("send-key"), chatStyle: $("chat-style"), styleList: $("style-list"),
  dict: $("dict"), dictTerm: $("dict-term"), dictBody: $("dict-body"),
  ipaOutput: $("ipa-output"), ipaInput: $("ipa-input"), ipaToggle: $("ipa-toggle"),
};

let config;
let settings;

const terms = globalThis.aerraTerms;
let glossary = {};
function bindTerms() {
  const button = $("open-glossary");
  const refresh = termManager({
    button, languages: () => config.languages, target: () => settings.target,
    from: () => settings.autoSource ? (lastPayload?.text === el.input.value.trimEnd() ? detectedSource() : null) : settings.source,
    selection: () => el.input.value.slice(el.input.selectionStart, el.input.selectionEnd),
    save: change => terms.updateSite(rows => terms.change(rows, change)),
  });
  const update = () => {
    try {
      const rows = terms.readSite();
      const previous = JSON.stringify(buildPayload(el.input.value));
      glossary = terms.asPairs(rows);
      refresh(rows);
      if (el.input.value.trim() && ownKey.hasKey() && liveOn() && previous !== JSON.stringify(buildPayload(el.input.value))) translateNow();
    } catch {
      document.documentElement.dataset.glossarySyncV3 = "error";
    }
  };
  window.addEventListener("aerra-terms-changed", update);
  window.addEventListener("storage", event => { if (!event.key || event.key === terms.key || event.key === terms.previous) update(); });
  update();
  button.disabled = false;
  if (location.hash === "#glossary") button.click();
}

// Every API call goes through ownKey.fetch: it adds the user's own key.
const ownKey = setupOwnKey({
  store: createKeyStore({ storage: localStorage, vault: idbVault(indexedDB), subtle: crypto.subtle }),
  storage: localStorage, fetchFn: (...args) => fetch(...args), button: $("settings-btn"), dialog: $("settings"),
  form: $("key-form"), input: $("own-key"), status: $("key-status"), usage: $("key-usage"), remove: $("key-remove"),
  cancel: $("key-cancel"), liveAll: $("live-all"),
  onChange: (hasKey) => {
    if (hasKey) $("key-notice").hidden = true;
    if (!config) return; // before config loads, init() sets these up itself
    updateLive();
  },
  // No key saved, or the server asked for one: every model call needs the visitor's own key. With a
  // message (a rejected key, an empty balance) the notice says that and its button opens Settings.
  onKeyRequired: (message) => {
    $("key-notice-text").textContent = message ?? KEY_NOTICE_TEXT;
    $("key-notice-add").textContent = message ? "Open Settings" : "Add key";
    $("key-notice").hidden = false;
    if (el.error.hidden === false && el.errorText.textContent === KEY_REQUIRED_TEXT) el.error.hidden = true;
  },
});
$("key-notice-add").addEventListener("click", () => ownKey.open());
const apiFetch = ownKey.fetch;
const KEY_NOTICE_TEXT = "Add your OpenRouter key to start translating. Requests are billed to your own OpenRouter account.";
let typingTimer;
let lastPayload = null;
let lastRunDone = false;
let outputCanEdit = false;
let mobileLookup = "alternatives";
let suggestion = null; // { source, target } offered under the input
let lastDetected = null; // language the model detected for the current text
let lastUsedModel = "";
let sourcePicker = null;
let autoSwitchedFor = null; // text whose target auto-detect already switched once
// DeepL style: streamed text is shown a whole paragraph at a time, not token by token.
let paragraphs = createParagraphBuffer();
let replaceOnFirstToken = false; // the dimmed previous answer gives way when the new one starts
let historyTimer;
const history = createHistory();
const cache = createTranslationCache();
const archive = createTranslationArchive(localStorage);
const refreshTranslationHistory = bindTranslationHistory(archive, restoreArchivedTranslation, {
  beforeOpen: () => settings && archive.prune(settings.historyKeep),
});
let liveDraft = null;
let lastArchiveGroup = null;
let restoredFromArchive = false;
let dictFromInput = false; // the panel shows the whole input (a single word), not a clicked one
let dictClick = null; // { term, from: "input" | "output" } of the word clicked last, while it is shown
const dictionary = createLookup(apiFetch, renderDict);
// Pronunciation line under the English side of a finished translation ([ ] switch).
const ipa = createIpa(apiFetch, renderIpa);
let ipaSide = null; // "output" | "input": where the line asked for last belongs

function renderIpa(state) {
  el.ipaOutput.hidden = true;
  el.ipaInput.hidden = true;
  if (!state || !ipaSide) return;
  const shown = ipaSide === "output" ? el.output.textContent : el.input.value;
  if (shown.trim() !== state.text) return; // the text changed while the answer was on its way
  const line = ipaSide === "output" ? el.ipaOutput : el.ipaInput;
  line.textContent = ipaLabel(state.ipa);
  line.hidden = false;
}

/** Asks for the IPA of whichever side is English, when the switch is on and the answer is whole. */
function refreshIpa() {
  if (!settings.ipa || chunkMode || document.body.classList.contains("convo-open")) return ipa.clear();
  const want = ipaRequestFor({ payload: lastPayload, detected: lastDetected, output: el.output.textContent });
  if (!want) return ipa.clear();
  ipaSide = want.side;
  ipa.show(want.text, want.variant);
}

/** English only: with no English side the switch dims and its tooltip says why (it stays in place). */
function ipaUsable() {
  return ipaAvailable({ source: settings.autoSource ? "auto" : settings.source, detected: lastDetected, target: settings.target });
}

function syncIpaToggle() {
  if (!settings) return; // before init has loaded the settings
  const usable = ipaUsable();
  el.ipaToggle.setAttribute("aria-pressed", String(settings.ipa));
  el.ipaToggle.setAttribute("aria-disabled", String(!usable));
  el.ipaToggle.title = !usable
    ? "Pronunciation (IPA) works for English only. Choose English on one side."
    : settings.ipa ? "Pronunciation (IPA): on" : "Pronunciation (IPA): off";
}

function usesMobileAlternatives() {
  return mobileLayout.matches && mobileLookup === "alternatives";
}

function renderLookupMode() {
  el.lookupMode.hidden = !mobileLayout.matches || !el.input.value.trim();
  el.lookupMode.textContent = usesMobileAlternatives() ? "Dictionary" : "Alternatives";
}

function syncLookup() {
  renderLookupMode();
  syncAlternatives();
  if (usesMobileAlternatives()) hideDictionary();
  else lookupInput(el.input.value);
}

function hideDictionary() {
  dictFromInput = false;
  dictClick = null;
  if (el.dict.querySelector('.dict-speak:not([data-state="idle"])')) speaker.stop();
  dictionary.clear();
}

function renderDict(state) {
  // The entry shows whole, never piece by piece (like the translation): parts streamed in while it
  // is written are skipped, and the panel keeps showing "Looking up…" or the dimmed previous entry.
  if (state.status === "partial") return;
  el.dict.hidden = state.status === "hidden";
  const busy = state.status === "loading";
  el.dict.classList.toggle("busy", busy);
  // The panel never shrinks while an entry is on its way, so the page below the cursor stays put.
  if (!busy) el.dictBody.style.minHeight = "";
  if (el.dict.hidden) return;
  // The model's corrected form of what was typed (ПРивет, превет: привет), once the entry is in.
  const word = state.headword || state.req?.term;
  el.dictTerm.textContent = state.req ? `${word} · ${state.req.target}` : "";
  // A new lookup over an entry already shown: keep that entry, dimmed, until the new one arrives.
  if (state.status === "loading" && el.dictBody.querySelector(".dict-entry")) {
    el.dictBody.style.minHeight = `${el.dictBody.offsetHeight}px`;
    el.dictBody.classList.add("stale");
    return;
  }
  el.dictBody.classList.remove("stale");
  const msg = (text, cls) => {
    const p = document.createElement("p");
    p.className = `dict-msg ${cls}`;
    p.textContent = text;
    return p;
  };
  if (state.status === "idle") return el.dictBody.replaceChildren(msg("Click a word to look it up.", ""));
  if (state.status === "loading") return el.dictBody.replaceChildren(msg("Looking up…", "loading"));
  if (state.status === "error") return el.dictBody.replaceChildren(msg(state.error, "error"));
  if (!state.entries?.length) return el.dictBody.replaceChildren(msg("No dictionary entry for this.", ""));
  // DeepL layout: the word and its part of speech, then each meaning's plain translations, with
  // usage examples (original | translation) under it. Plain text nodes only: entries come from a model.
  const node = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  // Speaker buttons like DeepL: the looked-up word in its own language, each translation in the target.
  dictButtons.clear();
  const termLanguage = state.req.source !== "auto" ? state.req.source : listLanguage(state.lang);
  const speakBtn = (text, language, label) => {
    // Ids never repeat across renders, so a take still playing from an old panel cannot drive a new button.
    const owner = `dict-${++dictButtonSeq}`;
    const b = node("button", "icon-btn speak-btn dict-speak");
    b.type = "button";
    b.title = "Listen";
    b.setAttribute("aria-label", `Listen: ${label}`);
    setSpeakState(b, "idle");
    dictButtons.set(owner, b);
    b.addEventListener("click", () => toggleSpeech(owner, text, language));
    return b;
  };
  el.dictBody.replaceChildren(
    ...state.entries.map((entry) => {
      const block = node("div", "dict-entry");
      const head = node("div", "dict-headword");
      head.append(node("span", "dict-word", word));
      const headIpa = ipaLabel(state.ipa);
      if (headIpa) head.append(node("span", "dict-ipa", headIpa));
      head.append(node("span", "dict-pos", entry.pos));
      if (termLanguage) head.append(speakBtn(word, termLanguage, word));
      const list = node("ul", "dict-senses");
      for (const sense of entry.senses) {
        const li = node("li");
        // Each translation on its own line with its own speaker (DeepL); the hint sits on the first one.
        sense.translations.forEach((tr, i) => {
          const line = node("div", "dict-line");
          line.append(node("span", "dict-tr", tr));
          const trIpa = ipaLabel(sense.ipa?.[i]);
          if (trIpa) line.append(node("span", "dict-ipa", trIpa));
          line.append(speakBtn(tr, state.req.target, tr));
          if (i === 0 && sense.hint) line.append(node("span", "dict-hint", sense.hint));
          li.append(line);
        });
        for (const ex of sense.examples ?? []) {
          const row = node("div", "dict-ex");
          row.append(node("span", "dict-ex-src", ex.source), node("span", "dict-ex-tgt", ex.target));
          li.append(row);
        }
        list.append(li);
      }
      block.append(head, list);
      return block;
    }),
  );
}

/** A language name the server accepts, or null: the model's "English" becomes the US variant. */
function listLanguage(name) {
  if (name === "English") name = "English (US)";
  return config.languages.includes(name) ? name : null;
}

/**
 * Language of the text in the input for dictionary lookups: the chosen source language, unless the
 * model found the text is in another one (the "Translate from" suggestion), or it is on auto.
 */
function inputSource() {
  if (!lastDetected) return settings.source;
  const sameEnglish = lastDetected.startsWith("English") && settings.source.startsWith("English");
  return sameEnglish ? settings.source : listLanguage(lastDetected) ?? settings.source;
}

/** Language to look input words up into: the target, or the other side when the text is already in it. */
function inputTarget(source) {
  if (source !== settings.target) return settings.target;
  return settings.source !== "auto" && settings.source !== source ? settings.source : source.startsWith("English") ? "Russian" : "English (US)";
}

/**
 * DeepL behaviour: a single word is looked up by itself; for longer text the panel waits for a
 * click on a word (a word clicked earlier stays shown); no text hides the panel.
 */
function lookupInput(text) {
  if (usesMobileAlternatives()) return;
  if (!text.trim()) {
    dictFromInput = false;
    dictClick = null;
    dictionary.clear();
    return;
  }
  if (dictClick) return;
  if (isSingleWord(text, config.dictionary)) {
    dictFromInput = true;
    const source = inputSource();
    dictionary.lookup({ term: text.trim(), source, target: inputTarget(source) });
  } else if (dictFromInput || el.dict.hidden) {
    dictFromInput = false;
    dictionary.idle();
  }
}

function lookupClicked(term, source, target, from) {
  if (!term || !target || !isTerm(term, config.dictionary)) return;
  dictFromInput = false;
  dictClick = { term: term.trim(), from };
  dictionary.lookup({ term: dictClick.term, source: source ?? "auto", target });
}

function lookupOutputWord(term) {
  if (!lastPayload) return;
  // Look back into the original language, even when it was auto-detected.
  const original = lastPayload.source !== "auto" ? lastPayload.source : listLanguage(lastDetected);
  const back = original ?? (lastPayload.target === "Russian" ? "English (US)" : "Russian");
  lookupClicked(term, lastPayload.target, back, "output");
}

/**
 * Languages changed: a word clicked in the input is looked up again for the new pair. A word from
 * the old translation no longer matches what will be shown, so the panel goes back to its hint.
 * Runs whether or not live translation is on.
 */
function refreshDictionary({ swapped = false } = {}) {
  syncAlternatives();
  if (usesMobileAlternatives()) return;
  if (dictClick?.from === "input" && !swapped) {
    const source = inputSource();
    dictionary.lookup({ term: dictClick.term, source, target: inputTarget(source) });
    return;
  }
  if (dictClick) {
    dictClick = null;
    dictionary.idle();
  }
  lookupInput(el.input.value);
}

const speakButtons = { source: el.speakSource, output: el.speakOutput };
const dictButtons = new Map(); // speaker buttons inside the dictionary panel, rebuilt on each render
let dictButtonSeq = 0;
const speaker = createSpeaker({
  fetchFn: apiFetch,
  makeAudio: (url) => new Audio(url),
  toUrl: (blob) => URL.createObjectURL(blob),
  revokeUrl: (url) => URL.revokeObjectURL(url),
  synth: window.speechSynthesis,
  makeUtterance: (text) => new SpeechSynthesisUtterance(text),
  extraBody: () => (settings ? speechExtras(settings) : {}),
  onState: (owner, state) => {
    const button = speakButtons[owner] ?? dictButtons.get(owner);
    if (button) setSpeakState(button, state); // a dictionary button may be gone after a new lookup
  },
});

function bindSpeechRate() {
  const controls = [$("speech-rate"), $("convo-speech-rate")];
  speaker.setRate(settings.speechRate);
  for (const select of controls) {
    for (const rate of SPEECH_RATES) select.add(new Option(`${rate}×`, String(rate)));
    select.value = String(settings.speechRate);
    const placement = select.id === "speech-rate" ? "above" : "below";
    createPicker(select, { className: "picker-speed", placement });
    select.addEventListener("change", () => {
      settings.speechRate = Number(select.value);
      speaker.setRate(settings.speechRate);
      for (const control of controls) control.value = select.value;
      persist();
    });
  }
}

let modelPicker;
const advPickers = {};
const advLists = { text: null, stt: null, tts: null };

/**
 * The header model list shows the advanced-mode translation model as its own entry while it is in
 * use, so the header always names the model that translates.
 */
function syncAdvancedModel() {
  el.model.querySelector("option[data-custom]")?.remove();
  const { model } = requestModel(settings);
  if (model !== settings.model) {
    const name = advLists.text?.find((m) => m.id === model)?.name ?? model;
    const option = new Option(name, model);
    option.dataset.custom = "1";
    option.dataset.hint = "Advanced";
    el.model.append(option);
  }
  el.model.value = model;
  modelPicker?.sync();
  renderEffort();
  updateLive();
  updateChatStyle();
}

/** Fills one advanced-mode list from /api/models; the lists load on first use and stay. */
async function loadAdvancedList(kind) {
  if (advLists[kind]) return;
  const res = await apiFetch(`/api/models?kind=${kind}`);
  const body = await res.json().catch(() => null);
  if (res.status === 401) throw new Error("Save your OpenRouter key above to load the model lists.");
  if (!res.ok || !Array.isArray(body?.models)) throw new Error(body?.error || "Could not load the model list. Try again.");
  advLists[kind] = body.models;
}

const ADV = {
  text: { select: "adv-text", field: "customText", defaultName: () => config.models.find((m) => m.id === settings.model)?.label ?? "" },
  stt: { select: "adv-stt", field: "customStt", defaultName: () => "MAI Transcribe" },
  tts: { select: "adv-tts", field: "customTts", defaultName: () => "Fish Audio" },
};

function fillAdvancedSelect(kind) {
  const { select, field, defaultName } = ADV[kind];
  const el2 = $(select);
  el2.replaceChildren(...modelOptions(advLists[kind] ?? [], defaultName()).map((o) => {
    const option = new Option(o.label, o.value);
    if (o.hint) option.dataset.hint = o.hint;
    return option;
  }));
  // A saved model that left OpenRouter's list is shown anyway, so the choice is visible and can be changed.
  if (settings[field] && !advLists[kind]?.some((m) => m.id === settings[field])) el2.add(new Option(settings[field], settings[field]));
  el2.value = settings[field];
  advPickers[kind]?.sync();
}

function fillVoiceSelect() {
  const voices = advLists.tts?.find((m) => m.id === settings.customTts)?.voices ?? [];
  const select = $("adv-voice");
  select.replaceChildren(new Option("Default voice", ""), ...voices.map((v) => new Option(v, v)));
  if (!voices.includes(settings.customTtsVoice)) settings.customTtsVoice = "";
  select.value = settings.customTtsVoice;
  // The picker hides the select itself and sits right after it: hide the picker, not the select.
  const picker = select.nextElementSibling;
  if (picker) picker.hidden = voices.length === 0;
  $("adv-voice-label").hidden = voices.length === 0;
  advPickers.voice?.sync();
}

async function showAdvancedLists() {
  const status = $("advanced-status");
  status.textContent = "Loading models…";
  status.classList.remove("bad");
  try {
    await Promise.all(Object.keys(ADV).map(loadAdvancedList));
    status.textContent = "";
  } catch (e) {
    status.textContent = e.message;
    status.classList.add("bad");
  }
  for (const kind of Object.keys(ADV)) fillAdvancedSelect(kind);
  fillVoiceSelect();
  syncAdvancedModel();
}

/** Advanced mode in Settings: off by default; on, three lists of every OpenRouter model. */
function bindAdvanced() {
  const toggle = $("advanced");
  const box = $("advanced-models");
  toggle.checked = settings.advanced;
  box.hidden = !settings.advanced;
  for (const kind of Object.keys(ADV)) {
    const select = $(ADV[kind].select);
    advPickers[kind] = createPicker(select, { search: true, searchLabel: "Search models", className: "picker-adv" });
    select.addEventListener("change", () => {
      settings[ADV[kind].field] = select.value;
      if (kind === "tts") {
        settings.customTtsFormat = advLists.tts?.find((m) => m.id === select.value)?.format ?? "";
        fillVoiceSelect();
      }
      persist();
      if (kind === "text") syncAdvancedModel();
    });
  }
  advPickers.voice = createPicker($("adv-voice"), { search: true, searchLabel: "Search voices", className: "picker-adv" });
  $("adv-voice").addEventListener("change", () => {
    settings.customTtsVoice = $("adv-voice").value;
    persist();
  });
  toggle.addEventListener("change", () => {
    settings.advanced = toggle.checked;
    box.hidden = !settings.advanced;
    persist();
    if (settings.advanced) showAdvancedLists();
    else syncAdvancedModel();
  });
  // Saved advanced choices show in the header at once; the lists load when Settings opens.
  syncAdvancedModel();
  $("settings-btn").addEventListener("click", () => settings.advanced && showAdvancedLists());
}

/** History auto-cleanup: weekly by default; runs at start, when History opens and on a new choice. */
function bindHistoryKeep() {
  const select = $("translation-history-keep");
  select.value = settings.historyKeep;
  createPicker(select, { className: "picker-speed picker-keep", placement: "above" });
  archive.prune(settings.historyKeep);
  select.addEventListener("change", () => {
    settings.historyKeep = select.value;
    persist();
    archive.prune(settings.historyKeep);
    refreshTranslationHistory();
  });
}

/** The Live delay slider in Settings: shown in seconds while dragged, saved when let go. */
function bindLiveDelay() {
  const slider = $("live-delay");
  const value = $("live-delay-value");
  const show = () => (value.textContent = `${(Number(slider.value) / 1000).toFixed(1)} s`);
  slider.value = String(settings.livePauseMs);
  show();
  slider.addEventListener("input", show);
  slider.addEventListener("change", () => {
    settings.livePauseMs = Number(slider.value);
    persist();
  });
}

/** One speaker button: Listen, Pause while playing, Resume the same text, Stop while loading. */
function toggleSpeech(owner, text, language) {
  const button = speakButtons[owner] ?? dictButtons.get(owner);
  const state = button?.dataset.state;
  if (state === "loading") return speaker.stop();
  if (state === "playing") return speaker.pause();
  if (state === "paused" && speaker.isPaused(owner, text, language, settings.voice)) return speaker.resume();
  if (text.trim()) speaker.speak(text, language, owner, settings.voice);
}

const SPEAK_LOOK = {
  idle: [SPEAKER_ICON, "Listen"],
  loading: [STOP_ICON, "Stop"],
  playing: [PAUSE_ICON, "Pause"],
  paused: [SPEAKER_ICON, "Resume"],
};

function setSpeakState(button, state) {
  const [icon, title] = SPEAK_LOOK[state] ?? SPEAK_LOOK.idle;
  button.dataset.state = state;
  button.innerHTML = icon;
  button.title = title;
  // Pause keeps the place; this separate Stop resets the reading to the start.
  let stop = button.nextElementSibling;
  if (!stop?.classList.contains("speak-stop")) {
    stop = document.createElement("button");
    stop.type = "button";
    stop.className = button.className + " speak-stop";
    stop.classList.remove("speak-btn");
    stop.innerHTML = STOP_ICON;
    stop.title = "Stop";
    stop.setAttribute("aria-label", "Stop reading");
    stop.addEventListener("click", () => speaker.stop());
    button.after(stop);
  }
  stop.hidden = state !== "playing" && state !== "paused";
}

const runner = createRunner(apiFetch, onEvent);

function onEvent(e, { saveTranslation = true } = {}) {
  if ("model" in e) {
    lastUsedModel = e.model;
    // The header already names the chosen model; the footer speaks up only when another one answered.
    const chosen = config.models.find((m) => m.id === lastPayload?.model)?.label ?? lastPayload?.model;
    el.usedModel.textContent = chosen && chosen !== e.model ? `via ${e.model}` : "";
  } else if ("detected" in e) {
    lastDetected = e.detected;
    syncIpaToggle();
    // Auto-detect picks the language in the source list, the way a person would; a language outside
    // the list is only named on the Auto-detect option.
    if (lastPayload?.source === "auto") {
      const found = detectedSource();
      if (found) selectDetectedSource(found);
      else showDetected(e.detected);
    }
    updateSwap();
    // Auto-detect found the text already in the target (DeepL): switch to the other language and
    // translate again at once; the answer that started is dropped. Once per text, so a model unsure
    // about a mixed text cannot make the target flip back and forth.
    if (lastPayload?.source === "auto" && sameLanguage(e.detected, lastPayload.target) && autoSwitchedFor !== lastPayload.text) {
      autoSwitchedFor = lastPayload.text;
      switchTarget(altTargetFor(settings.target, settings.prevTarget, config.languages));
      translateNow({ keepOutput: true, live: lastArchiveGroup !== null });
      return;
    }
    suggestion = lastPayload ? suggestSource(e.detected, lastPayload) : null;
    el.suggest.hidden = !suggestion;
    if (suggestion) el.suggestBtn.textContent = suggestion.source;
    // The text is not in the chosen source language: look its words up in the real one.
    if (suggestion && dictFromInput) refreshDictionary();
  } else if ("t" in e) {
    showText(paragraphs.push(e.t));
  } else if ("done" in e) {
    showText(paragraphs.end());
    clearStale();
    rememberTranslation(saveTranslation);
    finishOutput();
  } else if ("error" in e) {
    showText(paragraphs.end());
    clearStale();
    el.output.classList.remove("pending");
    if (el.output.textContent) setOutputEditable(true); // the part that arrived can still be fixed by hand
    showError(e.error);
  }
}

/** Shows an error under the translation; a missing key shows the key notice instead. */
function showError(text) {
  if (text === KEY_REQUIRED_TEXT) {
    $("key-notice").hidden = false;
    return;
  }
  el.errorText.textContent = text;
  el.error.hidden = false;
}

function rememberTranslation(saveTranslation) {
  if (!lastPayload) return;
  const { text: original, source, target } = lastPayload;
  const translated = el.output.textContent;
  cache.set(lastPayload, { model: lastUsedModel, detected: lastDetected, text: translated });
  if (!saveTranslation || (lastArchiveGroup && original !== el.input.value.trimEnd())) return;
  const auto = source === "auto";
  const entry = { original, translated, source: auto ? lastDetected || "Auto-detect" : source, target, auto };
  if (archive.record(entry, lastArchiveGroup)) refreshTranslationHistory();
}

/**
 * A finished translation can be edited in place (DeepL). While it streams it is read-only, so typing
 * cannot mix with arriving text. Copy, speech and swap read whatever is in the pane, edits included.
 * A new translation of the source replaces the edits.
 */
function setOutputEditable(on) {
  outputCanEdit = on;
  if (on) el.output.setAttribute("contenteditable", "plaintext-only");
  else el.output.removeAttribute("contenteditable");
  syncAlternatives();
}

function finishOutput() {
  lastRunDone = true;
  refreshIpa();
  el.speakOutput.disabled = false;
  el.speakOutput.title = "Listen";
  el.output.classList.remove("pending");
  setOutputEditable(true);
}

/** Drops the dimmed previous answer kept on screen while a retranslation starts. */
function clearStale() {
  if (!replaceOnFirstToken) return;
  replaceOnFirstToken = false;
  el.output.textContent = "";
  el.output.classList.remove("stale");
}

/**
 * Clears the translation pane. With keepText the old answer stays visible, dimmed, until the new
 * one streams in (DeepL behaviour while typing), so the pane does not blink on every pause.
 */
/**
 * DeepL style: with auto-detect, the source picker reads "English (detected)". Only the label of the
 * auto option changes; its value stays "auto", so requests and settings are untouched.
 */
function showDetected(language) {
  syncIpaToggle();
  const auto = el.source.querySelector('option[value="auto"]');
  if (!auto) return;
  const name = language?.startsWith("English") ? "English" : language;
  const label = name ? `${name} (detected)` : "Auto-detect";
  if (auto.textContent === label) return;
  auto.textContent = label;
  sourcePicker?.sync();
}

/** Auto-detect found a list language: select it in the source picker (auto-detect stays on). */
function selectDetectedSource(language) {
  showDetected(null);
  if (settings.source === language) return;
  settings.source = language;
  el.source.value = language;
  persist();
  updateSwap();
}

/** Puts finished paragraphs of the answer on screen. */
function showText(text) {
  if (!text) return;
  clearStale();
  el.output.classList.remove("pending");
  el.output.append(text);
  el.copy.hidden = false;
  // Visible but locked while the answer streams: speech reads only a finished translation.
  el.speakOutput.hidden = false;
  el.speakOutput.disabled = true;
  el.speakOutput.title = "Available when the translation is finished";
}

/** Everything about the last answer except the text in the pane: the next answer starts clean. */
function resetMeta() {
  restoredFromArchive = false;
  setOutputEditable(false);
  lastRunDone = false;
  lastUsedModel = "";
  lastDetected = null;
  syncIpaToggle();
  updateSwap();
  if (el.speakOutput.dataset.state !== "idle") speaker.stop();
  el.speakOutput.hidden = true;
  el.speakOutput.disabled = true;
  suggestion = null;
  el.suggest.hidden = true;
  el.usedModel.textContent = "";
  el.error.hidden = true;
}

function resetOutput({ keepText = false } = {}) {
  ipa.clear();
  leaveChunks();
  resetMeta();
  paragraphs = createParagraphBuffer(); // text held back from an older answer is dropped
  replaceOnFirstToken = keepText && el.output.textContent !== "";
  if (!replaceOnFirstToken) el.output.textContent = "";
  el.output.classList.toggle("stale", replaceOnFirstToken);
  el.output.classList.remove("pending");
  el.copy.hidden = true;
}

// Long texts: translated part by part (chunks.js), so an edit pays only for the part it touched.
const chunker = createChunkTranslator(apiFetch, onChunks);
let chunkMode = false; // the pane shows a part-by-part translation
let chunkPayloadKey = null; // request whose parts are on screen or on their way
let chunkSettingsKey = null; // languages, model and effort of those parts
let shown = null; // { key, segments } what the pane shows, for the next display plan
let chunkDetected = false; // the first part's detected language was passed on for this request
let chunkFinished = false;

function leaveChunks() {
  if (!chunkMode) return;
  chunker.cancel();
  chunkMode = false;
  chunkPayloadKey = null;
  shown = null;
}

/** Starts a part-by-part translation; parts already translated show at once, from the cache. */
function translateChunks(payload, chunks, archiveGroup) {
  const key = JSON.stringify(payload);
  if (chunkMode && key === chunkPayloadKey) return; // the same text and settings: on screen or on its way
  runner.cancel();
  ipa.clear(); // long texts get no IPA line; an older line must not stay under the new text
  // Coming from a one-request translation: its text is the old side the new parts replace.
  if (!chunkMode) {
    const text = el.output.textContent;
    shown = text.trim() ? { key: null, segments: [{ src: null, out: text }] } : null;
  }
  chunkMode = true;
  chunkPayloadKey = key;
  chunkDetected = false;
  chunkFinished = false;
  lastPayload = payload;
  lastArchiveGroup = archiveGroup;
  resetMeta();
  const { text, ...base } = payload;
  chunkSettingsKey = JSON.stringify(base);
  chunker.start(base, chunks);
}

function onChunks({ chunks, results, error }) {
  if (!chunkMode) return;
  const job = chunkPayloadKey;
  // The first part speaks for the text: its detected language drives auto-detect and the swap.
  if (!chunkDetected && results[0]) {
    chunkDetected = true;
    lastUsedModel = results[0].model;
    if (results[0].detected) {
      onEvent({ detected: results[0].detected });
      if (!chunkMode || chunkPayloadKey !== job) return; // the target switched: a new request took over
    }
  }
  const chosen = config.models.find((m) => m.id === lastPayload?.model)?.label ?? lastPayload?.model;
  const other = results.find((r) => r && r.model && r.model !== chosen);
  el.usedModel.textContent = other ? `via ${other.model}` : "";

  const plan = planDisplay(shown, chunkSettingsKey, chunks, results);
  shown = plan;
  el.output.replaceChildren(
    ...plan.segments.map((seg) => {
      if (!seg.stale) return document.createTextNode(seg.out);
      const span = document.createElement("span");
      span.className = "stale-part"; // the old translation of a changed part, until the new one is in
      span.textContent = seg.out;
      return span;
    }),
  );
  const has = plan.segments.length > 0;
  el.output.classList.remove("stale");
  el.output.classList.toggle("pending", !has && !error);
  el.copy.hidden = !has;
  el.speakOutput.hidden = !has;

  if (plan.complete && !chunkFinished) {
    chunkFinished = true;
    rememberTranslation(!error);
    finishOutput();
  } else if (!plan.complete) {
    el.speakOutput.disabled = true;
    el.speakOutput.title = "Available when the translation is finished";
  }
  if (error) {
    chunkPayloadKey = null; // Retry or the next edit asks again for the parts that failed
    if (has) setOutputEditable(true);
    showError(error);
  }
}

function buildPayload(text) {
  // Trailing spaces and line breaks change nothing in a translation: "Hello " is not a new request.
  text = text.trimEnd();
  // While auto-detect is on, the language shown in the source list is the last one it found: the
  // server is still asked to detect, so the next text in another language is found too.
  const source = settings.autoSource ? "auto" : settings.source;
  const payload = { text, source, target: settings.target, ...requestModel(settings) };
  // Only chat and raw are sent: the normal style keeps the request (and its cache) as before.
  const style = currentStyle();
  if (style !== "normal") payload.style = style;
  // Form of address (ты/вы) rides on Normal and Chat; Auto and Raw add nothing.
  // Keep document matches for all chunks. Each outgoing request applies its own limit.
  return withTerms(withFormality(payload, style, settings.formality), glossary, Infinity);
}

function alternativesPayload() {
  if ((mobileLayout.matches && !usesMobileAlternatives()) || !outputCanEdit || !lastRunDone || !lastPayload) return null;
  const payload = buildPayload(el.input.value);
  // Both ways: a field only one side has (the chat style) also means a different request.
  const same = (a, b) => Object.keys(a).every((key) => key === "glossary" ? JSON.stringify(a[key]) === JSON.stringify(b[key]) : a[key] === b[key]);
  return same(payload, lastPayload) && same(lastPayload, payload) ? lastPayload : null;
}

function alternativesOriginal(text, start, end) {
  if (lastPayload.text.length <= 1600) return lastPayload.text;
  // Use the matching source chunk only if the translated parts still match the pane.
  const segments = shown?.segments;
  if (!segments || segments.map((segment) => segment.out).join("") !== text) return "";
  let offset = 0;
  for (const segment of segments) {
    const next = offset + segment.out.length;
    if (start >= offset && end <= next) return segment.src?.slice(0, 1600) ?? "";
    offset = next;
  }
  return "";
}

const alternatives = createAlternatives({
  output: el.output,
  panel: el.alternativesPanel,
  status: $("alternatives-status"),
  list: $("alternatives-list"),
  dictionaryButton: $("alternatives-dictionary"),
  isInline: () => mobileLayout.matches,
  onDictionary: lookupOutputWord,
  fetchFn: apiFetch,
  getPayload: alternativesPayload,
  getOriginal: alternativesOriginal,
});

function syncAlternatives() {
  if (!alternativesPayload()) alternatives.clear();
  // Give Live text a further pause to settle before starting a second model request.
  else if (usesMobileAlternatives() && el.alternativesPanel.hidden) {
    const delay = liveOn() ? 1200 : 0;
    alternatives.activate(restoredFromArchive ? null : delay);
  }
}

/** Remembers the target being replaced, so text already in the new one can go back to it. */
function rememberTarget(next) {
  if (next !== settings.target) settings.prevTarget = settings.target;
}

/** The target changes without a new request (the answer on its way is already in it). */
function switchTarget(target) {
  rememberTarget(target);
  settings.target = target;
  el.target.value = target;
  persist();
  updateSwap();
  refreshDictionary();
}

/** Shows a translation finished earlier for this exact request, without a new request. */
function showCached(payload, { saveTranslation = false, archiveGroup = null } = {}) {
  const hit = cache.get(payload);
  if (!hit) return false;
  runner.cancel();
  lastPayload = payload;
  lastArchiveGroup = archiveGroup;
  resetOutput();
  onEvent({ model: hit.model });
  if (hit.detected) onEvent({ detected: hit.detected });
  if (lastPayload !== payload) return true; // auto-detection switched the target
  onEvent({ t: hit.text });
  onEvent({ done: true }, { saveTranslation });
  return true;
}

function recordHistory() {
  clearTimeout(historyTimer);
  history.record(el.input.value);
  updateHistoryButtons();
}

function updateHistoryButtons() {
  // An edit not yet settled can always be undone back to the last settled text.
  el.undo.disabled = !history.canUndo() && history.isCurrent(el.input.value);
  el.redo.disabled = !history.canRedo();
}

/** Puts a text from history back into the input and shows its translation. */
function restoreText(text) {
  if (text === null) return;
  const view = history.view();
  if (view) {
    restoreEditorView(text, view);
    updateHistoryButtons();
    // A draft saved before its translation finished: translate it the way any restored text is.
    if (!view.translated && text.trim() && !showCached(buildPayload(text)) && liveOn()) translateNow();
    el.input.focus();
    return;
  }
  liveDraft = null;
  el.input.value = text;
  updateCount();
  updateHistoryButtons();
  if (!showCached(buildPayload(text))) {
    if (liveOn()) translateNow();
    else resetOutput();
  }
  el.input.focus();
}

function restoreArchivedTranslation(entry) {
  if (!settings) return false;
  const target = listLanguage(entry.target);
  if (!target) return false;
  const listed = listLanguage(entry.source);
  // Entries saved before the auto flag existed keep whatever auto-detect setting is on now.
  const auto = !listed || (entry.auto ?? settings.autoSource);
  const view = {
    source: auto ? "auto" : listed, target, autoSource: auto, translated: entry.translated,
    detected: auto ? listed ?? null : null,
  };

  const draft = buildPayload(el.input.value);
  const hasCurrentOutput = lastRunDone && lastPayload?.text === draft.text &&
    lastPayload.source === draft.source && lastPayload.target === draft.target;
  recordHistory(); // Keep the draft available through Undo.
  history.setView({
    source: settings.source, target: settings.target, autoSource: settings.autoSource,
    translated: hasCurrentOutput ? el.output.textContent : "", detected: hasCurrentOutput ? lastDetected : null,
  });
  restoreEditorView(entry.original, view);
  history.record(entry.original, view);
  updateHistoryButtons();
  requestAnimationFrame(() => el.input.scrollIntoView({ block: "nearest" }));
  return true;
}

function restoreEditorView(original, { source, target, autoSource, translated, detected }) {
  clearTimeout(typingTimer);
  if (el.mic.dataset.state !== "idle") cancelRecording();
  runner.cancel();
  resetOutput();
  liveDraft = null;
  lastArchiveGroup = null;
  autoSwitchedFor = null;
  settings.autoSource = autoSource;
  lastDetected = detected;
  setLanguages(source, target, { updateDictionary: false });
  showDetected(source === "auto" ? detected : null);
  dictClick = null;
  dictFromInput = false;

  el.input.value = original;
  if (original.trim()) dictionary.idle();
  else dictionary.clear();
  restoredFromArchive = Boolean(translated);
  lastPayload = translated ? buildPayload(original) : null;
  updateCount();
  if (translated) {
    showText(translated);
    finishOutput();
  }
}

/**
 * Translates the input now. typing: fired by a pause in typing, so the history step and the
 * dictionary are left to settleTyping(), and the old answer stays on screen until the new one starts.
 */
function translateNow({ typing = false, keepOutput = typing, live = typing } = {}) {
  clearTimeout(typingTimer);
  if (!live) liveDraft = null;
  const text = el.input.value;
  if (!typing) {
    recordHistory();
    lookupInput(text);
  }
  if (!text.trim()) {
    runner.cancel();
    lastPayload = null;
    liveDraft = null;
    resetOutput();
    showDetected(null);
    return;
  }
  if (text.length > MAX_CHARS) {
    runner.cancel();
    resetOutput();
    onEvent({ error: `Text is longer than ${MAX_CHARS.toLocaleString("en-US")} characters` });
    return;
  }
  const payload = buildPayload(text);
  let archiveGroup = null;
  if (live) {
    const { text: original, ...options } = payload;
    const key = JSON.stringify(options);
    if (liveDraft?.key !== key || !sameDraft(liveDraft.text, original)) liveDraft = { key, id: crypto.randomUUID() };
    liveDraft.text = original;
    archiveGroup = liveDraft.id;
  }
  const chunks = splitChunks(payload.text);
  if (chunks.length > 1) {
    if (chunkMode && chunkFinished && JSON.stringify(payload) === chunkPayloadKey) {
      lastArchiveGroup = archiveGroup;
      rememberTranslation(true);
      return;
    }
    return translateChunks(payload, chunks, archiveGroup);
  }
  if (showCached(payload, { saveTranslation: true, archiveGroup })) return;
  // Back from part-by-part mode, the runner's last answer is no longer what the pane shows.
  if (runner.run(payload, { force: chunkMode || restoredFromArchive }) === false) return; // identical to the translation already shown
  lastPayload = payload;
  lastArchiveGroup = archiveGroup;
  resetOutput({ keepText: keepOutput });
  el.output.classList.add("pending");
}

/** Translation triggered by an edit or a settings change: only while live mode is on. */
function autoTranslate() {
  if (liveOn()) translateNow({ live: true });
}

function setLanguages(source, target, { updateDictionary = true } = {}) {
  rememberTarget(target);
  settings.source = source;
  settings.target = target;
  el.source.value = source;
  el.target.value = target;
  persist();
  updateSwap();
  if (updateDictionary) refreshDictionary();
}

/** Live translation after an edit: at once when a sentence is finished, else after a short pause. */
function scheduleTranslate(inputEvent) {
  clearTimeout(typingTimer);
  // The Live delay from Settings (0.2-4 s), the same for every model.
  const delay = translateDelay(inputEvent.inputType, inputEvent.data, settings.livePauseMs);
  if (delay === 0) translateNow({ typing: true });
  else typingTimer = setTimeout(() => translateNow({ typing: true }), delay);
}

/** A longer pause in typing: settle a history step and, in live mode, refresh the dictionary. */
function settleTyping() {
  recordHistory();
  if (liveOn()) lookupInput(el.input.value);
}

function persist() {
  saveSettings(localStorage, settings);
  syncIpaToggle(); // languages may have changed
}

/** Builds a language list: the user's pinned languages first, then the rest. The choice is kept. */
function fillLanguages(select, withAuto) {
  const value = select.value;
  const autoLabel = select.querySelector('option[value="auto"]')?.textContent ?? "Auto-detect";
  select.replaceChildren();
  if (withAuto) select.append(new Option(autoLabel, "auto"));
  const pinned = document.createElement("optgroup");
  pinned.label = "Pinned";
  for (const l of settings.pinned) pinned.append(new Option(l, l));
  const all = document.createElement("optgroup");
  all.label = "All languages";
  // Alphabetical, so an unpinned language goes back to its place.
  const rest = config.languages.filter((l) => !settings.pinned.includes(l)).sort((a, b) => a.localeCompare(b, "en"));
  for (const l of rest) all.append(new Option(l, l));
  select.append(pinned, all);
  if (value) select.value = value;
}

/** The pin in a language list: pinned languages sit at the top of both lists, in the order pinned. */
function togglePin(language) {
  settings.pinned = settings.pinned.includes(language)
    ? settings.pinned.filter((l) => l !== language)
    : [...settings.pinned, language];
  persist();
  fillLanguages(el.source, true);
  fillLanguages(el.target, false);
}

function renderEffort() {
  const model = activeModel();
  el.effort.replaceChildren();
  // A model with one fixed level has nothing to choose (advanced-mode models have one).
  el.effort.hidden = model.efforts.length < 2;
  for (const level of model.efforts) {
    const b = document.createElement("button");
    b.type = "button";
    b.role = "radio";
    b.textContent = EFFORT_LABELS[level] ?? level;
    b.title = level === model.recommended ? `Reasoning: ${level} (recommended)` : `Reasoning: ${level}`;
    b.setAttribute("aria-checked", String(settings.effort[model.id] === level));
    if (level === model.recommended) b.classList.add("recommended");
    b.addEventListener("click", () => {
      settings.effort[model.id] = level;
      syncAlternatives();
      persist();
      renderEffort();
      autoTranslate();
    });
    el.effort.append(b);
  }
}

const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
// Keep in sync with the mobile media query in app.css.
const mobileLayout = window.matchMedia("(max-width: 760px), (max-height: 500px) and (orientation: landscape) and (pointer: coarse)");

/** Mobile always follows the system. Keep the saved choice for the desktop layout. */
function shownTheme() {
  if (!mobileLayout.matches && settings.theme !== "system") return settings.theme;
  return systemDark.matches ? "dark" : "light";
}

function applyTheme() {
  document.documentElement.dataset.theme = mobileLayout.matches ? "system" : settings.theme;
  // Two states only: the button shows the theme on screen, a click switches to the other one.
  const shown = shownTheme();
  // The installed app's status bar takes the page colour, so it follows the theme too.
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", shown === "dark" ? "#0d0e11" : "#f3f4f6");
  el.theme.innerHTML = THEME_ICONS[shown];
  el.theme.title = shown === "dark" ? "Dark theme: switch to light" : "Light theme: switch to dark";
  el.theme.setAttribute("aria-label", el.theme.title);
}

/** The input grows with its text (no inner scroll); the page scrolls instead. */
function fitInput() {
  // Measured unstretched, so the height is the text's own; flex then fills the rest of the pane
  // when the translation beside it is longer.
  el.input.style.flex = "none";
  el.input.style.height = "auto";
  el.input.style.height = `${el.input.scrollHeight}px`;
  el.input.style.flex = "";
}

function updateCount() {
  syncAlternatives();
  renderLookupMode();
  const text = el.input.value.trim();
  el.input.closest(".panes").toggleAttribute("data-empty", !text);
  fitInput();
  const n = el.input.value.length;
  // The limit is its own span: a narrow input pane hides it (app.css), unless the text is over it.
  const limit = document.createElement("span");
  limit.className = "count-limit";
  limit.textContent = ` / ${MAX_CHARS.toLocaleString("en-US")}`;
  el.count.replaceChildren(n.toLocaleString("en-US"), limit);
  el.count.classList.toggle("over", n > MAX_CHARS);
  el.count.style.color = n > MAX_CHARS ? "var(--error)" : "";
  el.clear.hidden = n === 0;
  el.speakSource.hidden = n === 0;
}

// Voice input, phrase by phrase: while recording, every phrase that ends in a pause is turned into
// text, put at the cursor and translated, so the translation follows the speaker.
const MAX_RECORDING_MS = 10 * 60 * 1000; // one dictation session; each phrase is sent on its own
const recorder = createRecorder({ autoStopSilenceMs: DICTATION_AUTO_STOP_MS });
let recordingTimer;
let inputNoticeTimer;
let session = 0; // a new recording or a cancel makes answers from an older one stale
let sent = 0; // phrases sent in this session
let nextToInsert = 0; // phrases go in in the order they were spoken, whatever order answers arrive in
const answers = new Map(); // phrase number -> text ("" when nothing usable came back)
let heardAny = false;
// Interim text of the phrase being spoken: one request at a time, shown until that phrase's final
// text is sent (OpenRouter has no streaming speech-to-text, checked 2026-12-13).
let interimText = "";
let interimBusy = false;
/** Last characters of the interim text, so the newest words stay visible on one line. */
const INTERIM_CHARS = 70;

function setMic(state, title) {
  const panes = el.input.closest(".panes");
  if (state === "idle") panes.removeAttribute("data-dictating-from-empty");
  else if (panes.hasAttribute("data-empty")) panes.setAttribute("data-dictating-from-empty", "");
  el.mic.dataset.state = state;
  el.mic.title = title;
  el.mic.setAttribute("aria-label", title);
  updateDictationStatus();
}

function updateDictationStatus() {
  const status = $("dictation-status");
  const state = el.mic.dataset.state;
  status.hidden = state === "idle";
  if (status.hidden) return;

  const label = $("dictation-status-text");
  const interim = state === "recording" && interimText;
  const shown = interimText.length > INTERIM_CHARS ? `…${interimText.slice(-INTERIM_CHARS)}` : interimText;
  const text = interim
    ? shown
    : sent > nextToInsert
      ? "Recognizing speech…"
      : state === "recording" ? "Listening…" : el.mic.title;
  label.classList.toggle("interim", Boolean(interim));
  if (label.textContent !== text) label.textContent = text;
}

function inputNotice(text) {
  clearTimeout(inputNoticeTimer);
  const notice = $("input-notice");
  notice.textContent = text;
  notice.hidden = false;
  inputNoticeTimer = setTimeout(() => { notice.hidden = true; }, 4000);
}

async function toggleMic() {
  const state = el.mic.dataset.state;
  if (state === "busy") return;
  if (state === "recording") return finishRecording();
  const mine = ++session;
  sent = 0;
  nextToInsert = 0;
  answers.clear();
  heardAny = false;
  interimText = "";
  // Busy while the mic opens, so a second click cannot open a second stream.
  setMic("busy", "Opening the microphone…");
  try {
    await recorder.start(sendPhrase, finishRecording, sendPartial);
  } catch (e) {
    if (mine !== session) return;
    setMic("idle", "Dictate");
    const denied = e && (e.name === "NotAllowedError" || e.name === "SecurityError");
    inputNotice(denied ? "Microphone access is blocked" : "No microphone found");
    return;
  }
  if (mine !== session) return;
  setMic("recording", "Stop dictation");
  recordingTimer = setTimeout(finishRecording, MAX_RECORDING_MS);
}

/** The /api/transcribe URL for the chosen source language and the advanced-mode model. */
function transcribeUrl() {
  // The chosen source language goes along so the model does not guess it; auto-detect sends none.
  const params = [settings.autoSource ? "" : `language=${encodeURIComponent(settings.source)}`, sttQuery(settings)].filter(Boolean).join("&");
  return `/api/transcribe${params ? `?${params}` : ""}`;
}

/**
 * Interim transcript of phrase `id` while it is still spoken. Skipped while one is in flight; an
 * answer that comes after the phrase's final text was sent (sent >= id) is dropped.
 */
function sendPartial(wav, id) {
  if (interimBusy) return;
  const mine = session;
  interimBusy = true;
  apiFetch(transcribeUrl(), { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav })
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null)
    .then((body) => {
      interimBusy = false;
      if (mine !== session || sent >= id || typeof body?.text !== "string") return;
      interimText = body.text.trim();
      updateDictationStatus();
    });
}

/** Sends one phrase for transcription; its text goes in once every earlier phrase is in. */
function sendPhrase(wav) {
  const mine = session;
  const seq = sent++;
  interimText = ""; // the final text of this phrase replaces its interim text
  el.mic.classList.add("working");
  updateDictationStatus();
  apiFetch(transcribeUrl(), { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav })
    .then(async (res) => {
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
      return typeof body.text === "string" ? body.text : "";
    })
    .catch((e) => {
      if (mine === session) inputNotice(e instanceof TypeError ? "Network error" : e.message);
      return "";
    })
    .then((text) => {
      if (mine !== session) return;
      answers.set(seq, text);
      drain();
    });
}

/** Inserts every phrase whose turn has come; ends the session when stopped and nothing is pending. */
function drain() {
  while (answers.has(nextToInsert)) {
    const text = answers.get(nextToInsert);
    answers.delete(nextToInsert);
    nextToInsert++;
    if (text.trim()) {
      heardAny = true;
      insertDictation(text.trim());
    }
  }
  const pending = sent - nextToInsert;
  el.mic.classList.toggle("working", pending > 0);
  if (el.mic.dataset.state === "busy" && pending === 0) {
    setMic("idle", "Dictate");
    if (!heardAny) inputNotice("No speech heard");
  } else {
    updateDictationStatus();
  }
}

function cancelRecording() {
  clearTimeout(recordingTimer);
  recorder.cancel();
  session++;
  answers.clear();
  interimText = "";
  el.mic.classList.remove("working");
  setMic("idle", "Dictate");
}

function finishRecording() {
  clearTimeout(recordingTimer);
  const last = recorder.stop();
  setMic("busy", "Turning speech into text…");
  if (last) sendPhrase(last);
  drain();
}

/** Puts dictated text at the cursor (with a space where needed) and translates like a paste. */
function insertDictation(text) {
  const { value, selectionStart: a, selectionEnd: b } = el.input;
  const before = value.slice(0, a);
  const after = value.slice(b);
  const lead = before && !/\s$/.test(before) ? " " : "";
  const tail = after && !/^\s/.test(after) ? " " : "";
  el.input.value = before + lead + text + tail + after;
  const caret = (before + lead + text).length;
  el.input.setSelectionRange(caret, caret);
  if (matchMedia("(pointer: fine)").matches) el.input.focus();
  updateCount();
  updateHistoryButtons();
  // The previous translation stays, dimmed, until the one with the new phrase arrives.
  if (liveOn()) translateNow({ keepOutput: true, live: true });
  else recordHistory();
}

/** The model translations go to: the main picker's, or the advanced-mode one (any OpenRouter model). */
function activeModel() {
  const { model } = requestModel(settings);
  return config.models.find((m) => m.id === model) ?? { id: model, label: model, efforts: ["none"], live: true, raw: true, custom: true };
}

/** Where Live is remembered: per listed model, one shared key for advanced-mode models. */
function liveKey() {
  const model = activeModel();
  return model.custom ? CUSTOM_LIVE_KEY : model.id;
}

function modelAllowsLive() {
  // "Live for every model" in Settings opens Live for Terra and Sol too (they cost more per request).
  return ownKey.liveAll() || activeModel().live !== false;
}

/** Live translation is on: the switch is on and the model allows it. */
function liveOn() {
  return settings.live[liveKey()] === true && modelAllowsLive();
}

function updateLive() {
  const allowed = modelAllowsLive();
  el.live.checked = liveOn();
  el.live.disabled = !allowed;
  el.live.closest("label").hidden = !allowed;
  el.translate.hidden = liveOn();
  el.sendKey.hidden = liveOn();
}

const KEYBOARD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"/></svg>';
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Whether the chosen model may use the Raw style (a model that handles it badly loses it). */
function modelAllowsRaw() {
  return activeModel().raw !== false;
}

/** The style in use: a saved Raw falls back to Chat on a model without Raw, and comes back with Terra. */
function currentStyle() {
  return settings.style === "raw" && !modelAllowsRaw() ? "chat" : settings.style;
}

const STYLE_NAMES = { normal: "Normal", chat: "Chat", raw: "Raw" };

function updateChatStyle() {
  const style = currentStyle();
  el.chatStyle.dataset.style = style;
  el.chatStyle.title = `Translation style: ${STYLE_NAMES[style]}`;
  el.chatStyle.setAttribute("aria-label", el.chatStyle.title);
  const rawAllowed = modelAllowsRaw();
  for (const item of el.styleList.querySelectorAll("[data-style]")) {
    item.setAttribute("aria-checked", String(item.dataset.style === style));
    if (item.dataset.style === "raw") item.disabled = !rawAllowed;
  }
  $("raw-note").textContent = rawAllowed ? "Casual, like a native texting a friend" : "Only with Terra or Sol";
  // Address applies to Normal and Chat; Raw is chat with friends, always informal.
  el.chatStyle.dataset.formality = style === "raw" ? "auto" : settings.formality;
  const row = $("address-row");
  row.setAttribute("aria-disabled", String(style === "raw"));
  row.title = style === "raw" ? "Raw is always informal" : "Form of address: ты or вы, du or Sie";
  const shown = shownFormality(style, settings.formality);
  for (const item of row.querySelectorAll("[data-formality]")) {
    item.setAttribute("aria-checked", String(item.dataset.formality === shown));
    item.setAttribute("aria-disabled", String(style === "raw"));
  }
}

function setStyleMenu(open) {
  el.styleList.hidden = !open;
  el.chatStyle.setAttribute("aria-expanded", String(open));
  if (open) placeStyleMenu();
}

/** Above the button when it fits, else below; kept inside the window. */
function placeStyleMenu() {
  const r = el.chatStyle.getBoundingClientRect();
  const { offsetWidth: w, offsetHeight: h } = el.styleList;
  const gap = 6;
  const above = r.top - h - gap >= gap || r.bottom + h + gap > innerHeight;
  el.styleList.style.left = `${Math.max(gap, Math.min(r.right - w, innerWidth - w - gap))}px`;
  el.styleList.style.top = `${above ? Math.max(gap, r.top - h - gap) : r.bottom + gap}px`;
}

/** The Translate button names the key that sends; the keyboard button next to it switches it. */
function updateSendKey() {
  const keys = settings.enterSends ? "Enter" : MAC ? "⌘ Enter" : "Ctrl Enter";
  el.translate.title = `Translate (${keys})`;
  let kbd = el.translate.querySelector("kbd");
  if (!kbd) {
    kbd = document.createElement("kbd");
    el.translate.append(" ", kbd);
  }
  kbd.textContent = keys;
  const other = settings.enterSends ? (MAC ? "⌘+Enter" : "Ctrl+Enter") : "Enter (Shift+Enter: new line)";
  el.sendKey.title = `Send with ${other}`;
  el.sendKey.setAttribute("aria-label", el.sendKey.title);
  el.sendKey.setAttribute("aria-pressed", String(settings.enterSends));
}

/**
 * The list language auto-detect found for the current text, or null. The model's plain "English"
 * becomes the English variant used before, else US.
 */
function detectedSource() {
  if (!lastDetected) return null;
  if (lastDetected.startsWith("English")) return settings.prevTarget?.startsWith("English") ? settings.prevTarget : "English (US)";
  return listLanguage(lastDetected);
}

/** Swap works with a chosen source, and with auto-detect once the language is known (DeepL). */
function updateSwap() {
  el.swap.disabled = settings.source === "auto" && !detectedSource();
}

/** Use the regular paste path so Live and manual mode keep their own behavior. */
async function pasteSource() {
  const before = el.input.value;
  if (before.trim()) return;
  let text;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    if (el.input.value !== before) return;
    el.input.focus();
    inputNotice("Touch and hold the text field to paste.");
    return;
  }
  if (el.input.value !== before) return;
  if (!text.trim()) {
    inputNotice("No text on the clipboard.");
    return;
  }
  el.input.value = text;
  el.input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" }));
}

function bind() {
  let pasted = false;
  $("paste-source").addEventListener("click", pasteSource);
  el.input.addEventListener("paste", () => (pasted = true));
  el.input.addEventListener("input", (e) => {
    ipa.clear();
    updateCount();
    // A pause in typing settles a history step, even with live translation off.
    clearTimeout(historyTimer);
    historyTimer = setTimeout(settleTyping, TYPING_PAUSE_MS);
    updateHistoryButtons();
    if (!el.input.value.trim()) {
      pasted = false;
      translateNow(); // clears the output, sends nothing
    } else if (pasted || e.inputType === "insertFromPaste") {
      pasted = false;
      liveDraft = null;
      autoTranslate();
    } else if (liveOn()) {
      scheduleTranslate(e);
    } else {
      clearTimeout(typingTimer);
    }
  });
  // Ctrl+Enter (Cmd+Enter on a Mac) translates from anywhere on the page, not only from the input.
  document.addEventListener("keydown", (e) => {
    if ($("translation-history").open || document.querySelector(".terms[open]")) return;
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.repeat) {
      e.preventDefault();
      translateNow();
    }
  });
  // With Live off and Enter chosen as the send key, a plain Enter in the input translates; Shift+Enter
  // (or any modifier) keeps making a new line, and Enter while an IME is composing is left alone.
  el.input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || liveOn() || !settings.enterSends) return;
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat) return;
    e.preventDefault();
    translateNow();
  });
  el.chatStyle.addEventListener("click", () => setStyleMenu(el.styleList.hidden));
  el.styleList.addEventListener("click", (e) => {
    const address = e.target.closest("[data-formality]");
    if (address) {
      // The menu stays open: style and address are often picked together.
      if (currentStyle() === "raw" || address.dataset.formality === settings.formality) return;
      settings.formality = address.dataset.formality;
      persist();
      updateChatStyle();
      if (el.input.value.trim()) translateNow(); // show the text in the new form of address at once
      return;
    }
    const item = e.target.closest("[data-style]");
    if (!item || item.disabled) return;
    const changed = item.dataset.style !== currentStyle();
    settings.style = item.dataset.style;
    persist();
    updateChatStyle();
    setStyleMenu(false);
    if (changed && el.input.value.trim()) translateNow(); // show the text in the new style at once
  });
  document.addEventListener("click", (e) => {
    if (!el.styleList.hidden && !e.target.closest(".style-menu")) setStyleMenu(false);
  });
  // A fixed menu would float away from its button: scrolling or resizing closes it.
  addEventListener("scroll", () => setStyleMenu(false), { passive: true, capture: true });
  addEventListener("resize", () => setStyleMenu(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !el.styleList.hidden) {
      setStyleMenu(false);
      el.chatStyle.focus();
    }
  });
  el.sendKey.addEventListener("click", () => {
    settings.enterSends = !settings.enterSends;
    persist();
    updateSendKey();
    el.input.focus();
  });

  el.source.addEventListener("change", () => {
    autoSwitchedFor = null; // a choice made by hand lets auto-detect switch the target again
    settings.source = el.source.value;
    // Picking Auto-detect turns detection on; picking a language by hand turns it off.
    settings.autoSource = settings.source === "auto";
    showDetected(null);
    persist();
    updateSwap();
    refreshDictionary();
    autoTranslate();
  });
  el.target.addEventListener("change", () => {
    autoSwitchedFor = null;
    rememberTarget(el.target.value);
    settings.target = el.target.value;
    persist();
    refreshDictionary();
    autoTranslate();
  });
  el.swap.addEventListener("click", () => {
    if (settings.source === "auto") {
      // Auto-detect stays on: the translation becomes the text and the detected language the target.
      const detected = detectedSource();
      if (!detected || detected === settings.target) return;
      rememberTarget(detected);
      settings.target = detected;
      el.target.value = detected;
      if (lastRunDone && el.output.textContent) el.input.value = el.output.textContent;
      ipa.clear(); // the text moved sides: the old line belongs to neither
      persist();
      updateCount();
      refreshDictionary({ swapped: true });
      autoTranslate();
      return;
    }
    rememberTarget(settings.source);
    [settings.source, settings.target] = [settings.target, settings.source];
    el.source.value = settings.source;
    el.target.value = settings.target;
    // Only a finished translation becomes the new source; a partial or failed one is left behind.
    if (lastRunDone && el.output.textContent) el.input.value = el.output.textContent;
    ipa.clear();
    persist();
    updateCount();
    refreshDictionary({ swapped: true });
    autoTranslate();
  });
  el.model.addEventListener("change", () => {
    autoSwitchedFor = null;
    if (el.model.selectedOptions[0]?.dataset.custom) return; // the advanced-mode entry is chosen in Settings
    // Picking a listed model leaves the advanced-mode translation model.
    if (settings.advanced && settings.customText) {
      settings.customText = "";
      syncAdvancedModel();
    }
    settings.model = el.model.value;
    syncAlternatives();
    persist();
    renderEffort();
    // Drop any scheduled translation from the previously selected model.
    clearTimeout(typingTimer);
    updateLive();
    updateChatStyle(); // Raw is not offered on every model
    autoTranslate();
  });
  el.suggestBtn.addEventListener("click", () => {
    if (!suggestion) return;
    setLanguages(suggestion.source, suggestion.target);
    translateNow();
  });
  el.live.addEventListener("change", () => {
    settings.live[liveKey()] = el.live.checked; // each model keeps its own choice
    if (!el.live.checked) clearTimeout(typingTimer); // a pending auto-translation must not fire
    persist();
    updateLive();
    if (liveOn()) translateNow({ live: true });
  });
  el.translate.addEventListener("click", () => translateNow());
  el.mic.addEventListener("click", toggleMic);
  window.addEventListener("resize", fitInput); // line wrapping changes with the width
  systemDark.addEventListener("change", applyTheme); // still following the system: keep the icon in step
  mobileLayout.addEventListener("change", () => {
    applyTheme();
    alternatives.clear();
    syncLookup();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("translation-history").open && el.mic.dataset.state === "recording") cancelRecording();
  });
  el.lookupMode.addEventListener("click", () => {
    if (!mobileLayout.matches) return;
    mobileLookup = usesMobileAlternatives() ? "dictionary" : "alternatives";
    syncLookup();
  });
  el.undo.addEventListener("click", () => {
    clearTimeout(historyTimer);
    restoreText(history.undo(el.input.value));
  });
  el.redo.addEventListener("click", () => restoreText(history.redo()));
  // Dictionary: the word clicked (or a phrase selected) in the input or in the translation.
  el.input.addEventListener("mouseup", (event) => {
    if (usesMobileAlternatives()) return;
    const { selectionStart: a, selectionEnd: b, value } = el.input;
    const term = a !== b ? value.slice(a, b) : inputWordAtPoint(el.input, event);
    const source = inputSource();
    lookupClicked(term, source, inputTarget(source), "input");
  });
  el.output.addEventListener("click", (event) => {
    if (!mobileLayout.matches || usesMobileAlternatives()) return alternatives.click(event);
    if (!lastPayload) return;
    const sel = window.getSelection();
    if (!sel?.rangeCount || !el.output.contains(sel.anchorNode) || !el.output.contains(sel.focusNode)) return;
    const offset = textOffset(el.output, sel.anchorNode, sel.anchorOffset);
    const term = sel.isCollapsed ? wordAtPoint(el.output, offset, event) : sel.toString();
    lookupOutputWord(term);
  });
  // Editing the translation by hand: copy and speech follow what is in the pane.
  el.output.addEventListener("input", () => {
    ipa.clear();
    alternatives.activate();
    if (el.speakOutput.dataset.state !== "idle") speaker.stop();
    const has = el.output.textContent.trim() !== "";
    el.copy.hidden = !has;
    el.speakOutput.hidden = !has;
  });
  el.voice.addEventListener("change", () => {
    settings.voice = el.voice.value;
    persist();
  });
  // A selected part is read alone, else the whole pane. The selection is taken on pointerdown: on
  // some browsers the click itself collapses a page selection. Keyboard presses read it on click.
  const picked = { source: null, output: null };
  const sourceSelection = () => textareaSelection(el.input);
  const outputSelection = () => elementSelection(el.output, getSelection());
  el.speakSource.addEventListener("pointerdown", () => (picked.source = sourceSelection()));
  el.speakOutput.addEventListener("pointerdown", () => (picked.output = outputSelection()));
  el.speakSource.addEventListener("click", () => {
    const part = picked.source ?? sourceSelection();
    picked.source = null;
    toggleSpeech("source", part || el.input.value, inputSource());
  });
  el.speakOutput.addEventListener("click", () => {
    const part = picked.output ?? outputSelection();
    picked.output = null;
    if (lastRunDone) toggleSpeech("output", part || el.output.textContent, lastPayload ? lastPayload.target : settings.target);
  });
  el.theme.addEventListener("click", () => {
    if (mobileLayout.matches) return;
    settings.theme = shownTheme() === "dark" ? "light" : "dark";
    persist();
    applyTheme();
  });
  el.clear.addEventListener("click", () => {
    el.input.value = "";
    updateCount();
    translateNow();
    el.input.focus();
  });
  el.copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(el.output.textContent);
      el.copy.innerHTML = CHECK_ICON;
      el.copy.classList.add("done");
      el.copy.title = "Copied";
    } catch {
      el.copy.title = "Copy failed";
    }
    setTimeout(() => {
      el.copy.innerHTML = COPY_ICON;
      el.copy.classList.remove("done");
      el.copy.title = "Copy translation";
    }, 1200);
  });
  el.retry.addEventListener("click", () => {
    if (!lastPayload) return;
    if (chunkMode) {
      chunkPayloadKey = null;
      translateChunks(lastPayload, splitChunks(lastPayload.text), lastArchiveGroup);
      return;
    }
    runner.run(lastPayload, { force: true });
    resetOutput();
    el.output.classList.add("pending");
  });
}

// Conversation screen: two people, two languages, spoken translation (conversation.js).
const convo = {
  screen: $("convo"), log: $("convo-log"), statusText: $("convo-status-text"), wave: $("convo-wave"),
  a: $("convo-a"), b: $("convo-b"),
  micA: $("convo-mic-a"), micB: $("convo-mic-b"), pickers: false,
};
const convoRecorder = createRecorder();

async function convoTranscribe(wav, language) {
  const model = sttQuery(settings);
  const res = await apiFetch(`/api/transcribe?language=${encodeURIComponent(language)}${model ? `&${model}` : ""}`, {
    method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return typeof body.text === "string" ? body.text : "";
}

async function convoTranslate(text, from, to) {
  // The chosen model and effort; the spoken style stays normal (chat and raw are for typing).
  // spoken: numbers come back as words, so the speech engine reads them in the right language.
  const payload = withTerms({ text, source: from, target: to, ...requestModel(settings), spoken: true }, glossary);
  let out = "";
  let error = null;
  await postTranslate(apiFetch, payload, undefined, (e) => {
    if (e.t) out += e.t;
    if (e.error) error = e.error;
  });
  if (error && !out.trim()) throw new Error(error);
  return out;
}

function convoTurn(turn) {
  let item = convo.log.querySelector(`[data-turn="${turn.id}"]`);
  if (!item) {
    convo.log.querySelector(".convo-empty")?.remove();
    $("convo-clear").disabled = false;
    item = document.createElement("div");
    item.className = "convo-turn";
    item.dataset.turn = String(turn.id);
    item.dataset.side = turn.side;
    convo.log.append(item);
  }
  const translation = document.createElement("p");
  translation.className = "convo-translation";
  translation.textContent = turn.error ?? (turn.translation || "…");
  if (turn.error) translation.classList.add("bad");
  const original = document.createElement("p");
  original.className = "convo-original";
  original.textContent = turn.original;
  item.replaceChildren(translation, original);
  if (turn.translation) {
    const replay = document.createElement("button");
    replay.type = "button";
    replay.className = "text-btn convo-replay";
    replay.textContent = "Play again";
    replay.addEventListener("click", () => speaker.speak(turn.translation, turn.to, "convo", convoVoiceFor(turn.to)));
    item.append(replay);
  }
  item.scrollIntoView({ block: "end", behavior: "smooth" });
}

/**
 * Each side picks the voice the other person hears it in: side A speaks
 * Russian with a male voice, so the English translation of A is read in that male voice.
 * A translation is in the other side's language, so its voice is the speaker's, not the listener's.
 */
function convoVoiceFor(language) {
  return language === settings.convoB ? settings.convoVoiceA : settings.convoVoiceB;
}

const CONVO_EMPTY = "Each person taps the button of their language, speaks, and taps again. The translation shows here and is read aloud.";

function clearConversation() {
  conversation.cancel();
  const empty = document.createElement("p");
  empty.className = "convo-empty";
  empty.textContent = CONVO_EMPTY;
  convo.log.replaceChildren(empty);
  setConvoStatus("", false);
  $("convo-clear").disabled = true;
}

function setConvoStatus(note, showWave) {
  if (convo.statusText.textContent !== note) convo.statusText.textContent = note;
  convo.wave.hidden = !showWave;
}

function convoState(side, state, note, showWave) {
  const mic = side === "a" ? convo.micA : convo.micB;
  mic.dataset.state = state;
  // While one side talks, the other waits.
  const other = side === "a" ? convo.micB : convo.micA;
  other.disabled = state !== "idle";
  setConvoStatus(note, showWave);
}

const conversation = createConversation({
  recorder: convoRecorder,
  transcribe: convoTranscribe,
  translate: convoTranslate,
  // Reading aloud can be switched off in the screen's header; "Play again" still works.
  speak: (text, language) => settings.convoSpeak && speaker.speak(text, language, "convo", convoVoiceFor(language)),
  stopSpeech: () => speaker.stop(),
  languages: () => ({ a: settings.convoA, b: settings.convoB }),
  onTurn: convoTurn,
  onState: convoState,
});

const SPEAK_ON_ICON = SPEAKER_ICON;
const SPEAK_OFF_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/></svg>';

function updateConvoSpeak() {
  const b = $("convo-speak");
  b.innerHTML = settings.convoSpeak ? SPEAK_ON_ICON : SPEAK_OFF_ICON;
  b.setAttribute("aria-pressed", String(settings.convoSpeak));
  b.title = settings.convoSpeak ? "Reading translations aloud: tap to turn off" : "Translations are not read aloud: tap to turn on";
  b.setAttribute("aria-label", b.title);
}

function updateConvoLabels() {
  convo.micA.setAttribute("aria-label", `Speak ${settings.convoA}`);
  convo.micB.setAttribute("aria-label", `Speak ${settings.convoB}`);
}

function openConversation() {
  if (el.mic.dataset.state === "recording") cancelRecording(); // one microphone at a time
  speaker.stop();
  fillLanguages(convo.a, false);
  fillLanguages(convo.b, false);
  if (!convo.pickers) {
    const options = { search: true, searchLabel: "Search languages", className: "picker-lang", aliases: LANGUAGE_ALIASES };
    createPicker(convo.a, options);
    createPicker(convo.b, options);
    for (const id of ["convo-voice-a", "convo-voice-b"]) {
      for (const v of config.voices ?? []) $(id).append(new Option(v.label, v.id));
      createPicker($(id), { className: "picker-voice" });
    }
    convo.pickers = true;
  }
  $("convo-voice-a").value = settings.convoVoiceA;
  $("convo-voice-b").value = settings.convoVoiceB;
  // Setting the value also updates the picker button (picker.js wraps select.value).
  convo.a.value = settings.convoA;
  convo.b.value = settings.convoB;
  updateConvoLabels();
  updateConvoSpeak();
  convo.screen.hidden = false;
  document.body.classList.add("convo-open");
}

function closeConversation() {
  conversation.cancel();
  convo.screen.hidden = true;
  document.body.classList.remove("convo-open");
}

function bindConversation() {
  $("convo-btn").addEventListener("click", openConversation);
  $("convo-close").addEventListener("click", closeConversation);
  $("convo-clear").addEventListener("click", clearConversation);
  for (const [id, key] of [["convo-voice-a", "convoVoiceA"], ["convo-voice-b", "convoVoiceB"]]) {
    $(id).addEventListener("change", () => {
      settings[key] = $(id).value;
      persist();
    });
  }
  $("convo-speak").addEventListener("click", () => {
    settings.convoSpeak = !settings.convoSpeak;
    if (!settings.convoSpeak) speaker.stop();
    persist();
    updateConvoSpeak();
  });
  convo.micA.addEventListener("click", () => conversation.press("a"));
  convo.micB.addEventListener("click", () => conversation.press("b"));
  for (const [select, key] of [[convo.a, "convoA"], [convo.b, "convoB"]]) {
    select.addEventListener("change", () => {
      settings[key] = select.value;
      persist();
      updateConvoLabels();
    });
  }
}

async function init() {
  try {
    const res = await fetch("/api/config");
    if (!res.ok) throw new Error(String(res.status));
    config = await res.json();
  } catch {
    el.input.closest(".input-pane").insertBefore(el.error, el.input);
    onEvent({ error: "Could not load settings from the server. Reload the page." });
    el.retry.hidden = true;
    return;
  }
  settings = loadSettings(localStorage, config);
  applyTheme();
  fillLanguages(el.source, true);
  fillLanguages(el.target, false);
  el.source.value = settings.source;
  el.target.value = settings.target;
  for (const m of config.models) {
    const option = new Option(m.label, m.id);
    if (m.tag) option.dataset.hint = m.tag;
    el.model.append(option);
  }
  el.model.value = settings.model;
  renderEffort();
  for (const v of config.voices ?? []) el.voice.append(new Option(v.label, v.id));
  el.voice.value = settings.voice;
  const pin = { isPinned: (l) => settings.pinned.includes(l), toggle: togglePin };
  const langPicker = { search: true, searchLabel: "Search languages", className: "picker-lang", aliases: LANGUAGE_ALIASES, pin };
  sourcePicker = createPicker(el.source, langPicker);
  createPicker(el.target, langPicker);
  modelPicker = createPicker(el.model, { className: "picker-model" });
  createPicker(el.voice, { className: "picker-voice" });
  bindSpeechRate();
  bindLiveDelay();
  bindHistoryKeep();
  bindAdvanced();
  syncIpaToggle();
  el.ipaToggle.addEventListener("click", () => {
    if (!ipaUsable()) return; // the tooltip explains; nothing to switch for these languages
    settings.ipa = !settings.ipa;
    persist();
    syncIpaToggle();
    if (settings.ipa && lastRunDone) refreshIpa();
    else ipa.clear();
  });
  el.copy.innerHTML = COPY_ICON;
  // The Translate button names its shortcut, so the mouse is not needed.
  el.sendKey.innerHTML = KEYBOARD_ICON;
  updateSendKey();
  updateChatStyle();
  setSpeakState(el.speakSource, "idle");
  setSpeakState(el.speakOutput, "idle");
  updateSwap();
  updateLive();
  updateCount();
  updateHistoryButtons();
  bind();
  bindConversation();
  bindTerms();
  if (!mobileLayout.matches && matchMedia("(pointer: fine)").matches && document.activeElement === document.body) {
    el.input.focus({ preventScroll: true });
  }
}

// Apply the saved theme before config loads, so the page does not flash.
try {
  const saved = JSON.parse(localStorage.getItem("translator.settings.v1") || "{}");
  if (!mobileLayout.matches && ["light", "dark", "system"].includes(saved.theme)) {
    document.documentElement.dataset.theme = saved.theme;
  }
} catch {
  /* ignore */
}
init();
