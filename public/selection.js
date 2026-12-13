// What the speaker buttons read: the selected part of a pane, or "" when nothing is selected there.

/** The selected text of a textarea, trimmed; "" for a bare cursor. */
export function textareaSelection(textarea) {
  const { value, selectionStart, selectionEnd } = textarea;
  if (selectionStart == null || selectionEnd == null || selectionStart === selectionEnd) return "";
  return value.slice(selectionStart, selectionEnd).trim();
}

/** The page selection when it lies wholly inside root (the output pane), trimmed; else "". */
export function elementSelection(root, selection) {
  if (!selection || selection.isCollapsed) return "";
  if (!root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return "";
  return selection.toString().trim();
}
