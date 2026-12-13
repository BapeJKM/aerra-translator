// Back / forward through what was typed, in steps a person recognises: one step per text that was
// settled (a typing pause, a paste, a translation, a clear), not one per keystroke.
// The undo stack stays in memory. Saved translations have a separate archive.
export function createHistory(limit = 100) {
  let items = [{ text: "", view: null }];
  let index = 0;

  /** Adds a step unless the text and optional editor view repeat the current one. */
  function record(text, view) {
    const current = items[index];
    if (current.text === text && (view === undefined || JSON.stringify(current.view) === JSON.stringify(view))) return false;
    items = items.slice(0, index + 1);
    items.push({ text, view: view ?? null });
    if (items.length > limit) items.shift();
    index = items.length - 1;
    return true;
  }

  const canUndo = () => index > 0;
  /** True when the text is the step history is on (nothing new to save). */
  const isCurrent = (text) => items[index].text === text;
  const view = () => items[index].view;
  const setView = (value) => { items[index].view = value; };
  const canRedo = () => index < items.length - 1;

  /** Text one step back, or null. Pass the text on screen so an unsettled edit is not lost. */
  function undo(current) {
    if (current !== undefined) record(current);
    if (!canUndo()) return null;
    return items[--index].text;
  }

  function redo() {
    if (!canRedo()) return null;
    return items[++index].text;
  }

  return { record, undo, redo, canUndo, canRedo, isCurrent, view, setView };
}

// Finished translations by request, so stepping back shows the old translation at once and for free.
export function createTranslationCache(limit = 50) {
  const map = new Map();
  return {
    get: (payload) => map.get(JSON.stringify(payload)),
    set(payload, value) {
      const key = JSON.stringify(payload);
      map.delete(key);
      map.set(key, value);
      if (map.size > limit) map.delete(map.keys().next().value);
    },
  };
}

/**
 * True when a live edit still works on the same draft: one text grows from or trims the other, or a
 * fix inside keeps most of it. Select-all and typing something new is a new draft, so it gets its
 * own history entry instead of replacing the previous one.
 */
export function sameDraft(before, after) {
  if (!before || !after) return false;
  let prefix = 0;
  const max = Math.min(before.length, after.length);
  while (prefix < max && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (suffix < max - prefix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
  return prefix + suffix >= Math.ceil(max / 2);
}

const ARCHIVE_KEY = "translator.history.v1";
const ARCHIVE_SIZE_LIMIT = 750_000;
const searchText = (text) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/** How long auto-cleanup keeps an entry, by the History dialog's choice; "off" keeps everything. */
export const HISTORY_KEEP_MS = { day: 86_400_000, week: 7 * 86_400_000, month: 30 * 86_400_000 };
export const HISTORY_KEEP = ["off", "day", "week", "month"];

export function createTranslationArchive(storage, limit = 100, now = () => Date.now()) {
  function read() {
    try {
      const entries = JSON.parse(storage.getItem(ARCHIVE_KEY) ?? "[]");
      if (!Array.isArray(entries)) return [];
      return entries.filter((entry) => entry && [entry.original, entry.translated, entry.source, entry.target]
        .every((field) => typeof field === "string" && field.trim()));
    } catch {
      return [];
    }
  }

  /** auto: the source was auto-detected, so restoring the entry keeps auto-detect on. */
  function record({ original, translated, source, target, auto = false }, group = null) {
    if (!original.trim() || !translated.trim()) return false;
    const samePair = (entry) => entry.original === original && entry.translated === translated &&
      entry.source === source && entry.target === target;
    const older = read().filter((entry) => !(group && entry.group === group) && !samePair(entry));
    const entries = [{ original, translated, source, target, ...(auto ? { auto: true } : {}), group, at: now() }, ...older].slice(0, limit);
    const rows = [];
    let size = 2;
    for (const entry of entries) {
      const row = JSON.stringify(entry);
      size += row.length + 1;
      if (size > ARCHIVE_SIZE_LIMIT) break;
      rows.push(row);
    }
    if (!rows.length) return false;
    try {
      storage.setItem(ARCHIVE_KEY, `[${rows.join(",")}]`);
      return true;
    } catch {
      return false;
    }
  }

  function search(query = "") {
    const term = searchText(query);
    const entries = read();
    if (!term) return entries;
    const words = term.split(" ");
    return entries.filter(({ original, translated, source, target }) => {
      const fields = [original, translated, source, target].map(searchText);
      return words.every((word) => fields.some((field) => field.includes(word)));
    });
  }

  function clear() {
    try {
      storage.removeItem(ARCHIVE_KEY);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Drops entries older than the chosen age; returns how many went. Entries saved before
   * timestamps (2026-12-13) get one now, so their clock starts at the upgrade, not at 1970.
   */
  function prune(keep) {
    const entries = read();
    let stamped = false;
    for (const entry of entries) {
      if (!Number.isFinite(entry.at)) {
        entry.at = now();
        stamped = true;
      }
    }
    const maxAge = HISTORY_KEEP_MS[keep];
    const kept = maxAge ? entries.filter((entry) => now() - entry.at <= maxAge) : entries;
    const removed = entries.length - kept.length;
    if (removed || stamped) {
      try {
        storage.setItem(ARCHIVE_KEY, JSON.stringify(kept));
      } catch {
        return 0;
      }
    }
    return removed;
  }

  return { record, search, clear, prune };
}
