// Calls the translator's public API (/api/v1, docs at /docs) with the user's own OpenRouter key.
// Runs in the extension's service worker, so the key never enters a web page.

import { withTerms } from "./glossary.js";

export const DEFAULT_SERVER = "https://translate.aerra.io";

export class ApiError extends Error {
  constructor(status, message, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** getSettings resolves to { server, apiKey, target, style, model } from chrome.storage.local; model "" is the server's default (Terra). */
export function createApi({ fetch, getSettings }) {
  async function call(path, body, { audio = false, settings } = {}) {
    const s = settings ?? await getSettings();
    if (!s.apiKey) throw new ApiError(401, "Add your OpenRouter key in the extension options.", "key_required");
    const base = (s.server || DEFAULT_SERVER).replace(/\/+$/, "");
    let res;
    try {
      res = await fetch(`${base}/api/v1${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${s.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, "Network error. Check your connection.");
    }
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new ApiError(res.status, err?.error ?? `Request failed (${res.status})`, err?.code ?? "");
    }
    return audio ? res.blob() : res.json();
  }

  return {
    /** { translation, detected?, model } */
    async translate(text, opts = {}) {
      const s = await getSettings();
      const model = opts.model ?? s.model;
      const style = opts.style ?? s.style ?? "normal";
      const payload = { text, target: opts.target ?? s.target, style, ...(model ? { model } : {}) };
      const source = opts.source ?? s.source;
      if (source && source !== "auto") payload.source = source;
      if (style !== "raw" && ["formal", "informal"].includes(s.formality)) payload.formality = s.formality;
      return call("/translate", withTerms(payload, s.glossary), { settings: s });
    },
    /** { entry } for one word or a short phrase. */
    async dictionary(term, opts = {}) {
      const s = await getSettings();
      const source = opts.source ?? s.source;
      return call("/dictionary", { term, target: opts.target ?? s.target, ...(source && source !== "auto" ? {source} : {}) });
    },
    /** { ipa } for English text; language is "English (US)" or "English (UK)". */
    ipa: (text, language) => call("/ipa", { text, variant: language }),
    /** An audio Blob. */
    speak: (text, language, voice) => call("/speak", { text, language, ...(voice ? { voice } : {}) }, { audio: true }),
    /** Languages and models, no key needed. */
    async config(signal) {
      const s = await getSettings();
      const base = (s.server || DEFAULT_SERVER).replace(/\/+$/, "");
      const res = await fetch(`${base}/api/v1/config`, { signal });
      if (!res.ok) throw new ApiError(res.status, "Could not reach the translator server.");
      return res.json();
    },
  };
}
