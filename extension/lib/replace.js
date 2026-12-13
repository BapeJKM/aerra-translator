// Translate-and-replace in the field the user is typing in: an input, a textarea or a rich editor
// (contenteditable: Gmail, Telegram Web). The editor's own insertText is used where it works, so
// Ctrl+Z brings the original text back.

/**
 * Inputs whose text may be sent for translation: never a password, and only types that support a
 * text selection (setSelectionRange throws on email and number).
 */
const TEXT_INPUTS = new Set(["", "text", "search", "url", "tel"]);
const isValueField = (el) => el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && TEXT_INPUTS.has((el.type ?? "").toLowerCase())));

/**
 * What to replace: the selection inside the field, or all of its text. Null for an empty field.
 * { kind: "value", start, end, text } or { kind: "editable", range, text }.
 */
export function snapshotField(el, doc = el.ownerDocument) {
  if (isValueField(el)) {
    const { value, selectionStart: a, selectionEnd: b } = el;
    const [start, end] = a !== b && a != null ? [a, b] : [0, value.length];
    const text = value.slice(start, end);
    // whole: the field's full text was taken, so any edit since then cancels the replace.
    return text.trim() ? { kind: "value", start, end, text, whole: start === 0 && end === value.length } : null;
  }
  if (el?.isContentEditable) {
    const selection = doc.getSelection();
    let range = selection && selection.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
    if (!range || !el.contains(range.commonAncestorContainer)) {
      range = doc.createRange();
      range.selectNodeContents(el);
    }
    const text = range.toString();
    return text.trim() ? { kind: "editable", range, text } : null;
  }
  return null;
}

/** Puts newText where the snapshot was. False when the field changed in the meantime. */
export function replaceInField(el, snap, newText, doc = el.ownerDocument) {
  if (!snap) return false;
  el.focus();
  if (snap.kind === "value") {
    if (el.value.slice(snap.start, snap.end) !== snap.text || (snap.whole && el.value !== snap.text)) return false;
    el.setSelectionRange(snap.start, snap.end);
    let done = false;
    try {
      done = doc.execCommand("insertText", false, newText);
    } catch {
      done = false;
    }
    if (!done) {
      el.setRangeText(newText, snap.start, snap.end, "end");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return true;
  }
  if (snap.range.toString() !== snap.text) return false;
  const selection = doc.getSelection();
  selection.removeAllRanges();
  selection.addRange(snap.range);
  try {
    return doc.execCommand("insertText", false, newText);
  } catch {
    return false;
  }
}
