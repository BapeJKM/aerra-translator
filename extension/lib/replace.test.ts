import { describe, expect, it, vi } from "vitest";
// @ts-ignore plain JS module of the extension
import { replaceInField, snapshotField } from "./replace.js";

function textarea(value: string, start = 0, end = 0) {
  const events: string[] = [];
  const el: any = {
    tagName: "TEXTAREA", value, selectionStart: start, selectionEnd: end, isContentEditable: false,
    setSelectionRange(a: number, b: number) { this.selectionStart = a; this.selectionEnd = b; },
    setRangeText(text: string, a: number, b: number) {
      this.value = this.value.slice(0, a) + text + this.value.slice(b);
      this.selectionStart = this.selectionEnd = a + text.length;
    },
    focus() {},
    dispatchEvent(e: Event) { events.push(e.type); return true; },
  };
  return { el, events };
}
const noExec = { execCommand: () => false } as any;

describe("snapshotField", () => {
  it("takes the selection of a field, or all of it", () => {
    expect(snapshotField(textarea("Привет мир", 7, 10).el, noExec)).toMatchObject({ kind: "value", start: 7, end: 10, text: "мир" });
    expect(snapshotField(textarea("Привет мир").el, noExec)).toMatchObject({ kind: "value", start: 0, end: 10, text: "Привет мир" });
  });
  it("is null for an empty field", () => {
    expect(snapshotField(textarea("   ").el, noExec)).toBeNull();
  });
});

describe("replaceInField", () => {
  it("replaces the whole field, puts the cursor after the text and fires one input event", () => {
    const { el, events } = textarea("Привет мир");
    const snap = snapshotField(el, noExec);
    expect(replaceInField(el, snap, "Hello world", noExec)).toBe(true);
    expect(el.value).toBe("Hello world");
    expect(el.selectionStart).toBe(11);
    expect(events).toEqual(["input"]);
  });

  it("replaces only the selected part", () => {
    const { el } = textarea("Say: Привет мир", 5, 15);
    const snap = snapshotField(el, noExec);
    replaceInField(el, snap, "Hello world", noExec);
    expect(el.value).toBe("Say: Hello world");
  });

  it("does nothing when the text changed meanwhile", () => {
    const { el } = textarea("Привет мир");
    const snap = snapshotField(el, noExec);
    el.value = "Привет мир!!";
    expect(replaceInField(el, snap, "Hello world", noExec)).toBe(false);
    expect(el.value).toBe("Привет мир!!");
  });

  it("uses the editor's own insertText so undo works, in fields and rich editors", () => {
    const { el, events } = textarea("Привет");
    const doc = { execCommand: vi.fn(() => true) } as any;
    replaceInField(el, snapshotField(el, doc), "Hello", doc);
    expect(doc.execCommand).toHaveBeenCalledWith("insertText", false, "Hello");
    expect(events).toEqual([]); // the browser fires input itself

    const range = { toString: () => "Привет" };
    const selection = { removeAllRanges: vi.fn(), addRange: vi.fn() };
    const editable: any = { tagName: "DIV", isContentEditable: true, focus() {} };
    const doc2 = { execCommand: vi.fn(() => true), getSelection: () => selection } as any;
    expect(replaceInField(editable, { kind: "editable", range, text: "Привет" }, "Hello", doc2)).toBe(true);
    expect(selection.addRange).toHaveBeenCalledWith(range);
    expect(doc2.execCommand).toHaveBeenCalledWith("insertText", false, "Hello");
  });
});

describe("which fields are translated", () => {
  const input = (type: string) => ({ ...textarea("secret text").el, tagName: "INPUT", type });
  it("never takes a password, and skips inputs without text selection (email, number)", () => {
    expect(snapshotField(input("password"), noExec)).toBeNull();
    expect(snapshotField(input("email"), noExec)).toBeNull();
    expect(snapshotField(input("number"), noExec)).toBeNull();
  });
  it("takes text and search inputs", () => {
    expect(snapshotField(input("text"), noExec)).not.toBeNull();
    expect(snapshotField(input("search"), noExec)).not.toBeNull();
  });
});
