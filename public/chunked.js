import { withTerms } from "./glossary.js";
import { postTranslate } from "./requests.js";
import { chunkContext } from "./chunks.js";

// Translates a long text part by part. Each part's translation is cached by its text and settings,
// so after an edit only the parts that changed are sent. A part still on its way is kept when the
// new text still has it, and aborted when it does not. A few parts go at once, in text order.
export function createChunkTranslator(fetchFn, onChange, { concurrency = 4, cacheSize = 500 } = {}) {
  const cache = new Map(); // key -> { text, model, detected }
  const inflight = new Map(); // key -> AbortController
  let job = null; // { base, chunks, keys, error }

  function forChunk({ glossary, ...base }, text) {
    return withTerms({ ...base, text }, { [base.target]: glossary });
  }
  const keyOf = (base, text) => JSON.stringify(forChunk(base, text));

  function remember(key, value) {
    cache.delete(key);
    cache.set(key, value);
    if (cache.size > cacheSize) cache.delete(cache.keys().next().value);
  }

  function notify() {
    if (job) onChange({ chunks: job.chunks, results: job.keys.map((k) => cache.get(k) ?? null), error: job.error });
  }

  /** Translates these parts with base settings { source, target, model, effort }; replaces any earlier job. */
  function start(base, chunks) {
    const keys = chunks.map((c) => keyOf(base, c.text));
    const needed = new Set(keys);
    for (const [k, controller] of inflight) {
      if (needed.has(k)) continue;
      controller.abort();
      inflight.delete(k);
    }
    job = { base, chunks, keys, error: null };
    pump();
    notify();
  }

  function cancel() {
    for (const controller of inflight.values()) controller.abort();
    inflight.clear();
    job = null;
  }

  /** Starts the next parts in text order while there is room; nothing new after an error. */
  function pump() {
    if (!job || job.error) return;
    for (let i = 0; i < job.keys.length && inflight.size < concurrency; i++) {
      const key = job.keys[i];
      if (!cache.has(key) && !inflight.has(key)) launch(i);
    }
  }

  async function launch(i) {
    const { base, chunks, keys } = job;
    const key = keys[i];
    const controller = new AbortController();
    inflight.set(key, controller);
    const payload = forChunk(base, chunks[i].text);
    // The part before, with its translation when it is already known, keeps terms and style the same.
    const context = chunkContext(chunks, i, (j) => cache.get(keys[j])?.text);
    if (context) payload.context = context;

    let text = "";
    let model = "";
    let detected = null;
    let done = false;
    let error = null;
    try {
      await postTranslate(fetchFn, payload, controller.signal, (e) => {
        if ("model" in e) model = e.model;
        else if ("detected" in e) detected = e.detected;
        else if ("t" in e) text += e.t;
        else if ("done" in e) done = true;
        else if ("error" in e) error = e.error;
      });
    } catch {
      if (!controller.signal.aborted) error = "Network error, check your connection";
    }
    if (inflight.get(key) !== controller) return; // aborted: the text no longer has this part
    inflight.delete(key);
    if (!error && !done) error = "Translation stopped halfway. Try again.";
    if (!error) remember(key, { text: text.trim(), model, detected });
    const mine = job && job.keys.includes(key);
    if (mine && error && !job.error) job.error = error;
    pump();
    if (mine) notify();
  }

  return { start, cancel };
}
