import { rangeForOffsets } from "./text-range.js";

// Dictionary panel logic (DeepL style): which text to look up, and one lookup at a time.
const WORD_CHAR = /[\p{L}\p{M}\p{N}'’-]/u;

/** Same rule as the server: one line, at most `maxWords` words and `maxChars` characters. */
export function isTerm(text, { maxChars, maxWords }) {
  const t = (text ?? "").trim();
  return t.length > 0 && t.length <= maxChars && !t.includes("\n") && t.split(/\s+/).length <= maxWords;
}

/** A single word: the only input looked up by itself. A sentence waits for a click on one of its words. */
export function isSingleWord(text, limits) {
  const t = (text ?? "").trim();
  return isTerm(t, limits) && !/\s/.test(t) && /\p{L}/u.test(t);
}

/** Candidate word around a caret. A click in blank space can also place the caret here. */
export function wordRangeAt(text, offset) {
  let start = offset;
  let end = offset;
  while (start > 0 && WORD_CHAR.test(text[start - 1])) start--;
  while (end < text.length && WORD_CHAR.test(text[end])) end++;
  const raw = text.slice(start, end);
  const word = raw.replace(/^['’-]+|['’-]+$/g, "");
  if (!/\p{L}/u.test(word)) return null;
  start += raw.indexOf(word);
  return { word, start, end: start + word.length };
}

export function wordAtPoint(root, offset, { clientX, clientY }) {
  const word = wordRangeAt(root.textContent, offset);
  if (!word) return null;
  const rects = rangeForOffsets(root, word.start, word.end)?.getClientRects() ?? [];
  for (const rect of rects) {
    if (clientX >= rect.left && clientX < rect.right && clientY >= rect.top && clientY < rect.bottom) return word.word;
  }
  return null;
}

/** A textarea exposes a caret offset but its text has no DOM range to measure. */
export function inputWordAtPoint(input, event) {
  const { left, top } = input.getBoundingClientRect();
  const mirror = input.ownerDocument.createElement("div");
  mirror.className = "textarea-hit-test";
  Object.assign(mirror.style, {
    left: `${left + input.clientLeft}px`,
    top: `${top + input.clientTop}px`,
    width: `${input.clientWidth}px`,
    height: `${input.clientHeight}px`,
  });
  mirror.textContent = input.value;
  input.ownerDocument.body.append(mirror);
  mirror.scrollLeft = input.scrollLeft;
  mirror.scrollTop = input.scrollTop;
  try {
    return wordAtPoint(mirror, input.selectionStart, event);
  } finally {
    mirror.remove();
  }
}

/** Dictionary-style IPA label: "[ˈθʌrəli]", or null when there is none. */
export function ipaLabel(ipa) {
  return typeof ipa === "string" && ipa.trim() ? `[${ipa.trim()}]` : null;
}

/**
 * Runs lookups against /api/dictionary. A new lookup aborts the previous one; answers are kept in
 * memory, so looking a word up again is instant and free. onState gets
 * { status: "loading" | "partial" | "done" | "error" | "idle" | "hidden", req, entries?, lang?, error? }.
 * "partial" is an entry still being written (the server streams it); "idle" is the panel with
 * nothing looked up yet (a hint to click a word).
 */
export function createLookup(fetchFn, onState, limit = 100) {
  const cache = new Map();
  let controller = null;
  let shownKey = null;

  async function lookup(req) {
    const key = JSON.stringify(req);
    if (key === shownKey) return;
    shownKey = key;
    controller?.abort();
    controller = null;
    const hit = cache.get(key);
    if (hit) return onState({ status: "done", req, ...hit });

    const own = (controller = new AbortController());
    const fail = (error) => {
      shownKey = null; // let the same lookup be tried again
      onState({ status: "error", req, error });
    };
    const finish = (body) => {
      cache.set(key, body);
      if (cache.size > limit) cache.delete(cache.keys().next().value);
      onState({ status: "done", req, ...body });
    };
    onState({ status: "loading", req });
    try {
      const res = await fetchFn("/api/dictionary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: key,
        signal: own.signal,
      });
      if (!(res.headers.get("Content-Type") ?? "").includes("ndjson")) {
        // Refusals (400, 403, 429) and older servers answer with one JSON body.
        const body = await res.json().catch(() => ({}));
        if (own.signal.aborted) return;
        return res.ok ? finish(body) : fail(body.error || `Request failed (${res.status})`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (own.signal.aborted) return;
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          let event;
          try {
            event = JSON.parse(line);
          } catch {
            continue;
          }
          if (event.partial) onState({ status: "partial", req, ...event.partial });
          else if (event.done) return finish(event.done);
          else if (event.error) return fail(event.error);
        }
      }
      fail("Dictionary answer was cut off. Try again.");
    } catch {
      if (own.signal.aborted) return;
      fail("Network error, check your connection");
    }
  }

  function reset(status) {
    controller?.abort();
    controller = null;
    shownKey = null;
    onState({ status });
  }

  return { lookup, clear: () => reset("hidden"), idle: () => reset("idle") };
}
