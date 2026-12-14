// Service worker: the only place that calls the translator API (with the user's key), plays speech
// through an offscreen page (page CSPs often block audio from extensions), and routes the context
// menu and keyboard shortcuts to the page's content script.
import { createApi } from "./lib/api.js";
import { getSettings } from "./lib/settings.js";
import { createSpeechControl } from "./lib/speech.js";

const api = createApi({ fetch: (...a) => fetch(...a), getSettings });

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  // removeAll first: an update keeps the old items, and creating an existing id fails.
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: "translate-selection", title: "Show translation (Aerra)", contexts: ["selection"] });
  chrome.contextMenus.create({ id: "replace-in-field", title: "Translate and replace (Aerra)", contexts: ["editable"] });
  if (reason === "install" && !(await getSettings()).apiKey) chrome.runtime.openOptionsPage();
});

/** Sends a message to the tab's content script, injecting it first in tabs opened before install. */
async function toTab(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    return chrome.tabs.sendMessage(tabId, message);
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (tab?.id == null) return;
  if (info.menuItemId === "translate-selection") toTab(tab.id, { type: "show-panel", text: info.selectionText });
  if (info.menuItemId === "replace-in-field") toTab(tab.id, { type: "replace-field" });
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  const tabId = tab?.id ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (tabId == null) return;
  if (command === "translate-selection") toTab(tabId, { type: "show-panel" });
  if (command === "replace-in-field") toTab(tabId, { type: "replace-field" });
});

// ---- Speech through an offscreen document (lib/speech.js keeps its state across worker restarts) ----
function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const speech = createSpeechControl({
  fetchAudio: async (text, language, voice) => {
    const blob = await api.speak(text, language, voice);
    return `data:${blob.type || "audio/mpeg"};base64,${toBase64(await blob.arrayBuffer())}`;
  },
  offscreen: {
    has: () => chrome.offscreen.hasDocument(),
    create: () => chrome.offscreen.createDocument({ url: "offscreen.html", reasons: ["AUDIO_PLAYBACK"], justification: "Read translations aloud" }),
    send: (message) => chrome.runtime.sendMessage(message),
  },
  session: {
    get: async () => (await chrome.storage.session.get("speech")).speech ?? null,
    set: (value) => chrome.storage.session.set({ speech: value }),
  },
  notifyTab: (tabId, state) => chrome.tabs.sendMessage(tabId, { type: "audio-state", state }).catch(() => {}),
});

// Serialize bridge merges and extension edits in the service worker.
let queue = Promise.resolve();
function transact(message, sender) {
  const sync = message.type === "terms-sync-v3";
  if (sync ? (sender.origin !== "https://translate.aerra.io" || sender.frameId !== 0 || sender.tab?.incognito)
           : sender.url !== chrome.runtime.getURL("popup.html")) {
    return Promise.reject(Error("Invalid glossary sender."));
  }
  const task = queue.then(async () => {
    const terms = globalThis.aerraTerms;
    const prev = await terms.readChrome();
    const rows = sync ? terms.merge(prev, terms.clean(message.rows)) : terms.change(prev, message.change);
    if (JSON.stringify(prev) !== JSON.stringify(rows)) await terms.writeChrome(rows);
    return rows;
  });
  queue = task.catch(() => {});
  return task;
}

const HANDLERS = {
  "terms-sync-v3": transact,
  "terms-edit": transact,
  translate: (m) => api.translate(m.text, m.target ? { target: m.target } : {}),
  dictionary: (m) => api.dictionary(m.term),
  ipa: (m) => api.ipa(m.text, m.language),
  speak: (m, sender) => speech.speak(m.text, m.language, sender.tab?.id ?? null, { voice: m.voice, rate: m.rate }),
  audio: (m, sender) => {
    if (m.action === "pause") return speech.pause();
    if (m.action === "resume") return speech.resume(sender.tab?.id ?? null);
    if (m.action === "rate") return speech.setRate(m.rate);
    return speech.stop();
  },
  "open-options": () => chrome.runtime.openOptionsPage(),
};

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  // The offscreen page reports the end of playback; the tab's speaker button goes back to Listen.
  if (message?.type === "audio-ended") {
    speech.ended();
    return false;
  }
  const handler = message?.target === "offscreen" ? null : HANDLERS[message?.type];
  if (!handler) return false;
  Promise.resolve(handler(message, sender))
    .then((data) => reply({ ok: true, data }))
    .catch((e) => reply({ ok: false, error: e?.message ?? "Something went wrong", code: e?.code ?? "", status: e?.status ?? 0 }));
  return true; // answers asynchronously
});
