import { rangeForOffsets, textOffset } from "./text-range.js";

const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "word" }) : null;
const MAX_SELECTION_LENGTH = 500;
const SELECTION_HINT = "Tap a word or select a phrase in the translation.";

function selectionOffsets(output) {
  const selection = output.ownerDocument.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!output.contains(range.startContainer) || !output.contains(range.endContainer)) return null;
  const raw = range.toString();
  const text = raw.trim();
  if (!text) return null;
  const start = textOffset(output, range.startContainer, range.startOffset) + raw.length - raw.trimStart().length;
  return { start, end: start + text.length };
}

function wordOffsets(output, x, y, tolerance) {
  const doc = output.ownerDocument;
  const caret = doc.caretPositionFromPoint?.(x, y);
  const fallback = caret ? null : doc.caretRangeFromPoint?.(x, y);
  const node = caret?.offsetNode ?? fallback?.startContainer;
  if (!node || !output.contains(node)) return null;
  const offset = textOffset(output, node, caret?.offset ?? fallback.startOffset);
  const text = output.textContent;
  const words = segmenter?.segment(text);
  const candidates = words
    ? [words.containing(offset), words.containing(offset - 1)].filter((word) => word?.isWordLike)
    : [...text.matchAll(/[\p{L}\p{M}\p{N}'’-]+/gu)]
      .filter((match) => offset >= match.index && offset <= match.index + match[0].length)
      .map((match) => ({ index: match.index, segment: match[0] }));
  // A tap on the end half of the last letter can resolve to the following caret.
  for (const word of candidates) {
    const start = word.index;
    const end = start + word.segment.length;
    const rects = rangeForOffsets(output, start, end)?.getClientRects() ?? [];
    if ([...rects].some((r) => x >= r.left - tolerance && x < r.right + tolerance && y >= r.top && y < r.bottom)) return { start, end };
  }
  return null;
}

function fitsInRequest(text) {
  return text.length > 0 && text.length <= MAX_SELECTION_LENGTH && !/[\r\n]/.test(text);
}

export function createAlternatives({
  output, panel, status, list, dictionaryButton, isInline, onDictionary, fetchFn, getPayload, getOriginal,
}) {
  const doc = output.ownerDocument;
  const cache = new Map();
  let current = null;
  let automaticTimer;
  let selectionTimer;
  let outputPointer = null;
  let panelPointer = null;

  function show(message, offsets = null) {
    status.textContent = message;
    dictionaryButton.hidden = isInline() || !current;
    panel.hidden = false;
    if (isInline()) return true;
    return positionPanel(offsets);
  }

  function positionPanel(offsets) {
    const gap = 8;
    const { clientWidth, clientHeight } = doc.documentElement;
    const rects = rangeForOffsets(output, offsets.start, offsets.end)?.getClientRects() ?? [];
    const anchor = [...rects].find((rect) => rect.bottom > 0 && rect.top < clientHeight);
    if (!anchor) {
      clear();
      return false;
    }
    const { width, height } = panel.getBoundingClientRect();
    const below = anchor.bottom + gap;
    const above = anchor.top - height - gap;
    const top = below + height > clientHeight - gap && above >= gap ? above : below;
    panel.style.left = `${Math.max(gap, Math.min(anchor.left, clientWidth - width - gap))}px`;
    panel.style.top = `${Math.max(gap, Math.min(top, clientHeight - height - gap))}px`;
    return true;
  }

  function clear() {
    clearTimeout(automaticTimer);
    clearTimeout(selectionTimer);
    current?.controller.abort();
    current = null;
    panel.hidden = true;
    status.textContent = "";
    list.replaceChildren();
  }

  function activate(delay = null) {
    clear();
    if (!isInline()) return;
    const payload = getPayload();
    const text = output.textContent;
    const trimmed = text.trim();
    if (!payload || !trimmed) return;
    show(SELECTION_HINT);
    if (delay === null || !fitsInRequest(trimmed)) return;
    const start = text.length - text.trimStart().length;
    const offsets = { start, end: start + trimmed.length };
    if (delay === 0) return lookup(offsets);
    automaticTimer = setTimeout(() => {
      if (getPayload() === payload && output.textContent === text) lookup(offsets);
    }, delay);
  }

  function isCurrent(request) {
    return current === request && getPayload() === request.payload && output.textContent === request.text;
  }

  function apply(request, replacement) {
    if (!isCurrent(request)) return activate();
    const range = rangeForOffsets(output, request.start, request.end);
    if (!range) return activate();
    output.ownerDocument.getSelection()?.removeAllRanges();
    range.deleteContents();
    range.insertNode(output.ownerDocument.createTextNode(replacement));
    output.normalize();
    output.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function renderOptions(request, options) {
    const { selection, text } = request;
    if (!options.length) {
      show("No alternatives for this selection.", request);
      return;
    }
    for (const option of options) {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "alternative-option";
      button.textContent = option;
      button.addEventListener("click", () => apply(request, option));
      list.append(button);
    }
    show(selection === text.trim() ? "" : selection, request);
  }

  async function lookup(offsets, fromSelection = false) {
    const payload = getPayload();
    if (!offsets || !payload) return;
    const text = output.textContent;
    const { start, end } = offsets;
    const selection = text.slice(start, end);
    if (!selection) return;
    if (current?.payload === payload && !current.failed && current.text === text && current.start === start && current.end === end) {
      current.fromSelection = fromSelection;
      return;
    }
    clear();
    if (!fitsInRequest(selection)) {
      show(`Select up to ${MAX_SELECTION_LENGTH} characters within one paragraph.`, offsets);
      return;
    }
    const controller = new AbortController();
    const request = (current = { payload, text, start, end, selection, controller, fromSelection });
    const body = JSON.stringify({
      selection,
      before: text.slice(Math.max(0, start - 600), start),
      after: text.slice(end, end + 600),
      original: getOriginal(text, start, end),
      target: payload.target,
    });
    const cached = cache.get(body);
    if (cached) return renderOptions(request, cached);
    if (!show("Finding alternatives…", request)) return;
    try {
      const res = await fetchFn("/api/alternatives", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body,
      });
      if (!res.ok) throw new Error("Alternatives request failed");
      const { options } = await res.json();
      if (current !== request) return;
      if (!isCurrent(request)) return activate();
      cache.set(body, options);
      if (cache.size > 32) cache.delete(cache.keys().next().value);
      renderOptions(request, options);
    } catch {
      if (controller.signal.aborted || current !== request) return;
      if (!isCurrent(request)) return activate();
      request.failed = true;
      show("Could not load alternatives. Select the text again to retry.", request);
    }
  }

  function click(event) {
    if (!getPayload()) return;
    const range = selectionOffsets(output);
    if (range) return selectionChanged();
    const word = wordOffsets(output, event.clientX, event.clientY, isInline() ? 2 : 0);
    if (word) lookup(word);
    else if (!isInline()) clear();
  }

  function selectionChanged() {
    clearTimeout(selectionTimer);
    if (!getPayload() || panelPointer !== null) return;
    const range = selectionOffsets(output);
    if (!range) {
      // Focusing an option can collapse native selection before the button's click fires.
      if (current?.fromSelection && !panel.contains(doc.activeElement)) activate();
      return;
    }
    clearTimeout(automaticTimer);
    if (current && (range.start !== current.start || range.end !== current.end)) activate();
    // Wait for the gesture to finish and for native selection handles to settle.
    if (outputPointer === null) selectionTimer = setTimeout(() => lookup(selectionOffsets(output), true), 600);
  }

  doc.addEventListener("selectionchange", selectionChanged);
  dictionaryButton.addEventListener("click", () => {
    if (!current || !isCurrent(current) || isInline()) return;
    onDictionary(current.selection);
    clear();
  });
  doc.addEventListener("pointerdown", (event) => {
    if (!isInline() && !panel.contains(event.target) && !output.contains(event.target)) clear();
  });
  doc.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || isInline()) return;
    if (panel.contains(doc.activeElement)) output.focus({ preventScroll: true });
    clear();
  });
  doc.addEventListener("scroll", () => {
    if (!isInline() && !panel.hidden) clear();
  });
  output.addEventListener("pointerdown", (event) => {
    if (!getPayload()) return;
    outputPointer = event.pointerId;
    clearTimeout(selectionTimer);
  });
  panel.addEventListener("pointerdown", (event) => {
    panelPointer = event.pointerId;
    clearTimeout(selectionTimer);
  });
  const endPointer = (event) => {
    if (event.pointerId === outputPointer) {
      outputPointer = null;
      selectionChanged();
    }
    if (event.pointerId === panelPointer) {
      const pointer = panelPointer;
      setTimeout(() => {
        if (panelPointer === pointer) panelPointer = null;
      }, 0);
    }
  };
  doc.addEventListener("pointerup", endPointer);
  doc.addEventListener("pointercancel", endPointer);

  return { activate, clear, click };
}
