// The extension's settings in chrome.storage.local. The key stays in the extension, never in a page.
import "./term-store.js";
import { DEFAULT_SERVER } from "./api.js";

/** model "": the server's default model (Terra); else a model id from /config or any OpenRouter id. */
/** ipa: the pronunciation line for the English side, on by default (the [ ] button in the panel). */
export const DEFAULTS = { server: DEFAULT_SERVER, apiKey: "", target: "English (US)", source: "auto", style: "normal", formality: "auto", glossary: {}, model: "", ipa: true };
/** What an OpenRouter model id looks like (src/models.ts CUSTOM_MODEL_ID). */
export const MODEL_ID = /^[a-z0-9][a-z0-9._-]*\/[A-Za-z0-9._:~-]{1,120}$/;
export const STYLES = ["normal", "chat", "raw"];

export async function getSettings() {
  const saved = await chrome.storage.local.get(Object.keys(DEFAULTS));
  const terms = globalThis.aerraTerms;
  return { ...DEFAULTS, ...saved, glossary: terms.asPairs(await terms.readChrome()) };
}

export function saveSettings(values) {
  return chrome.storage.local.set(values);
}
