import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module served to the browser
import { createHistory, createTranslationArchive, createTranslationCache, sameDraft } from "../public/history.js";

describe("createHistory", () => {
  it("starts empty with nothing to undo or redo", () => {
    const h = createHistory();
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(false);
    expect(h.undo()).toBeNull();
    expect(h.redo()).toBeNull();
  });

  it("steps back and forward through recorded texts", () => {
    const h = createHistory();
    h.record("one");
    h.record("one two");
    expect(h.undo()).toBe("one");
    expect(h.undo()).toBe("");
    expect(h.undo()).toBeNull();
    expect(h.redo()).toBe("one");
    expect(h.redo()).toBe("one two");
    expect(h.redo()).toBeNull();
  });

  it("does not record the same text twice in a row", () => {
    const h = createHistory();
    expect(h.record("a")).toBe(true);
    expect(h.record("a")).toBe(false);
    expect(h.undo()).toBe("");
  });

  it("drops the steps ahead when something new is typed after going back", () => {
    const h = createHistory();
    h.record("a");
    h.record("b");
    h.undo();
    h.record("c");
    expect(h.canRedo()).toBe(false);
    expect(h.undo()).toBe("a");
  });

  it("saves an unsettled edit before stepping back, so forward returns to it", () => {
    const h = createHistory();
    h.record("a");
    expect(h.undo("a typed more")).toBe("a");
    expect(h.redo()).toBe("a typed more");
  });

  it("tells whether a text is the current step", () => {
    const h = createHistory();
    expect(h.isCurrent("")).toBe(true);
    h.record("a");
    expect(h.isCurrent("a")).toBe(true);
    expect(h.isCurrent("ab")).toBe(false);
  });

  it("keeps at most the limit of steps", () => {
    const h = createHistory(3);
    for (const t of ["a", "b", "c", "d"]) h.record(t);
    expect(h.undo()).toBe("c");
    expect(h.undo()).toBe("b");
    expect(h.undo()).toBeNull();
  });

  it("keeps separate editor views for the same text across undo and redo", () => {
    const h = createHistory();
    const draft = { source: "auto", target: "Russian", autoSource: true, translated: "" };
    const restored = { source: "English (US)", target: "German", autoSource: false, translated: "Hallo" };
    h.record("Hi");
    h.setView(draft);
    expect(h.record("Hi", restored)).toBe(true);
    expect(h.record("Hi", { ...restored })).toBe(false);
    expect(h.undo("Hi")).toBe("Hi");
    expect(h.view()).toEqual(draft);
    expect(h.redo()).toBe("Hi");
    expect(h.view()).toEqual(restored);
  });
});

describe("createTranslationArchive", () => {
  const pair = { source: "Russian", target: "English (US)" };
  const first = { ...pair, original: "Наверстать упущенное", translated: "Catch up" };
  const second = { ...pair, original: "Дай мне знать", translated: "Let me know" };

  function storage() {
    const data = new Map<string, string>();
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, value); },
      removeItem: (key: string) => { data.delete(key); },
    };
  }

  it("keeps completed pairs across reloads and searches both sides", () => {
    const disk = storage();
    const archive = createTranslationArchive(disk);
    archive.record(first);
    archive.record(second);
    const reopened = createTranslationArchive(disk);
    expect(reopened.search("  CATCH up ")).toEqual([expect.objectContaining(first)]);
    expect(reopened.search("знать")).toEqual([expect.objectContaining(second)]);
    expect(reopened.search()).toEqual([expect.objectContaining(second), expect.objectContaining(first)]);
  });

  it("remembers that the source was auto-detected, and only then", () => {
    const archive = createTranslationArchive(storage());
    archive.record({ ...first, auto: true });
    archive.record(second);
    const [b, a] = archive.search();
    expect(a.auto).toBe(true);
    expect("auto" in b).toBe(false);
  });

  it("replaces older live versions while retaining different drafts and manual results", () => {
    const archive = createTranslationArchive(storage());
    archive.record(first, "draft-a");
    archive.record(second, "draft-b");
    const latest = { ...first, original: "Наверстать упущенное завтра", translated: "Catch up tomorrow" };
    archive.record(latest, "draft-a");
    archive.record(first);
    archive.record(first);
    expect(archive.search()).toEqual([first, latest, second].map((entry) => expect.objectContaining(entry)));
  });

  it("searches across language pairs and matches words from either side or either language name", () => {
    const archive = createTranslationArchive(storage());
    const german = { source: "English (US)", target: "German", original: "Why so late?", translated: "Warum so spät?" };
    const japanese = { source: "Japanese", target: "Ukrainian", original: "こんばんは", translated: "Добрий вечір" };
    archive.record(german);
    archive.record(japanese);
    archive.record(first);
    expect(archive.search("spät late")).toEqual([expect.objectContaining(german)]);
    expect(archive.search("German warum")).toEqual([expect.objectContaining(german)]);
    expect(archive.search("вечір こんばんは")).toEqual([expect.objectContaining(japanese)]);
    expect(archive.search("German вечір")).toEqual([]);
  });

  it("ignores empty results, keeps the newest entries within the limit and can clear them", () => {
    const archive = createTranslationArchive(storage(), 1);
    archive.record(first);
    archive.record({ ...second, translated: " " });
    expect(archive.search()).toEqual([expect.objectContaining(first)]);
    archive.record(second);
    expect(archive.search()).toEqual([expect.objectContaining(second)]);
    archive.clear();
    expect(archive.search()).toEqual([]);
  });

  describe("auto-cleanup", () => {
    const DAY = 86_400_000;
    let now = 1_800_000_000_000;
    const clock = () => now;

    it("stamps each entry with its time", () => {
      const archive = createTranslationArchive(storage(), 100, clock);
      archive.record(first);
      expect(archive.search()[0].at).toBe(now);
    });

    it("keeps a week by default choice: drops 8 days old, keeps 6 days old", () => {
      const archive = createTranslationArchive(storage(), 100, clock);
      archive.record(first);
      now += 2 * DAY;
      archive.record(second);
      now += 6 * DAY;
      expect(archive.prune("week")).toBe(1);
      expect(archive.search()).toEqual([expect.objectContaining(second)]);
    });

    it("day and month use their own ages, off keeps everything", () => {
      const archive = createTranslationArchive(storage(), 100, clock);
      archive.record(first);
      now += 2 * DAY;
      expect(archive.prune("off")).toBe(0);
      expect(archive.prune("month")).toBe(0);
      expect(archive.prune("day")).toBe(1);
      expect(archive.search()).toEqual([]);
    });

    it("starts the clock of entries saved before timestamps at the first prune", () => {
      const disk = storage();
      disk.setItem("translator.history.v1", JSON.stringify([first]));
      const archive = createTranslationArchive(disk, 100, clock);
      expect(archive.prune("week")).toBe(0);
      expect(archive.search()).toEqual([expect.objectContaining(first)]);
      now += 8 * DAY;
      expect(archive.prune("week")).toBe(1);
    });
  });
});

describe("createTranslationCache", () => {
  const p = (text: string) => ({ text, source: "auto", target: "Russian", model: "m", effort: "low" });

  it("returns a finished translation for the same request only", () => {
    const c = createTranslationCache();
    c.set(p("hi"), { text: "привет" });
    expect(c.get(p("hi"))).toEqual({ text: "привет" });
    expect(c.get({ ...p("hi"), target: "German" })).toBeUndefined();
  });

  it("forgets the oldest entry past the limit", () => {
    const c = createTranslationCache(2);
    c.set(p("a"), 1);
    c.set(p("b"), 2);
    c.set(p("c"), 3);
    expect(c.get(p("a"))).toBeUndefined();
    expect(c.get(p("c"))).toBe(3);
  });
});

describe("sameDraft", () => {
  it("keeps one draft while the text grows, shrinks or gets a fix inside", () => {
    expect(sameDraft("Hello wor", "Hello world")).toBe(true);
    expect(sameDraft("Hello world, how are you", "Hello world")).toBe(true);
    expect(sameDraft("I has a cat at home", "I have a cat at home")).toBe(true);
  });

  it("starts a new draft when the text is replaced", () => {
    expect(sameDraft("Hello world, how are you", "Good morning")).toBe(false);
    expect(sameDraft("Наверстать упущенное", "Дай мне знать")).toBe(false);
    expect(sameDraft("", "Hello")).toBe(false);
  });
});
