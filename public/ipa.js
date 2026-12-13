// Phrase pronunciation: which side of the screen is English, and its IPA from /api/ipa. Only the
// answer for the latest text is ever shown, so a slow answer cannot land under newer text.
const MAX_CHARS = 600;
const ENGLISH = ["English (US)", "English (UK)"];

/** Which side to transcribe and in which accent, or null when neither side is English. */
export function englishSide({ source, detected, target }) {
  if (ENGLISH.includes(target)) return { side: "output", variant: target };
  const from = source === "auto" ? detected : source;
  if (from === "English") return { side: "input", variant: "English (US)" };
  return ENGLISH.includes(from) ? { side: "input", variant: from } : null;
}

/** False only when neither side can be English; unknown (auto-detect, nothing found yet) counts as maybe. */
export function ipaAvailable({ source, detected, target }) {
  return englishSide({ source, detected, target }) !== null || (source === "auto" && !detected);
}

/**
 * What to transcribe for the translation on screen: the languages it was made with (not the ones
 * picked since), the translation for the output side, the translated text for the input side.
 */
export function ipaRequestFor({ payload, detected, output }) {
  if (!payload) return null;
  const pick = englishSide({ source: payload.source, detected, target: payload.target });
  if (!pick) return null;
  const text = (pick.side === "output" ? output : payload.text).trim();
  return text ? { ...pick, text } : null;
}

/** onState gets { text, ipa } for the text asked last, or null when there is nothing to show. */
export function createIpa(fetchFn, onState, limit = 50) {
  const cache = new Map();
  let controller = null;
  let latest = 0;

  async function show(text, variant) {
    controller?.abort();
    controller = null;
    const call = ++latest;
    if (!text.trim() || text.length > MAX_CHARS) return onState(null);
    const key = `${variant}\n${text}`;
    if (cache.has(key)) return onState({ text, ipa: cache.get(key) });
    const own = (controller = new AbortController());
    let ipa = null;
    try {
      const res = await fetchFn("/api/ipa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, variant }),
        signal: own.signal,
      });
      const body = res.ok ? await res.json().catch(() => ({})) : {};
      if (typeof body.ipa === "string" && body.ipa.trim()) ipa = body.ipa.trim();
    } catch {
      // Network error or aborted: nothing to show.
    }
    if (call !== latest) return;
    if (!ipa) return onState(null);
    cache.set(key, ipa);
    if (cache.size > limit) cache.delete(cache.keys().next().value);
    onState({ text, ipa });
  }

  function clear() {
    controller?.abort();
    controller = null;
    latest++;
    onState(null);
  }

  return { show, clear };
}
